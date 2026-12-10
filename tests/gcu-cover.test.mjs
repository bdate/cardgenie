import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { coverLayoutFrom, parseCoverPage, parseCoverTextList } from '../worker/gcu-cover.js'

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
