import test from 'node:test'
import assert from 'node:assert/strict'
import { galleryDuplicateKey, selectVisibleGalleryCards } from '../worker/gallery-cards.js'

const row = (id, groupKey, wentOut = false) => ({ id, groupKey, wentOut })

test('an unsent copy of the same card is hidden, and the newest stays', () => {
  const visible = selectVisibleGalleryCards([
    row('new', 'mom|birthday|nasser|happy birthday'),
    row('old', 'mom|birthday|nasser|happy birthday'),
    row('other', 'dad|birthday|nasser|happy birthday'),
  ])
  assert.deepEqual(visible.map((card) => card.id), ['new', 'other'])
})

test('a sent or printed card stays, and extra unsent copies of it are hidden', () => {
  const visible = selectVisibleGalleryCards([
    row('draft', 'mom|birthday|nasser|happy birthday', false),
    row('sent', 'mom|birthday|nasser|happy birthday', true),
    row('older-draft', 'mom|birthday|nasser|happy birthday', false),
    row('printed', 'mom|birthday|nasser|happy birthday', true),
  ])
  assert.deepEqual(visible.map((card) => card.id), ['sent', 'printed'])
})

test('two cards that both went out both stay', () => {
  const visible = selectVisibleGalleryCards([
    row('sent-again', 'mom|birthday|nasser|happy birthday', true),
    row('sent-first', 'mom|birthday|nasser|happy birthday', true),
  ])
  assert.deepEqual(visible.map((card) => card.id), ['sent-again', 'sent-first'])
})

test('the duplicate key follows the recipient, occasion, sender, and message', () => {
  const record = {
    card: { message: '  Happy   Birthday ' },
    details: { recipientName: 'Mom', occasion: 'Birthday', senderName: 'Nasser' },
  }
  const again = galleryDuplicateKey({ id: 'a', recipient_name: 'ignored' }, record)
  const same = galleryDuplicateKey(
    { id: 'b' },
    { card: { message: 'happy birthday' }, details: { recipientName: 'mom', occasion: 'birthday', senderName: 'nasser' } },
  )
  const differentMessage = galleryDuplicateKey(
    { id: 'c' },
    { card: { message: 'Another wish' }, details: record.details },
  )
  assert.equal(again, same)
  assert.notEqual(again, differentMessage)
  assert.equal(galleryDuplicateKey({ id: 'missing' }, null), 'id:missing')
})
