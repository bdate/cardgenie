// www.card-genie.com/gcu/<card#> (any case; index.html loads this page from api.card-genie.com):
// envelope reveal for a GreetingCardUniverse card.
// /gcu/<card#> opens as a GCU-style product page. /gcu/<card#>/go skips that page and
// starts the envelope reveal. "Send Card Digitally Now" on the product page does the same,
// then lets a signed-in Card Genie user send it by email or text (recipients open /gcu/<card#>?s=<id>).
// The worker scrapes the product once and keeps it in D1; the visitor's browser re-typesets the
// inside message at print size (it needs canvas + web fonts) and uploads it to KV for next time.
import { TEST_LOGIN_PHONE, ensureAccountUser, getAccountForSession } from './account-db.js'
import { getAsset, putAsset } from './assets.js'
import { createCoverThumbJpeg } from './cover-thumbs.js'
import { fetchCoverLayout } from './gcu-cover.js'
import pageHtml from './gcu-page.html'
import sendCardPanelSource from '../shared/send-card-panel.txt'

const SITE = 'https://www.greetingcarduniverse.com'
// Bump when the browser-side inside renderer changes so stored inside images are rebuilt.
const INSIDE_VERSION = 6
// Bump when scrape() collects new product-page fields so cached rows are refreshed on next visit.
const DETAILS_VERSION = 4
const MAX_INSIDE_BYTES = 6 * 1024 * 1024
const insideAsset = (pid) => ({ r2Key: `gcu/inside/${pid}.jpg`, kvKey: `gcu:inside:${pid}` })
// GCU's bot protection challenges clients that claim to be a browser but don't act like one.
const GCU_HEADERS = { 'User-Agent': 'CardGenie/1.0 (+https://www.card-genie.com)', Accept: '*/*' }
const SEND_CREDIT_COST = 2
const ARTIST_PAYOUT_CENTS = 20
const SENDS_PER_HOUR = 10
const MAX_MESSAGE_CHARS = 400
const sendInsideAsset = (id) => ({ r2Key: `gcu/sends/${id}.jpg`, kvKey: `gcu:send-inside:${id}` })
const sendCoverAsset = (id) => ({ r2Key: `gcu/sends/${id}-cover.jpg`, kvKey: `gcu:send-cover:${id}` })
const COVER_TTL = 7 * 86400

export const matchGcuPath = (pathname) => {
  const tab = pathname.match(/^\/gcu\/0*(\d{1,10})\/tab\/([234])\/?$/i)
  if (tab) return { pid: tab[1], action: 'tab', id: tab[2] }
  const giftInside = pathname.match(/^\/gcu\/0*(\d{1,10})\/gift\/([A-Za-z0-9]{6,24})\/inside\.jpg$/i)
  if (giftInside) return { pid: giftInside[1], action: 'gift-inside', id: giftInside[2] }
  const giftCover = pathname.match(/^\/gcu\/0*(\d{1,10})\/gift\/([A-Za-z0-9]{6,24})\/cover\.jpg$/i)
  if (giftCover) return { pid: giftCover[1], action: 'gift-cover', id: giftCover[2] }
  // Same card page as /gcu/<pid>. The browser starts the animation because the address ends in /go.
  const go = pathname.match(/^\/gcu\/0*(\d{1,10})\/go\/?$/i)
  if (go) return { pid: go[1], action: 'page', id: null }
  const m = pathname.match(/^\/gcu\/0*(\d{1,10})(?:\/(info|preview|inside|inside\.jpg|cover\.png|cover|send|gift)(?:\/([A-Za-z0-9]{6,24}))?)?\/?$/i)
  return m ? { pid: m[1], action: (m[2] || 'page').toLowerCase(), id: m[3] || null } : null
}

const DETAIL_COLUMNS = {
  price: 'TEXT',
  artist: 'TEXT',
  artist_url: 'TEXT',
  // GCU's numeric artist and store ids, read from the artist's store page (null when it can't be read).
  artist_id: 'INTEGER',
  artist_store_id: 'INTEGER',
  artist_notes: 'TEXT',
  size_text: 'TEXT',
  customize: 'TEXT',
  categories_json: 'TEXT',
  image3d_url: 'TEXT',
  // Everything else the product-page replica shows (back image, price tiers, related cards, testimonials…).
  extra_json: 'TEXT',
  details_version: 'INTEGER NOT NULL DEFAULT 0',
}
const SEND_COLUMNS = {
  custom_message: 'TEXT',
  signature: 'TEXT',
  custom_inside: 'INTEGER NOT NULL DEFAULT 0',
  custom_cover: 'INTEGER NOT NULL DEFAULT 0',
  // The card's artist when it was sent, and what we owe them for it (paid out quarterly).
  artist: 'TEXT',
  artist_url: 'TEXT',
  artist_id: 'INTEGER',
  artist_store_id: 'INTEGER',
  artist_payout_cents: 'INTEGER NOT NULL DEFAULT 0',
  copy_to: 'TEXT',
  send_at: 'TEXT',
}

const addMissingColumns = async (db, table, columns) => {
  const { results } = await db.prepare(`PRAGMA table_info(${table})`).all()
  const have = new Set(results.map((c) => c.name))
  for (const [name, type] of Object.entries(columns)) {
    if (have.has(name)) continue
    // Another isolate may add the column first.
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run().catch((error) => {
      if (!/duplicate column/i.test(String(error?.message))) throw error
    })
  }
}

let tableReady = false
const ensureTable = async (db) => {
  if (tableReady) return
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS gcu_cards (
        pid TEXT PRIMARY KEY,
        title TEXT,
        product_url TEXT,
        front_url TEXT,
        inside_preview_url TEXT,
        inside_lines_json TEXT,
        landscape INTEGER,
        front_w INTEGER,
        front_h INTEGER,
        inside_ready INTEGER NOT NULL DEFAULT 0,
        inside_version INTEGER NOT NULL DEFAULT 0,
        inside_font TEXT,
        inside_color TEXT,
        inside_align TEXT,
        views INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS gcu_sends (
        id TEXT PRIMARY KEY,
        pid TEXT NOT NULL,
        user_id TEXT NOT NULL,
        method TEXT NOT NULL,
        destination TEXT NOT NULL,
        from_name TEXT NOT NULL,
        to_name TEXT,
        note TEXT,
        status TEXT NOT NULL,
        error TEXT,
        open_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        opened_at TEXT
      )`,
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS gcu_sends_user_created ON gcu_sends (user_id, created_at)'),
  ])
  await addMissingColumns(db, 'gcu_cards', DETAIL_COLUMNS)
  await addMissingColumns(db, 'gcu_sends', SEND_COLUMNS)
  tableReady = true
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

const decodeEntities = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&[lr]squo;/g, "'")
    .replace(/&[lr]dquo;/g, '"')
    .replace(/&hellip;/g, '…')
    .replace(/&[mn]dash;/g, '–')
    .replace(/&amp;/g, '&')

const parseZoom = (zoom) => {
  const paths = {}
  for (const side of ['front', 'inside', 'back']) {
    const m = zoom.match(new RegExp(`${side}_img\\.src\\s*=\\s*"([^"?]+)`))
    paths[side] = m ? `${SITE}${m[1]}` : null
  }
  return paths
}

const parseInsideText = (page) => {
  const t = page.match(/Inside Text:\s*<\/div>\s*<div[^>]*>([\s\S]*?)<\/div>/i)
  if (!t) return []
  const lines = t[1].split(/<br\s*\/?>/i).map((s) => decodeEntities(s.replace(/<[^>]+>/g, '')).trim())
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  while (lines.length && !lines[0]) lines.shift()
  return lines
}

const parseTitle = (page, pid) => {
  const h1 = page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  const title = page.match(/<title>([\s\S]*?)<\/title>/i)
  const raw = h1 ? h1[1] : title ? title[1].replace(new RegExp(`\\s*\\(${pid}\\)\\s*$`), '') : ''
  return decodeEntities(raw.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
}

const cleanText = (html) => decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()

// The "Details" tab rows: <div class="detailsL">Label:</div><div>value</div>
const detailHtml = (page, label) => {
  const m = page.match(new RegExp(`class="detailsL"[^>]*>\\s*${label}:\\s*</div>\\s*<div[^>]*>([\\s\\S]*?)</div>`, 'i'))
  return m ? m[1] : ''
}

const absolute = (href) => (href ? new URL(decodeEntities(href), SITE).href : null)

const parseDetails = (page) => {
  const priceText = detailHtml(page, 'Price').match(/\$\s*([\d,]+\.\d{2})/)
  const trackedPrice = page.match(/\bPrice:\s*([\d.]+)\s*}/)
  const artistHtml = detailHtml(page, 'Artist')
  const artistLink = artistHtml.match(/<a[^>]*href="([^"]*)"/i)
  const crumbs = page.match(/<\/h1>[\s\S]{0,400}?<div colspan=2>([\s\S]*?)<\/div>/i)
  const categories = crumbs
    ? [...crumbs[1].matchAll(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map(([, href, name]) => ({ name: cleanText(name), url: absolute(href) }))
    : []
  const image3d = page.match(/<img\s+id\s*=\s*"image1"\s+src\s*=\s*"([^"]+)"/i)
  const tiersHtml = page.match(/class="popoverdiv prices_popover">([\s\S]*?)<\/table>/i)
  const tiers = tiersHtml
    ? [...tiersHtml[1].matchAll(/<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi)]
        .map(([, qty, price]) => ({ qty: cleanText(qty.replace(/<sup>\*<\/sup>/gi, '*')), price: cleanText(price) }))
        .filter((t) => t.qty && t.price && !/quantity/i.test(t.qty))
    : []
  const lowest = page.match(/<\/table>\s*<\/div>\s*<\/div>\s*<\/span>\s*\$\s*([\d.,]+)/i)
  const cid = page.match(/load_other_cards\(\s*\d+\s*,\s*(\d+)/)
  const section = (from, to) => {
    const a = page.indexOf(from)
    if (a < 0) return ''
    const b = to ? page.indexOf(to, a) : -1
    return page.slice(a, b > a ? b : a + 20000)
  }
  const quotes = (html, whoFirst) =>
    [...html.matchAll(/<div class="testimonial grey_gilltext">([\s\S]*?<div class="reviewer[^"]*">[\s\S]*?<\/div>[\s\S]*?)<\/div>/gi)]
      .map(([, inner]) => {
        const who = inner.match(/<div class="reviewer[^"]*">([\s\S]*?)<\/div>/i)
        return { who: cleanText(who ? who[1] : ''), text: cleanText(inner.replace(/<div class="reviewer[^"]*">[\s\S]*?<\/div>/i, '')) }
      })
      .filter((q) => q.text)
      .slice(0, whoFirst ? 30 : 3)
  const reviews = page
    .split(/<div class="product_review">/i)
    .slice(1)
    .map((block) => {
      const field = (cls) => {
        const m = block.match(new RegExp(`class="${cls}">([\\s\\S]*?)</(?:span|div)>`, 'i'))
        return m ? cleanText(m[1]) : ''
      }
      const rating = block.match(/rating\s*=\s*"(\d)"/i)
      return { rating: rating ? Number(rating[1]) : 5, title: field('pr_title'), who: field('pr_customer'), body: field('pr_body') }
    })
    .filter((r) => r.body || r.title)
    .slice(0, 30)
  const extra = {
    reviews,
    availability: cleanText(detailHtml(page, 'Availability')) || null,
    tiers: tiers.slice(0, 14),
    lowest: lowest ? lowest[1] : null,
    cid: cid ? cid[1] : null,
    sideQuotes: quotes(section('id="testimonialsC"', 'id="bbblinks"'), false),
    productQuotes: quotes(section('id="product_testimonials"', 'as_featured_in'), true),
  }
  return {
    extra,
    price: priceText ? priceText[1] : trackedPrice ? Number(trackedPrice[1]).toFixed(2) : null,
    artist: cleanText(artistHtml) || null,
    artistUrl: artistLink ? absolute(artistLink[1]) : null,
    artistNotes: cleanText(detailHtml(page, 'Artist Notes')) || null,
    size: cleanText(detailHtml(page, 'Size')) || null,
    customize: cleanText(detailHtml(page, 'Customize')) || null,
    categories: categories.filter((c) => c.name && c.url).slice(0, 6),
    image3d: image3d ? absolute(image3d[1]) : null,
  }
}

// GCU's Cloudflare challenges visitors outside the US/GB/CA; a WAF rule there skips the
// challenge for requests carrying this key, since the worker runs wherever the visitor is.
let gcuFetchKey = ''
const fetchGcu = (url, init = {}) =>
  fetch(url, { redirect: 'follow', ...init, headers: { ...GCU_HEADERS, ...(gcuFetchKey ? { 'X-CardGenie-Key': gcuFetchKey } : {}) } })

const ARTIST_IDS_TTL = 30 * 86400
const ARTIST_IDS_MISS_TTL = 86400

// The product page has no numeric artist id; the artist's store page sets `artist_id = N` and `store_id = N`.
// Never throws: payouts fall back to the artist URL and name when the ids can't be read.
const resolveArtistIds = async (kv, artistUrl) => {
  const none = { artistId: null, storeId: null }
  let url
  try {
    url = new URL(artistUrl)
  } catch {
    return none
  }
  const slug = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
  if (url.origin !== SITE || !slug || slug.includes('/')) return none
  const key = `gcu-artist:${slug}`
  try {
    const cached = kv ? await kv.get(key, 'json') : null
    if (cached) return cached
    const res = await fetchGcu(`${SITE}/${url.pathname.replace(/^\/+|\/+$/g, '')}`)
    if (!res.ok) {
      if (res.status === 404 && kv) await kv.put(key, JSON.stringify(none), { expirationTtl: ARTIST_IDS_MISS_TTL })
      return none
    }
    const html = await res.text()
    let artistId = html.match(/\bartist_id\s*=\s*(\d+)/)?.[1]
    if (!artistId) {
      const counts = {}
      for (const [, id] of html.matchAll(/[?&]aid=(\d+)/g)) if (id !== '0') counts[id] = (counts[id] || 0) + 1
      artistId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]
    }
    const storeId = html.match(/\bstore_id\s*=\s*(\d+)/)?.[1]
    const ids = { artistId: artistId ? Number(artistId) : null, storeId: storeId ? Number(storeId) : null }
    if (kv) await kv.put(key, JSON.stringify(ids), { expirationTtl: ids.artistId ? ARTIST_IDS_TTL : ARTIST_IDS_MISS_TTL })
    return ids
  } catch (error) {
    console.error('gcu artist ids', artistUrl, error)
    return none
  }
}

const exists = async (url) => {
  const res = await fetchGcu(url, { method: 'HEAD' }).catch(() => null)
  return Boolean(res?.ok && (res.headers.get('content-type') || '').startsWith('image/'))
}

const scrape = async (pid, kv) => {
  const [pageRes, zoomRes] = await Promise.all([
    fetchGcu(`${SITE}/${pid}`),
    fetchGcu(`${SITE}/shopping/zoom.asp?pid=${pid}&view=front&popin=1`),
  ])
  if (!zoomRes.ok) throw new Error(`GreetingCardUniverse returned ${zoomRes.status} for the card viewer.`)
  const paths = parseZoom(await zoomRes.text())
  if (!paths.front) return null
  // Not cached when the product page fails, so the next visit retries for the title and inside text.
  if (!pageRes.ok) {
    const challenged = pageRes.headers.get('cf-mitigated') === 'challenge' ? ' (bot challenge)' : ''
    throw new Error(`GreetingCardUniverse returned ${pageRes.status}${challenged} for the product page.`)
  }
  const page = await pageRes.text()
  const details = parseDetails(page)
  const printUrl = paths.front.replace('_hres.', '_print.')
  const [front, related, artistIds] = await Promise.all([
    printUrl !== paths.front ? exists(printUrl).then((ok) => (ok ? printUrl : paths.front)) : paths.front,
    details.extra.cid ? fetchRelated(pid, details.extra.cid) : [],
    resolveArtistIds(kv, details.artistUrl),
  ])
  details.artistId = artistIds.artistId
  details.artistStoreId = artistIds.storeId
  details.extra.back = paths.back
  details.extra.related = related
  details.extra.shadow = details.image3d ? details.image3d.replace(/_3d\.jpg(\?.*)?$/, '_shadow.jpg') : null
  return {
    title: parseTitle(page, pid),
    productUrl: pageRes.url,
    front,
    insidePreview: paths.inside,
    lines: parseInsideText(page),
    details,
  }
}

// The "other cards in this category" column GCU's page loads by AJAX after it renders.
const fetchRelated = async (pid, cid) => {
  try {
    const res = await fetchGcu(`${SITE}/community/card_details.asp?ajax=true&cmd2=get_other_cards&aid=0&pid=${pid}&cid=${cid}&off=0&fromsearch=false`)
    if (!res.ok) return []
    const html = await res.text()
    return html
      .split(/<!--\s*card div/i)
      .slice(1)
      .map((block) => {
        const id = block.match(/id\s*=\s*["']cardid_(\d+)/i)
        const img = block.match(/<img[^>]*?\ssrc\s*=\s*["']([^"']+)/i)
        const alt = block.match(/\salt\s*=\s*"([^"]*)"/i)
        const name = block.match(/class\s*=\s*"prodname[^"]*"[^>]*>([\s\S]*?)<\/div>/i)
        if (!id || !img) return null
        return {
          pid: id[1],
          img: absolute(img[1]),
          title: alt ? decodeEntities(alt[1]) : '',
          name: name ? cleanText(name[1]) : '',
          landscape: /cardstyle\s+landscapeC/i.test(block),
        }
      })
      .filter(Boolean)
      .slice(0, 6)
  } catch (error) {
    console.error('gcu related', pid, error)
    return []
  }
}

const getRow = (db, pid) => db.prepare('SELECT * FROM gcu_cards WHERE pid = ?').bind(pid).first()

const parseJson = (text, fallback) => {
  try {
    return text ? JSON.parse(text) : fallback
  } catch {
    return fallback
  }
}

const rowInfo = (row) => {
  const ready = Boolean(row.inside_ready) && row.inside_version >= INSIDE_VERSION
  return {
    pid: row.pid,
    title: row.title || '',
    productUrl: row.product_url,
    front: row.front_url,
    image3d: row.image3d_url || null,
    hasPreview: Boolean(row.inside_preview_url),
    insidePreview: row.inside_preview_url || null,
    lines: parseJson(row.inside_lines_json, []),
    inside: ready ? `/gcu/${row.pid}/inside.jpg?v=${encodeURIComponent(row.updated_at)}` : null,
    width: row.front_w || null,
    height: row.front_h || null,
    landscape: row.landscape == null ? null : Boolean(row.landscape),
    price: row.price || null,
    artist: row.artist || null,
    artistUrl: row.artist_url || null,
    artistNotes: row.artist_notes || null,
    size: row.size_text || null,
    customize: row.customize || null,
    categories: parseJson(row.categories_json, []),
    ...parseJson(row.extra_json, {}),
  }
}

const detailValues = (d) => [
  d.price,
  d.artist,
  d.artistUrl,
  d.artistId ?? null,
  d.artistStoreId ?? null,
  d.artistNotes,
  d.size,
  d.customize,
  JSON.stringify(d.categories),
  d.image3d,
  JSON.stringify(d.extra || {}),
  DETAILS_VERSION,
]

// Scrapes new cards; rows cached before the product-page fields existed are refreshed once.
// Failed scrapes are never stored, so the next visit retries.
const loadRow = async (env, pid) => {
  const db = env.ACCOUNT_DB
  const row = await getRow(db, pid)
  if (row && row.details_version >= DETAILS_VERSION) return row
  let card
  try {
    card = await scrape(pid, env.CARD_STORE)
  } catch (error) {
    console.error('gcu scrape', pid, error)
    if (row) return row
    return { error: `Couldn't reach GreetingCardUniverse for GCU Card# ${pid}. Please try again.`, status: 502 }
  }
  if (!card) return row || { error: `GCU Card# ${pid} was not found.`, status: 404 }
  const now = new Date().toISOString()
  if (row) {
    await db
      .prepare(
        `UPDATE gcu_cards SET title = ?, product_url = ?, price = ?, artist = ?, artist_url = ?, artist_id = ?, artist_store_id = ?, artist_notes = ?,
           size_text = ?, customize = ?, categories_json = ?, image3d_url = ?, extra_json = ?, details_version = ? WHERE pid = ?`,
      )
      .bind(card.title || row.title, card.productUrl, ...detailValues(card.details), pid)
      .run()
  } else {
    await db
      .prepare(
        `INSERT OR IGNORE INTO gcu_cards (pid, title, product_url, front_url, inside_preview_url, inside_lines_json,
           price, artist, artist_url, artist_id, artist_store_id, artist_notes, size_text, customize, categories_json, image3d_url,
           extra_json, details_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(pid, card.title, card.productUrl, card.front, card.insidePreview, JSON.stringify(card.lines), ...detailValues(card.details), now, now)
      .run()
  }
  return getRow(db, pid)
}

const handleInfo = async (env, pid) => {
  const db = env.ACCOUNT_DB
  const row = await loadRow(env, pid)
  if (row.error) return json({ error: row.error }, row.status)
  await db.prepare('UPDATE gcu_cards SET views = views + 1 WHERE pid = ?').bind(pid).run()
  return json(rowInfo(row))
}

const readJpeg = (value) => {
  const b64 = String(value || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/)?.[1]
  if (!b64) return null
  let bytes
  try {
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
  if (bytes.length < 1000 || bytes.length > MAX_INSIDE_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  return bytes
}

const loadCover = async (env, pid) => {
  const key = `gcu-cover:2:${pid}`
  try {
    const cached = env.CARD_STORE ? await env.CARD_STORE.get(key, 'json') : null
    if (cached?.art && cached.preview) return cached
  } catch (error) {
    console.error('gcu cover cache', pid, error)
  }
  const headers = gcuFetchKey ? { 'X-CardGenie-Key': gcuFetchKey } : {}
  const layout = await fetchCoverLayout(pid, fetch, headers).catch((error) => {
    console.error('gcu cover', pid, error)
    return null
  })
  if (!layout) return null
  if (env.CARD_STORE) await env.CARD_STORE.put(key, JSON.stringify(layout), { expirationTtl: COVER_TTL }).catch(() => {})
  return layout
}

const handleCover = async (env, pid) => {
  const layout = await loadCover(env, pid)
  if (!layout) return json({ error: 'This card has no custom cover.' }, 404)
  return json({
    art: `/gcu/${pid}/cover.png`,
    preview: layout.preview,
    texts: layout.texts,
    windows: Array.isArray(layout.windows) ? layout.windows : [],
    photo: layout.photo,
  })
}

const handleCoverArt = async (env, pid) => {
  const layout = await loadCover(env, pid)
  if (!layout?.art) return json({ error: 'This card has no custom cover.' }, 404)
  const res = await fetchGcu(layout.art)
  if (!res.ok) return json({ error: `Cover art fetch failed (${res.status}).` }, 502)
  return new Response(res.body, {
    headers: {
      'content-type': res.headers.get('content-type') || 'image/png',
      'cache-control': 'public, max-age=86400',
    },
  })
}

const handlePreview = async (env, pid) => {
  const row = await getRow(env.ACCOUNT_DB, pid)
  if (!row?.inside_preview_url) return json({ error: 'No inside preview.' }, 404)
  const res = await fetchGcu(row.inside_preview_url)
  if (!res.ok) return json({ error: `Preview fetch failed (${res.status}).` }, 502)
  return new Response(res.body, {
    headers: {
      'content-type': res.headers.get('content-type') || 'image/png',
      'cache-control': 'public, max-age=86400',
    },
  })
}

const handleInsideUpload = async (request, env, pid, url) => {
  const db = env.ACCOUNT_DB
  const row = await getRow(db, pid)
  if (!row) return json({ error: 'Unknown card.' }, 404)
  if (row.inside_ready && row.inside_version >= INSIDE_VERSION) return json({ ok: true, kept: true })
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.length < 1000 || bytes.length > MAX_INSIDE_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return json({ error: 'Expected a JPEG.' }, 400)
  }
  const q = url.searchParams
  const int = (k) => {
    const n = Number.parseInt(q.get(k) || '', 10)
    return Number.isFinite(n) && n > 0 && n < 20000 ? n : null
  }
  const text = (k) => (q.get(k) || '').slice(0, 60) || null
  await putAsset(env, insideAsset(pid), bytes, 'image/jpeg')
  await db
    .prepare(
      `UPDATE gcu_cards SET inside_ready = 1, inside_version = ?, landscape = ?, front_w = ?, front_h = ?,
         inside_font = ?, inside_color = ?, inside_align = ?, updated_at = ? WHERE pid = ?`,
    )
    .bind(
      INSIDE_VERSION,
      q.get('landscape') === '1' ? 1 : 0,
      int('w'),
      int('h'),
      text('font'),
      text('color'),
      text('align'),
      new Date().toISOString(),
      pid,
    )
    .run()
  return json({ ok: true })
}

const handleInsideImage = async (env, pid) => {
  const found = await getAsset(env, insideAsset(pid))
  if (!found) return json({ error: 'Not built yet.' }, 404)
  return new Response(found.value, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' },
  })
}

const appUrl = (env) => String(env.PUBLIC_APP_URL || 'https://www.card-genie.com').replace(/\/$/, '')
const inlineJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '')

const handlePage = async (env, pid, origin) => {
  const db = env.ACCOUNT_DB
  const row = await getRow(db, pid).catch(() => null)
  // A fully cached card renders the product page without waiting on /info.
  const info = row && row.details_version >= DETAILS_VERSION ? rowInfo(row) : null
  if (info) await db.prepare('UPDATE gcu_cards SET views = views + 1 WHERE pid = ?').bind(pid).run().catch(() => {})
  if (typeof sendCardPanelSource !== 'string' || !sendCardPanelSource.includes('SendCardPanel')) {
    throw new Error('GCU send panel did not load')
  }
  const page = pageHtml
    .replaceAll('__PID__', pid)
    .replace('"__API__"', JSON.stringify(origin))
    .replace('"__APP__"', JSON.stringify(appUrl(env)))
    .replace('"__TITLE__"', inlineJson(row?.title || ''))
    .replace('"__INFO__"', inlineJson(info))
    .replace('/*__SEND_CARD_PANEL__*/', () => sendCardPanelSource)
  return new Response(page, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' },
  })
}

const MIN_SEND_LEAD_MS = 2 * 60 * 1000
const MAX_SEND_LEAD_MS = 366 * 24 * 60 * 60 * 1000

export const parseSendAt = (value) => {
  if (value == null || value === '') return null
  const at = Date.parse(String(value))
  if (!Number.isFinite(at)) throw new Error('Choose a date and time to send this card.')
  if (at < Date.now() + MIN_SEND_LEAD_MS) throw new Error('Choose a time at least a few minutes from now.')
  if (at > Date.now() + MAX_SEND_LEAD_MS) throw new Error('Choose a time within the next year.')
  return new Date(at).toISOString()
}

const SEND_ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newSendId = () =>
  [...crypto.getRandomValues(new Uint8Array(12))].map((b) => SEND_ID_ALPHABET[b % SEND_ID_ALPHABET.length]).join('')

// Names go into the email subject and the text message, so they must not carry links.
const cleanName = (value, label, required) => {
  const name = String(value || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()
  if (!name) {
    if (required) throw new Error(`Enter ${label}.`)
    return ''
  }
  if (name.length > 40) throw new Error(`Keep ${label} under 40 characters.`)
  if (/https?:|www\.|@|\b[a-z0-9-]+\.(com|net|org|io|co|ly|me|us|info|biz|xyz|app|link)\b/i.test(name)) {
    throw new Error('Names can’t include links or email addresses.')
  }
  return name
}

const giftCopy = ({ fromName, toName, shareUrl, imageUrl, title, escapeHtml, forSender = false }) => {
  const toFirst = String(toName || '').split(' ')[0]
  const openLine = forSender
    ? `Here’s the card you sent${toName ? ` to ${toName}` : ''}.`
    : toFirst
      ? `${toFirst}, open the card ${fromName} sent you.`
      : `Open the card ${fromName} sent you.`
  return {
    fromName: 'Greeting Card Universe',
    smsBrand: 'gcu',
    subject: forSender ? 'Copy of the card you sent' : `${fromName} sent you a card`,
    text: `${openLine} ${shareUrl}`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #302632; line-height: 1.5;">
        ${imageUrl ? `<p style="margin: 0 0 16px;"><a href="${shareUrl}" style="display:inline-block;text-decoration:none;border:0;"><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(title || 'Greeting card')}" width="160" style="display:block;width:160px;max-width:160px;height:auto;border:0;border-radius:8px;" /></a></p>` : ''}
        <p>${escapeHtml(openLine)}</p>
        <p><a href="${shareUrl}" style="display:inline-block;padding:12px 18px;background:#f59e33;color:#fff;text-decoration:none;border-radius:12px;font-weight:700;">Open your card</a></p>
        <p>If the button does not work, copy and paste this link: <br /><a href="${shareUrl}">${shareUrl}</a></p>
        <p style="margin-top: 18px; color: #666; font-size: 13px;">Sent with <a href="${SITE}/" style="color:#666;">Greeting Card Universe</a></p>
      </div>
    `,
  }
}

const refundGcuCharge = async (db, userId, pid) => {
  await db
    .prepare(
      `UPDATE users SET credit_balance = credit_balance + ?, paid_credit_balance = MIN(paid_credit_balance, credit_balance) + ?,
         credits_spent = MAX(0, credits_spent - ?), updated_at = ? WHERE id = ?`,
    )
    .bind(SEND_CREDIT_COST, SEND_CREDIT_COST, SEND_CREDIT_COST, new Date().toISOString(), userId)
    .run()
  const user = await db
    .prepare('SELECT credit_balance, MIN(paid_credit_balance, credit_balance) AS paid FROM users WHERE id = ?')
    .bind(userId)
    .first()
  await db
    .prepare(
      `INSERT INTO credit_events (id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, payment_id, note)
       VALUES (?, ?, ?, 'grant', 'card_send_refund', ?, ?, 'user', NULL, ?)`,
    )
    .bind(crypto.randomUUID(), userId, new Date().toISOString(), SEND_CREDIT_COST, user?.credit_balance ?? 0, `GCU Card# ${pid}`)
    .run()
    .catch((error) => console.error('gcu credit event', error))
  return { total: user?.credit_balance ?? 0, paid: Math.max(0, user?.paid ?? 0) }
}

const deliverGcuMessage = async (env, deps, message) => {
  const copy = giftCopy(message)
  if (message.method === 'email') await deps.sendEmailDelivery({ env, to: message.destination, copy })
  else await deps.sendTextDelivery({ env, to: message.destination, copy })
  return copy
}

// Sends cards whose shopper chose Send later. The 5-minute cron calls this.
export const deliverDueGcuSends = async (env, deps) => {
  const db = env.ACCOUNT_DB
  if (!db || !deps?.sendEmailDelivery || !deps?.sendTextDelivery) return
  await ensureTable(db)
  const now = new Date().toISOString()
  const origin = String(env.SHARE_BASE_URL || env.PUBLIC_API_URL || 'https://api.card-genie.com').replace(/\/$/, '')
  const { results } = await db
    .prepare(`SELECT * FROM gcu_sends WHERE status = 'scheduled' AND send_at IS NOT NULL AND send_at <= ? ORDER BY send_at LIMIT 20`)
    .bind(now)
    .all()
  for (const row of results || []) {
    const claim = await db.prepare(`UPDATE gcu_sends SET status = 'sending' WHERE id = ? AND status = 'scheduled'`).bind(row.id).run()
    if (!claim.meta?.changes) continue
    const shareUrl = `${appUrl(env)}/gcu/${row.pid}?s=${row.id}`
    try {
      const card = await getRow(db, row.pid)
      const imageUrl = row.custom_cover ? `${origin}/gcu/${row.pid}/gift/${row.id}/cover.jpg` : card?.image3d_url || card?.front_url || ''
      const message = {
        method: row.method,
        destination: row.destination,
        fromName: row.from_name,
        toName: row.to_name || '',
        shareUrl,
        imageUrl,
        title: card?.title || '',
        escapeHtml: deps.escapeHtml,
      }
      await deliverGcuMessage(env, deps, message)
      if (row.copy_to) {
        try {
          await deps.sendEmailDelivery({ env, to: row.copy_to, copy: giftCopy({ ...message, forSender: true }) })
        } catch (error) {
          console.error('gcu scheduled sender copy', row.id, error)
        }
      }
      await db.prepare(`UPDATE gcu_sends SET status = 'sent' WHERE id = ?`).bind(row.id).run()
    } catch (error) {
      console.error('gcu scheduled send', row.id, error)
      await refundGcuCharge(db, row.user_id, row.pid)
      await db.prepare(`UPDATE gcu_sends SET status = 'failed', error = ? WHERE id = ?`).bind(String(error?.message || error).slice(0, 500), row.id).run()
    }
  }
}

// Same rules as the main app's /api/deliver-card (confirmed-phone session, SMS consent), but the
// credits are checked and taken here on the server, and each request is one recipient.
const handleSend = async (request, env, pid, deps, url) => {
  const db = env.ACCOUNT_DB
  const session = await deps.getSession(request)
  if (!session) return json({ error: 'Confirm your mobile number before sending. We’ll text you a one-time code.', needSignIn: true }, 401)

  const body = (await request.json().catch(() => null)) || {}
  const method = body.method === 'text' ? 'text' : body.method === 'email' ? 'email' : null
  if (!method) return json({ error: 'Choose email or text delivery.' }, 400)
  if (method === 'text' && body.recipientConsentConfirmed !== true) return json({ error: 'Check the box to send this card by text.' }, 400)

  let destination, fromName, toName, copyTo, sendAt
  try {
    destination = method === 'email' ? deps.normalizeEmailAddress(String(body.destination || '')) : deps.normalizePhoneNumber(String(body.destination || ''))
    fromName = cleanName(body.fromName, 'your name', true)
    toName = cleanName(body.toName, 'their name', false)
    copyTo = body.copyTo ? deps.normalizeEmailAddress(String(body.copyTo)) : ''
    sendAt = parseSendAt(body.sendAt)
  } catch (error) {
    return json({ error: error.message }, 400)
  }
  const note = String(body.note || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 300)
  const customMessage = String(body.message || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, MAX_MESSAGE_CHARS)
  const signature = String(body.signature || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60)
  let insideBytes = null
  if (body.inside) {
    insideBytes = readJpeg(body.inside)
    if (!insideBytes) return json({ error: 'Couldn’t read your edited message. Tap Reset to original message, then try again.' }, 400)
  }
  let coverBytes = null
  if (body.cover) {
    coverBytes = readJpeg(body.cover)
    if (!coverBytes) return json({ error: 'Couldn’t read the cover. Please try the photo again.' }, 400)
  }

  const row = await getRow(db, pid)
  if (!row) return json({ error: 'Open the card page again, then send.' }, 404)
  if (row.artist_id == null && row.artist_url) {
    const ids = await resolveArtistIds(env.CARD_STORE, row.artist_url)
    if (ids.artistId) {
      row.artist_id = ids.artistId
      row.artist_store_id = ids.storeId
      await db
        .prepare('UPDATE gcu_cards SET artist_id = ?, artist_store_id = ? WHERE pid = ?')
        .bind(ids.artistId, ids.storeId, pid)
        .run()
        .catch((error) => console.error('gcu artist ids save', pid, error))
    }
  }

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const recent = await db
    .prepare('SELECT COUNT(*) AS n FROM gcu_sends WHERE user_id = ? AND created_at > ?')
    .bind(session.userId, hourAgo)
    .first()
  if ((recent?.n || 0) >= SENDS_PER_HOUR) return json({ error: 'You’ve sent a lot of cards in the last hour. Please try again a little later.' }, 429)

  await ensureAccountUser(env, { userId: session.userId, phoneE164: session.phoneE164 })
  const now = new Date().toISOString()
  // Only purchased credits pay for GCU sends. Conditional update so two quick taps can't spend the same credits twice.
  const charged = await db
    .prepare(
      `UPDATE users SET credit_balance = credit_balance - ?, paid_credit_balance = MIN(paid_credit_balance, credit_balance) - ?,
         credits_spent = credits_spent + ?, last_used_at = ?, updated_at = ?
       WHERE id = ? AND MIN(paid_credit_balance, credit_balance) >= ?`,
    )
    .bind(SEND_CREDIT_COST, SEND_CREDIT_COST, SEND_CREDIT_COST, now, now, session.userId, SEND_CREDIT_COST)
    .run()
  if (!charged.meta?.changes) {
    const account = await getAccountForSession(env, session.userId)
    const paid = account?.paidCreditBalance ?? 0
    return json(
      {
        error: `Sending uses ${SEND_CREDIT_COST} purchased credits and you have ${paid}. Buy credits to send this card.`,
        needCredits: true,
        creditBalance: account?.creditBalance ?? 0,
        paidCreditBalance: paid,
      },
      402,
    )
  }
  const creditEvent = async (delta, kind, reason) => {
    const user = await db
      .prepare('SELECT credit_balance, MIN(paid_credit_balance, credit_balance) AS paid FROM users WHERE id = ?')
      .bind(session.userId)
      .first()
    await db
      .prepare(
        `INSERT INTO credit_events (id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, payment_id, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'user', NULL, ?)`,
      )
      .bind(crypto.randomUUID(), session.userId, new Date().toISOString(), kind, reason, delta, user?.credit_balance ?? 0, `GCU Card# ${pid}`)
      .run()
      .catch((error) => console.error('gcu credit event', error))
    return { total: user?.credit_balance ?? 0, paid: Math.max(0, user?.paid ?? 0) }
  }
  let balance = await creditEvent(-SEND_CREDIT_COST, 'adjustment', 'card_send')

  const id = newSendId()
  const shareUrl = `${appUrl(env)}/gcu/${pid}?s=${id}`
  const artistPayoutCents = session.phoneE164 === TEST_LOGIN_PHONE ? 0 : ARTIST_PAYOUT_CENTS
  try {
    await db
      .prepare(
        `INSERT INTO gcu_sends (id, pid, user_id, method, destination, from_name, to_name, note, status, created_at,
           custom_message, signature, custom_inside, custom_cover, artist, artist_url, artist_id, artist_store_id, artist_payout_cents, copy_to)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, pid, session.userId, method, destination, fromName, toName || null, note || null, now,
        insideBytes ? customMessage || null : null, insideBytes ? signature || null : null, insideBytes ? 1 : 0, coverBytes ? 1 : 0,
        row.artist || null, row.artist_url || null, row.artist_id ?? null, row.artist_store_id ?? null, artistPayoutCents, copyTo || null)
      .run()
  } catch (error) {
    console.error('gcu send save', pid, error)
    balance = await refundGcuCharge(db, session.userId, pid)
    return json(
      {
        error: 'Sending isn’t working right now, so your credits weren’t used. Please try again in a few minutes.',
        creditBalance: balance.total,
        paidCreditBalance: balance.paid,
      },
      502,
    )
  }

  const coverUrl = coverBytes ? `${url.origin}/gcu/${pid}/gift/${id}/cover.jpg` : ''
  const message = {
    method,
    destination,
    fromName,
    toName,
    shareUrl,
    imageUrl: coverUrl || row.image3d_url || row.front_url,
    title: row.title,
    escapeHtml: deps.escapeHtml,
  }
  try {
    if (insideBytes) await putAsset(env, sendInsideAsset(id), insideBytes, 'image/jpeg')
    if (coverBytes) await putAsset(env, sendCoverAsset(id), coverBytes, 'image/jpeg')
    if (sendAt) {
      await db.prepare(`UPDATE gcu_sends SET status = 'scheduled', send_at = ? WHERE id = ?`).bind(sendAt, id).run()
      return json({
        ok: true,
        scheduled: true,
        sendAt,
        shareUrl,
        deliveredTo: destination,
        creditBalance: balance.total,
        paidCreditBalance: balance.paid,
        message: `Card scheduled for ${destination}. ${SEND_CREDIT_COST} credits used.`,
      })
    }
    await deliverGcuMessage(env, deps, message)
  } catch (error) {
    console.error('gcu send', pid, error)
    balance = await refundGcuCharge(db, session.userId, pid)
    await db.prepare(`UPDATE gcu_sends SET status = 'failed', error = ? WHERE id = ?`).bind(String(error?.message || error).slice(0, 500), id).run()
    const what = method === 'email' ? 'Email' : 'Text'
    return json({ error: `${what} delivery isn’t working right now, so your credits weren’t used. Please try again in a few minutes.`, creditBalance: balance.total, paidCreditBalance: balance.paid }, 502)
  }
  let copyFailed = false
  if (copyTo) {
    try {
      await deps.sendEmailDelivery({ env, to: copyTo, copy: giftCopy({ ...message, forSender: true }) })
    } catch (error) {
      console.error('gcu sender copy', pid, error)
      copyFailed = true
    }
  }
  await db.prepare(`UPDATE gcu_sends SET status = 'sent' WHERE id = ?`).bind(id).run()
  return json({
    ok: true,
    shareUrl,
    deliveredTo: destination,
    copyFailed,
    creditBalance: balance.total,
    paidCreditBalance: balance.paid,
    message: `Card sent to ${destination}. ${SEND_CREDIT_COST} credits used.`,
  })
}

const handleGift = async (env, pid, id) => {
  const db = env.ACCOUNT_DB
  const gift = id && (await db.prepare(`SELECT * FROM gcu_sends WHERE id = ? AND pid = ? AND status = 'sent'`).bind(id, pid).first())
  if (!gift) return json({ error: 'This card link has expired or is incorrect.' }, 404)
  await db
    .prepare('UPDATE gcu_sends SET open_count = open_count + 1, opened_at = COALESCE(opened_at, ?) WHERE id = ?')
    .bind(new Date().toISOString(), id)
    .run()
  return json({
    from: gift.from_name,
    to: gift.to_name || '',
    note: gift.note || '',
    inside: gift.custom_inside ? `/gcu/${pid}/gift/${id}/inside.jpg` : null,
    cover: gift.custom_cover ? `/gcu/${pid}/gift/${id}/cover.jpg` : null,
  })
}

const handleGiftCover = async (env, pid, id) => {
  const gift = await env.ACCOUNT_DB.prepare(`SELECT custom_cover FROM gcu_sends WHERE id = ? AND pid = ?`).bind(id, pid).first()
  const found = gift?.custom_cover ? await getAsset(env, sendCoverAsset(id)) : null
  if (!found) return json({ error: 'Not found.' }, 404)
  return new Response(found.value, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' },
  })
}

const toBase64 = (bytes) => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (let i = 0; i < data.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

const imageFile = (bytes) => {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (data.length < 1000 || data.length > MAX_INSIDE_BYTES) return null
  const jpeg = data[0] === 0xff && data[1] === 0xd8
  const png = data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47
  if (!jpeg && !png) return null
  return { type: jpeg ? 'image/jpeg' : 'image/png', content: toBase64(data) }
}

const fetchImageFile = async (url) => {
  if (!url) return null
  const res = await fetchGcu(url).catch(() => null)
  if (!res?.ok || !(res.headers.get('content-type') || '').startsWith('image/')) return null
  return imageFile(await res.arrayBuffer())
}

const thumbFile = async (image) => {
  try {
    const jpeg = await createCoverThumbJpeg(`data:${image.type};base64,${image.content}`)
    return imageFile(jpeg)
  } catch (error) {
    console.error('gcu print thumb', error)
    return null
  }
}

// The card the recipient actually opened: their custom cover and inside when the sender
// changed them, otherwise the catalog images. Used for the $5 Stripe keepsake print.
export const loadGiftPrintFiles = async (env, pid, id) => {
  gcuFetchKey = String(env.GCU_FETCH_KEY || '')
  if (!env.ACCOUNT_DB) return { error: 'Printed cards are not available right now.', status: 503 }
  const gift = await env.ACCOUNT_DB
    .prepare(
      `SELECT id, from_name, to_name, custom_inside, custom_cover FROM gcu_sends
       WHERE id = ? AND pid = ? AND status = 'sent'`,
    )
    .bind(id, pid)
    .first()
  if (!gift) return { error: 'This card is no longer available to print.', status: 404 }
  const row = await getRow(env.ACCOUNT_DB, pid)

  let cover = null
  if (gift.custom_cover) {
    const found = await getAsset(env, sendCoverAsset(id))
    cover = found?.value ? imageFile(found.value) : null
  } else {
    cover = await fetchImageFile(row?.front_url)
  }
  if (!cover) return { error: 'This card’s cover isn’t available to print right now.', status: 422 }

  let inside = null
  if (gift.custom_inside) {
    const found = await getAsset(env, sendInsideAsset(id))
    inside = found?.value ? imageFile(found.value) : null
  } else {
    const found = await getAsset(env, insideAsset(pid))
    inside = found?.value ? imageFile(found.value) : null
  }
  if (!inside) return { error: 'This card’s inside isn’t available to print right now.', status: 422 }

  return {
    fromName: gift.from_name || '',
    toName: gift.to_name || '',
    title: row?.title || '',
    cover,
    inside,
    coverThumb: await thumbFile(cover),
    insideThumb: await thumbFile(inside),
  }
}

const handleGiftInside = async (env, pid, id) => {
  const gift = await env.ACCOUNT_DB.prepare(`SELECT custom_inside FROM gcu_sends WHERE id = ? AND pid = ? AND status = 'sent'`).bind(id, pid).first()
  const found = gift?.custom_inside ? await getAsset(env, sendInsideAsset(id)) : null
  if (!found) return json({ error: 'Not found.' }, 404)
  return new Response(found.value, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' },
  })
}

const route = async (request, env, url, { pid, action, id }, deps) => {
  await ensureTable(env.ACCOUNT_DB)
  const { method } = request
  if (method === 'GET' && action === 'page') return handlePage(env, pid, url.origin)
  if (method === 'GET' && action === 'info') return handleInfo(env, pid)
  if (method === 'GET' && action === 'preview') return handlePreview(env, pid)
  if (method === 'GET' && action === 'inside.jpg') return handleInsideImage(env, pid)
  if (method === 'GET' && action === 'cover') return handleCover(env, pid)
  if (method === 'GET' && action === 'cover.png') return handleCoverArt(env, pid)
  if (method === 'POST' && action === 'inside') return handleInsideUpload(request, env, pid, url)
  if (method === 'POST' && action === 'send') return handleSend(request, env, pid, deps, url)
  if (method === 'GET' && action === 'gift') return handleGift(env, pid, id)
  if (method === 'GET' && action === 'gift-inside') return handleGiftInside(env, pid, id)
  if (method === 'GET' && action === 'gift-cover') return handleGiftCover(env, pid, id)
  if (method === 'GET' && action === 'tab') return handleTab(env, id, url.searchParams.get('o') === 'l')
  return json({ error: 'Not found.' }, 404)
}

// The page is usually shown on www.card-genie.com (GitHub Pages) and calls back here cross-origin.
// GCU's Size/Quality, Pricing and Shipping tabs, cleaned of scripts and handlers so the replica can show them inline.
const handleTab = async (env, tab, landscape) => {
  const key = `gcu-tab:${tab}:${landscape ? 'l' : 'p'}`
  let html = env.CARD_STORE ? await env.CARD_STORE.get(key) : null
  if (!html) {
    const orientation = encodeURIComponent(landscape ? '7" x 5"' : '5" x 7"')
    const res = await fetchGcu(`${SITE}/community/card_details_tabs.asp?ajax=true&tab_num=${tab}&orientation=${orientation}`)
    if (!res.ok) return json({ error: `GreetingCardUniverse returned ${res.status}.` }, 502)
    html = (await res.text())
      .replace(/<(script|style|iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(script|iframe|object|embed|link|meta|base)\b[^>]*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\b(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
      .replace(/\b(href|src)\s*=\s*(["'])(\/(?!\/)[^"']*)\2/gi, (_, attr, q, path) => `${attr}=${q}${SITE}${path}${q}`)
    if (env.CARD_STORE) await env.CARD_STORE.put(key, html, { expirationTtl: 86400 })
  }
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } })
}

// Quarters follow Pacific time: 2026-Q4 runs Oct 1 00:00 PT up to Jan 1 00:00 PT.
const pacificMidnightIso = (year, month) => {
  for (const offsetHours of [7, 8]) {
    const at = new Date(Date.UTC(year, month - 1, 1, offsetHours))
    const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(at)
    if (Number(hour) === 0) return at.toISOString()
  }
  return new Date(Date.UTC(year, month - 1, 1, 8)).toISOString()
}

export const currentQuarter = (now = new Date()) => {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' })
    .format(now)
    .split('-')
    .map(Number)
  return `${year}-Q${Math.floor((month - 1) / 3) + 1}`
}

/** What each artist is owed for GCU cards sent in a quarter like "2026-Q4". */
export const getArtistPayouts = async (env, quarter) => {
  const match = String(quarter || '').match(/^(\d{4})-Q([1-4])$/)
  if (!match) throw new Error('Choose a quarter like 2026-Q4.')
  const year = Number(match[1])
  const q = Number(match[2])
  const from = pacificMidnightIso(year, (q - 1) * 3 + 1)
  const to = q === 4 ? pacificMidnightIso(year + 1, 1) : pacificMidnightIso(year, q * 3 + 1)
  await ensureTable(env.ACCOUNT_DB)
  const { results } = await env.ACCOUNT_DB.prepare(
    `SELECT COALESCE(s.artist_id, c.artist_id) AS artist_id, COALESCE(s.artist_store_id, c.artist_store_id) AS store_id,
       COALESCE(s.artist, c.artist) AS artist, COALESCE(s.artist_url, c.artist_url) AS artist_url, s.pid,
       COUNT(*) AS sends, SUM(s.artist_payout_cents) AS cents, MAX(s.created_at) AS last_at
     FROM gcu_sends s LEFT JOIN gcu_cards c ON c.pid = s.pid
     WHERE s.status = 'sent' AND s.artist_payout_cents > 0 AND s.created_at >= ? AND s.created_at < ?
     GROUP BY 1, 2, 3, 4, 5
     ORDER BY last_at DESC`,
  )
    .bind(from, to)
    .all()
  // One payee per GCU artist id; sends without one fall back to the artist page, then the name.
  const byArtist = new Map()
  for (const r of results || []) {
    const key = r.artist_id ? `id:${r.artist_id}` : r.artist_url ? `url:${String(r.artist_url).toLowerCase()}` : `name:${r.artist || ''}`
    let a = byArtist.get(key)
    if (!a) {
      a = { artistId: r.artist_id || null, storeId: r.store_id || null, artist: r.artist || 'Unknown artist', artistUrl: r.artist_url || null, sends: 0, cents: 0, pids: new Map() }
      byArtist.set(key, a)
    }
    const sends = Number(r.sends) || 0
    a.sends += sends
    a.cents += Number(r.cents) || 0
    a.pids.set(r.pid, (a.pids.get(r.pid) || 0) + sends)
  }
  const artists = [...byArtist.values()]
    .map(({ pids, ...a }) => {
      const cardSends = [...pids].map(([pid, sends]) => ({ pid, sends })).sort((x, y) => y.sends - x.sends || x.pid.localeCompare(y.pid))
      return { ...a, cards: cardSends.map((c) => c.pid), cardSends }
    })
    .sort((x, y) => y.cents - x.cents || x.artist.localeCompare(y.artist))
  return {
    quarter: `${year}-Q${q}`,
    from,
    to,
    centsPerSend: ARTIST_PAYOUT_CENTS,
    artists,
    totalSends: artists.reduce((n, a) => n + a.sends, 0),
    totalCents: artists.reduce((n, a) => n + a.cents, 0),
  }
}

export const handleGcuRequest = async (request, env, url, match, corsHeaders, deps) => {
  gcuFetchKey = String(env.GCU_FETCH_KEY || '')
  const res = await route(request, env, url, match, deps)
  const out = new Response(res.body, res)
  for (const [k, v] of Object.entries(corsHeaders)) out.headers.set(k, v)
  // Without this, a copy cached from a same-origin visit (no CORS headers) is reused cross-origin.
  out.headers.set('Vary', 'Origin')
  return out
}
