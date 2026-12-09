import test from 'node:test'
import assert from 'node:assert/strict'
import { coverLayoutFrom, parseCoverPage, parseCoverTextList } from '../worker/gcu-cover.js'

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
