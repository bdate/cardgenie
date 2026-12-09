import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultTextWarningHtml, deliveryMethods, unchangedDefaultLines } from '../shared/send-card-panel.js'

test('GCU hides mail and Card Genie keeps every send choice', () => {
  assert.deepEqual(
    deliveryMethods({ includeMail: false }).map((method) => method.label),
    ['Email', 'Text', 'List'],
  )
  assert.deepEqual(
    deliveryMethods().map((method) => method.id),
    ['email', 'text', 'list', 'mail'],
  )
})

test('unchanged default wording is listed, and edited lines are not', () => {
  const lines = unchangedDefaultLines({
    cover: [
      { label: 'Cover message 1', original: '1999', current: '1999', index: 0 },
      { label: 'Cover message 2', original: '2026', current: '2027', index: 1 },
    ],
    inside: { original: 'Happy birthday\nto you', current: 'Happy birthday  \nto you' },
  })
  assert.deepEqual(
    lines.map((line) => line.text),
    ['1999', 'Happy birthday\nto you'],
  )
  assert.match(defaultTextWarningHtml(lines, (value) => value), /1999/)
  assert.match(defaultTextWarningHtml(lines, (value) => value), /Keep the default text/)
  assert.match(defaultTextWarningHtml(lines, (value) => value), /You haven’t changed this wording\./)
  assert.doesNotMatch(defaultTextWarningHtml(lines, (value) => value), /Send the card with it/)
  assert.equal(unchangedDefaultLines({ cover: [], inside: { original: '', current: '' } }).length, 0)
})
