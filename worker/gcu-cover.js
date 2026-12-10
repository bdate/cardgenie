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
  const layout = coverLayoutFrom(page, payload)
  if (!layout) return null
  await measureTextInk(layout, payload, jar, fetchImpl, headers)
  return layout
}

const u32 = (bytes, offset) =>
  ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0

const concatBytes = (parts) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const inflateZlib = async (bytes) => {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const paeth = (a, b, c) => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

// Greeting Card Universe draws the cover line as a PNG stretched into the text
// box. The glyphs are often only part of that image. This is their ink, in
// image pixels, so the page can match that size.
export const pngInkBox = async (bytes) => {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (buf.length < 8 || buf[0] !== 0x89) return null
  let offset = 8
  let width = 0
  let height = 0
  let bit = 0
  let color = 0
  let interlace = 0
  let trns = null
  const idat = []
  while (offset + 8 <= buf.length) {
    const len = u32(buf, offset)
    const type = String.fromCharCode(buf[offset + 4], buf[offset + 5], buf[offset + 6], buf[offset + 7])
    const data = buf.subarray(offset + 8, offset + 8 + len)
    if (type === 'IHDR' && data.length >= 13) {
      width = u32(data, 0)
      height = u32(data, 4)
      bit = data[8]
      color = data[9]
      interlace = data[12]
    } else if (type === 'tRNS' && color === 0 && data.length >= 2) trns = (data[0] << 8) | data[1]
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    offset += 12 + len
  }
  if (!width || !height || bit !== 8 || interlace || (color !== 0 && color !== 4) || width * height > 2000000) return null
  const channels = color === 4 ? 2 : 1
  let raw
  try {
    raw = await inflateZlib(concatBytes(idat))
  } catch {
    return null
  }
  const stride = width * channels
  if (raw.length < height * (stride + 1)) return null
  const rows = new Uint8Array(height * stride)
  let src = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[src++]
    const row = rows.subarray(y * stride, (y + 1) * stride)
    const prev = y ? rows.subarray((y - 1) * stride, y * stride) : null
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? row[i - channels] : 0
      const up = prev ? prev[i] : 0
      const ul = prev && i >= channels ? prev[i - channels] : 0
      const v = raw[src++]
      if (filter === 1) row[i] = (v + left) & 255
      else if (filter === 2) row[i] = (v + up) & 255
      else if (filter === 3) row[i] = (v + ((left + up) >> 1)) & 255
      else if (filter === 4) row[i] = (v + paeth(left, up, ul)) & 255
      else row[i] = v
    }
  }
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels
      const gray = rows[i]
      const alpha = channels === 2 ? rows[i + 1] : 255
      const clear = channels === 2 ? alpha < 16 : trns != null && gray === trns
      if (clear) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, width, height }
}

const roundBox = (value) => Math.round(value * 100) / 100

const measureTextInk = async (layout, payload, jar, fetchImpl, headers) => {
  const edata = payload?.edata && typeof payload.edata === 'object' ? payload.edata : {}
  const byId = new Map(
    Object.values(edata)
      .filter((el) => el?.etype === 'text')
      .map((el) => [String(el.eid), el]),
  )
  await Promise.all(
    layout.texts.map(async (text) => {
      const src = byId.get(text.id)?.iurl
      if (!src || !text.width || !text.height) return
      let url
      try {
        url = new URL(src, SITE).href
      } catch {
        return
      }
      try {
        const res = await gcuOpen(url, jar, fetchImpl, headers)
        if (res.status !== 200) return
        const ink = await pngInkBox(new Uint8Array(await res.arrayBuffer()))
        if (!ink?.w || !ink?.h) return
        text.ink = {
          x: roundBox((ink.x / ink.width) * text.width),
          y: roundBox((ink.y / ink.height) * text.height),
          w: roundBox((ink.w / ink.width) * text.width),
          h: roundBox((ink.h / ink.height) * text.height),
        }
      } catch {
        // The line still shows. The page sizes it from the box when the ink is missing.
      }
    }),
  )
}
