import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPaymentReceiptCopy } from '../worker/payment-receipt.js'

test('a reminder-plan receipt says what the payment did and whether every date will get reminders', () => {
  const copy = buildPaymentReceiptCopy({
    kind: 'reminder_plan',
    amountCents: 1000,
    paidAt: '2026-12-23T23:39:01.291Z',
    creditsAdded: 5,
    creditBalance: 7,
    planLimit: 100,
    planUntil: '2027-12-23T23:39:01.186Z',
    reminders: { saved: 54, on: 54, limit: 100, planActive: true },
  })
  assert.equal(copy.subject, 'Your Card Genie receipt for the yearly reminder plan - expires 12/23/2027')
  assert.match(copy.text, /Amount paid: \$10.00/)
  assert.match(copy.text, /started your yearly reminder plan for 100 dates/)
  assert.match(copy.text, /good through December 23, 2027/)
  assert.match(copy.text, /does not renew on its own/)
  assert.match(copy.text, /added 5 credits/)
  assert.match(copy.text, /You now have 7 credits/)
  assert.match(copy.text, /You have 54 dates saved/)
  assert.match(copy.text, /54 of those dates will get reminders/)
  assert.match(copy.text, /You will receive reminders for all of your saved dates/)
})

test('a renewal receipt says another year was added', () => {
  const copy = buildPaymentReceiptCopy({
    kind: 'reminder_plan',
    amountCents: 1000,
    paidAt: '2027-01-01T20:05:21.614Z',
    creditsAdded: 5,
    creditBalance: 12,
    planLimit: 100,
    planUntil: '2028-12-23T23:39:01.186Z',
    renewing: true,
    reminders: { saved: 54, on: 54, limit: 100, planActive: true },
  })
  assert.equal(copy.subject, 'Your Card Genie receipt for the yearly reminder plan - expires 12/23/2028')
  assert.match(copy.text, /added another year/)
  assert.match(copy.text, /good through December 23, 2028/)
  assert.match(copy.text, /unused days/)
  assert.match(copy.text, /You now have 12 credits/)
})
