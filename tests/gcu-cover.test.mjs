import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { coverLayoutFrom, parseCoverPage, parseCoverTextList, pngInkBox } from '../worker/gcu-cover.js'

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  crcTable[n] = c
}
const crc32 = (bytes) => {
  let c = 0xffffffff
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), 8 + data.length)
  return out
}
const grayAlphaPng = (width, height, paint) => {
  const stride = width * 2
  const raw = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [gray, alpha] = paint(x, y)
      const o = y * (stride + 1) + 1 + x * 2
      raw[o] = gray
      raw[o + 1] = alpha
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 4
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const pageHtml = readFileSync(new URL('../worker/gcu-page.html', import.meta.url), 'utf8')
const holesFromPixels = new Function(
  `${pageHtml.slice(pageHtml.indexOf('function holesFromPixels'), pageHtml.indexOf('function orderHoles'))}; return holesFromPixels`,
)()

const solid = (w, h) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255
  return data
}
const clear = (data, w, x, y, rw, rh) => {
  for (let yy = y; yy < y + rh; yy++) {
    for (let xx = x; xx < x + rw; xx++) data[(yy * w + xx) * 4 + 3] = 0
  }
}

test('custom cover layout keeps GCU’s default wording and photo flag', () => {
  const page = parseCoverPage(`
    <img id="cover_img" class="ec_img_portrait" src="/images/csphoto/1107/00/00/31/82/98/on5gsjd1rk5_org.png">
    <script>window.ecd = { ocid: 13181640401511, is_portrait: 1 }</script>
  `)
  assert.equal(page.ocid, '13181640401511')
  assert.equal(page.preview.w, 465)
  assert.equal(page.preview.h, 651)
  assert.equal(page.art, 'https://www.greetingcarduniverse.com/images/csphoto/1107/00/00/31/82/98/on5gsjd1rk5_org.png')
  assert.deepEqual(parseCoverTextList('<textarea id="txt_7">\n LITTLE ROSE OF TEXAS </textarea>'), [
    { id: '7', text: 'LITTLE ROSE OF TEXAS' },
  ])
  const layout = coverLayoutFrom(page, {
    html: { text_list: '<textarea id="txt_7">LITTLE ROSE OF TEXAS</textarea>' },
    edata: {
      7: { eid: '7', etype: 'text', left: 66, top: 458, iwidth: 324, iheight: 196 },
      8: { eid: '8', etype: 'transparency', left: 598, top: 1006, iwidth: 218, iheight: 272 },
    },
  })
  assert.equal(layout.photo, true)
  assert.equal(layout.windows.length, 1)
  assert.equal(layout.windows[0].left, 598)
  assert.equal(layout.texts[0].text, 'LITTLE ROSE OF TEXAS')
  assert.equal(layout.texts[0].top, 458)
  assert.equal(parseCoverPage('<img id="cover_img" src="https://example.com/a.png">'), null)
})

test('cover text ink is the opaque part of Greeting Card Universe’s text image', async () => {
  const png = grayAlphaPng(10, 8, (x, y) => (x >= 2 && x < 6 && y >= 1 && y < 4 ? [30, 255] : [0, 0]))
  const ink = await pngInkBox(png)
  assert.deepEqual({ x: ink.x, y: ink.y, w: ink.w, h: ink.h, width: ink.width, height: ink.height }, {
    x: 2, y: 1, w: 4, h: 3, width: 10, height: 8,
  })
  assert.equal(ink.color, '#1e1e1e')
})

const indexedPng = (width, height, paint) => {
  const raw = Buffer.alloc(height * (width + 1))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = paint(x, y)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 3
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('PLTE', Buffer.from([255, 255, 255, 255, 102, 102])),
    chunk('tRNS', Buffer.from([0, 255])),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('a colored script image keeps its ink, color, and one joined stroke', async () => {
  const png = indexedPng(24, 16, (x, y) => (x >= 2 && x < 20 && y >= 3 && y < 8 ? 1 : 0))
  const ink = await pngInkBox(png)
  assert.equal(ink.color, '#ff6666')
  assert.equal(ink.parts, 1)
  assert.deepEqual({ x: ink.x, y: ink.y, w: ink.w, h: ink.h }, { x: 2, y: 3, w: 18, h: 5 })
})

test('an open photo panel counts when GCU marks it, and a closed window still counts', () => {
  const w = 200, h = 100
  const data = solid(w, h)
  clear(data, w, 0, 0, 80, 90)
  clear(data, w, 120, 20, 60, 50)
  const holes = holesFromPixels(data, w, h, [
    { left: 10, top: 10, width: 50, height: 60 },
    { left: 125, top: 25, width: 40, height: 30 },
  ])
  assert.deepEqual(holes, [
    { x: 0, y: 0, w: 80, h: 90 },
    { x: 120, y: 20, w: 60, h: 50 },
  ])
})

test('transparent margin around a card is not a photo', () => {
  const w = 200, h = 100
  const data = solid(w, h)
  clear(data, w, 0, 0, w, 4)
  clear(data, w, 0, h - 4, w, 4)
  clear(data, w, 0, 0, 4, h)
  clear(data, w, w - 4, 0, 4, h)
  clear(data, w, 70, 30, 50, 40)
  const holes = holesFromPixels(data, w, h, [{ left: 75, top: 35, width: 40, height: 30 }])
  assert.deepEqual(holes, [{ x: 70, y: 30, w: 50, h: 40 }])
})

test('a photo box that only leaks to the edge keeps the box, not the whole card', () => {
  const w = 100, h = 100
  const data = solid(w, h)
  clear(data, w, 0, 0, w, 2)
  clear(data, w, 40, 2, 1, 28)
  clear(data, w, 30, 30, 40, 40)
  const holes = holesFromPixels(data, w, h, [{ left: 30, top: 30, width: 40, height: 40 }])
  assert.deepEqual(holes, [{ x: 30, y: 30, w: 40, h: 40 }])
})
