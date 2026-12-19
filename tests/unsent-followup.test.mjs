import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildUnsentFollowUpCopy,
  isUnsentFollowUpHour,
  shopperFollowUpContact,
  unsentFollowUpWindow,
} from '../worker/unsent-followup.js'

test('an unsent card note names the recipient and links back to the card', () => {
  const copy = buildUnsentFollowUpCopy({
    name: 'Judy Chen',
    recipientName: 'Farris',
    cardUrl: 'https://www.card-genie.com/?resume=card-1',
    optOutUrl: 'https://api.card-genie.com/api/cards/unsent-unsubscribe?u=1&t=abc',
  })
  assert.equal(copy.subject, 'Your card for Farris is still here')
  assert.match(copy.text, /Hi Judy,/)
  assert.match(copy.text, /You made a card for Farris and have not sent it yet/)
  assert.match(copy.text, /resume=card-1/)
  assert.match(copy.html, /Open your card/)
  assert.match(copy.sms, /Reply STOP to opt out/)
})

test('follow-up contact prefers email, and a phone account can be texted', () => {
  assert.deepEqual(
    shopperFollowUpContact({ email: 'pat@example.com', phone_e164: '+15555550100' }),
    { email: 'pat@example.com', phone: '+15555550100' },
  )
  assert.equal(shopperFollowUpContact({ phone_e164: 'email:pat@example.com' }).email, 'pat@example.com')
  assert.equal(shopperFollowUpContact({ phone_e164: '+19255551234' }).phone, '')
})

test('follow-ups wait until the next day, and only go out in Pacific daytime', () => {
  const window = unsentFollowUpWindow(Date.parse('2026-12-20T20:00:00.000Z'))
  assert.equal(window.newest, '2026-12-20T00:00:00.000Z')
  assert.equal(window.oldest, '2026-12-16T20:00:00.000Z')
  assert.equal(isUnsentFollowUpHour(new Date('2026-12-20T18:00:00.000Z')), true)
  assert.equal(isUnsentFollowUpHour(new Date('2026-12-20T08:00:00.000Z')), false)
})
