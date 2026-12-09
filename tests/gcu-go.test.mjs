import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const worker = readFileSync(new URL('../worker/gcu.js', import.meta.url), 'utf8')
const matchGcuPath = new Function(
  `${worker.slice(worker.indexOf('export const matchGcuPath'), worker.indexOf('\nconst DETAIL_COLUMNS')).replace('export const ', 'const ')}; return matchGcuPath`,
)()
const page = readFileSync(new URL('../functions/[[path]].js', import.meta.url), 'utf8')
const pageMatch = new RegExp(page.match(/path\.match\(\/(.+?)\/i\)/)[1], 'i')
const html = readFileSync(new URL('../worker/gcu-page.html', import.meta.url), 'utf8')
const direct = new RegExp(html.match(/const DIRECT = \/(.+?)\/i\.test/)[1], 'i')
const checkout = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8')
const returnPath = new RegExp(`^${checkout.match(/gcuReturnPath = \/\^(.+?)\$\//)[1]}$`)

test('gcu /go serves the card page and leaves the product address alone', () => {
  assert.deepEqual(matchGcuPath('/gcu/1898734'), { pid: '1898734', action: 'page', id: null })
  assert.deepEqual(matchGcuPath('/gcu/1898734/'), { pid: '1898734', action: 'page', id: null })
  assert.deepEqual(matchGcuPath('/GCU/1898734'), { pid: '1898734', action: 'page', id: null })
  assert.deepEqual(matchGcuPath('/gcu/1898734/go'), { pid: '1898734', action: 'page', id: null })
  assert.deepEqual(matchGcuPath('/gcu/1898734/go/'), { pid: '1898734', action: 'page', id: null })
  assert.deepEqual(matchGcuPath('/gcu/01898734/Go'), { pid: '1898734', action: 'page', id: null })
  assert.equal(matchGcuPath('/gcu/1898734/info').action, 'info')
  assert.equal(matchGcuPath('/gcu/1898734/go/extra'), null)
  for (const path of ['/gcu/1898734', '/gcu/1898734/', '/gcu/1898734/go', '/gcu/1898734/go/', '/GCU/1898734/Go']) {
    assert.match(path, pageMatch, path)
  }
  assert.doesNotMatch('/gcu/1898734/info', pageMatch)
  assert.equal(direct.test('/gcu/1898734/go'), true)
  assert.equal(direct.test('/gcu/1898734/go/'), true)
  assert.equal(direct.test('/gcu/1898734'), false)
  assert.equal(direct.test('/gcu/1898734/good'), false)
  assert.equal(returnPath.test('/gcu/1898734'), true)
  assert.equal(returnPath.test('/gcu/1898734/go'), true)
  assert.equal(returnPath.test('/gcu/1898734/info'), false)
})

test('a received GCU card offers the $5 Stripe keepsake', () => {
  assert.match(html, /Just \$5, shipping included/)
  assert.match(html, /Buy this card · \$5/)
  assert.match(html, /Continue to payment · \$5/)
  assert.match(html, /\/gift\/\$\{GIFT_ID\}\/print/)
  assert.doesNotMatch(html, /Get it printed for/)
  assert.equal(matchGcuPath('/gcu/1596890/gift/abcdefgh/print'), null)
  assert.match(checkout, /gcuPrint = url\.pathname\.match/)
  assert.match(checkout, /handleGcuRecipientPrintCheckout/)
})
