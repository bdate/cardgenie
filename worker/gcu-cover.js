// Custom-front cards (GCU "Personalize Cover & Inside") keep the photo and the
// cover line as separate layers on top of a PNG. This reads that layout from
// the same editor a shopper gets at /shopping/card/edit_cover.asp.

const SITE = 'https://www.greetingcarduniverse.com'
const PREVIEW = { portrait: { w: 465, h: 651 }, landscape: { w: 651, h: 465 } }

const decodeEntities = (s) =>
  String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')

const cleanCoverLine = (value) =>
  decodeEntities(value)
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 120)

export const parseCoverPage = (html) => {
  const ocid = html.match(/\bocid:\s*(\d+)/)?.[1]
  const tag = html.match(/<img\b[^>]*\bid\s*=\s*["']cover_img["'][^>]*>/i)?.[0]
  const src = tag?.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1]
  if (!ocid || !src) return null
  let art
  try {
    art = new URL(src, SITE)
  } catch {
    return null
  }
  if (art.origin !== SITE || !art.pathname.toLowerCase().endsWith('.png')) return null
  const portrait = html.match(/\bis_portrait:\s*(\d+)/)?.[1] !== '0'
  return { ocid, art: art.href, preview: portrait ? PREVIEW.portrait : PREVIEW.landscape }
}

export const parseCoverTextList = (html) => {
  const texts = []
  const re = /<textarea\b[^>]*\bid\s*=\s*["']txt_(\d+)["'][^>]*>([\s\S]*?)<\/textarea>/gi
  for (const match of String(html || '').matchAll(re)) {
    const text = cleanCoverLine(match[2])
    if (text) texts.push({ id: match[1], text })
  }
  return texts
}

const num = (value) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 && n < 20000 ? n : null
}

// Text boxes are in the editor's preview pixels. A transparency entry is a photo
// area, stored in the full-size editor pixels (about the PNG size). The browser
// finds closed openings in the PNG, and keeps an opening that runs off the edge
// when one of these boxes sits inside it.
export const coverLayoutFrom = (page, payload) => {
  if (!page) return null
  const edata = payload?.edata && typeof payload.edata === 'object' ? payload.edata : {}
  const byId = new Map(parseCoverTextList(payload?.html?.text_list).map((area) => [area.id, area.text]))
  const texts = []
  const windows = []
  let photo = false
  for (const el of Object.values(edata)) {
    if (el?.etype === 'transparency') {
      photo = true
      const left = num(el.left)
      const top = num(el.top)
      const width = num(el.iwidth)
      const height = num(el.iheight)
      if (left != null && top != null && width && height && windows.length < 6) windows.push({ left, top, width, height })
    }
    if (el?.etype !== 'text' || texts.length >= 6) continue
    const id = String(el.eid || '')
    const text = byId.get(id)
    const left = num(el.left)
    const top = num(el.top)
    const width = num(el.iwidth)
    const height = num(el.iheight)
    if (!text || left == null || top == null || !width || !height) continue
    texts.push({ id, text, left, top, width, height })
  }
  if (!texts.length && !photo) return null
  return { art: page.art, preview: page.preview, texts, windows, photo }
}

const cookieHeader = (jar) => [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ')

const takeCookies = (res, jar) => {
  const lines = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  for (const line of lines) {
    const pair = String(line).split(';', 1)[0]
    const eq = pair.indexOf('=')
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
  }
}

// The editor answers 301 to the community homepage until the visitor has the
// pin cookie that any product-page visit sets.
const gcuOpen = async (url, jar, fetchImpl, headers, init = {}, hops = 0) => {
  const res = await fetchImpl(url, {
    redirect: 'manual',
    ...init,
    headers: { ...headers, cookie: cookieHeader(jar), ...(init.headers || {}) },
  })
  takeCookies(res, jar)
  if (hops > 4 || res.status < 300 || res.status >= 400) return res
  const loc = res.headers.get('location') || ''
  if (!loc || loc.startsWith('/community')) return res
  return gcuOpen(new URL(loc, url).href, jar, fetchImpl, headers, init, hops + 1)
}

export const fetchCoverLayout = async (pid, fetchImpl = fetch, extraHeaders = {}) => {
  const headers = {
    'User-Agent': 'CardGenie/1.0 (+https://www.card-genie.com)',
    Accept: '*/*',
    ...extraHeaders,
  }
  const jar = new Map()
  const pageUrl = `${SITE}/shopping/card/edit_cover.asp?do_add=1&pid=${encodeURIComponent(pid)}&src=cd`
  let res = await gcuOpen(pageUrl, jar, fetchImpl, headers, {
    headers: { Referer: `${SITE}/${pid}` },
  })
  if (res.status !== 200) {
    await gcuOpen(`${SITE}/${pid}`, jar, fetchImpl, headers).catch(() => null)
    res = await gcuOpen(pageUrl, jar, fetchImpl, headers, { headers: { Referer: `${SITE}/${pid}` } })
  }
  if (res.status !== 200) return null
  const page = parseCoverPage(await res.text())
  if (!page) return null
  const dataRes = await gcuOpen(pageUrl, jar, fetchImpl, headers, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: pageUrl },
    body: JSON.stringify({ cmd: 'get_elements', ocid: Number(page.ocid), do_ui_init: 1 }),
  })
  if (dataRes.status !== 200) return null
  let payload
  try {
    payload = await dataRes.json()
  } catch {
    return null
  }
  return coverLayoutFrom(page, payload)
}
