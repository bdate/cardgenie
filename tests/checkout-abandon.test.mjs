import test from 'node:test'
import assert from 'node:assert/strict'
import { isInternalCheckout, summarizeCheckoutAbandon } from '../worker/checkout-abandon.js'

const session = (overrides) => ({
  id: 'cs_live_example',
  status: 'expired',
  payment_status: 'unpaid',
  created: Date.parse('2026-12-18T20:13:34.000Z') / 1000,
  client_reference_id: 'shopper-1',
  metadata: { userId: 'shopper-1', kind: 'reminder_plan' },
  cancel_url: 'https://www.card-genie.com/reminders/?reminders=cancel',
  ...overrides,
})

test('counts shoppers who opened Stripe and never paid', () => {
  const users = {
    'shopper-1': { phone_e164: 'email:one@example.com', email: 'one@example.com' },
    'shopper-2': { phone_e164: '+15551212', email: 'two@example.com' },
    'admin-1': { phone_e164: '+19259637453', email: 'nasser@gcuniverse.com' },
    'test-1': { phone_e164: '+19255551234#retired-1', email: null },
  }
  const summary = summarizeCheckoutAbandon([
    session({ client_reference_id: 'shopper-1', metadata: { userId: 'shopper-1' } }),
    session({
      id: 'cs_paid',
      status: 'complete',
      payment_status: 'paid',
      client_reference_id: 'shopper-2',
      metadata: { userId: 'shopper-2' },
    }),
    session({
      id: 'cs_later',
      status: 'expired',
      client_reference_id: 'shopper-2',
      metadata: { userId: 'shopper-2' },
    }),
    session({
      id: 'cs_open',
      status: 'open',
      client_reference_id: 'shopper-3',
      metadata: { userId: 'shopper-3' },
      created: Date.parse('2026-12-20T15:37:14.000Z') / 1000,
    }),
    session({ client_reference_id: 'admin-1', metadata: { userId: 'admin-1' } }),
    session({ client_reference_id: 'test-1', metadata: { userId: 'test-1' } }),
    session({
      client_reference_id: 'qa-price-1',
      metadata: {},
    }),
  ], users)

  assert.equal(summary.started, 3)
  assert.equal(summary.paid, 1)
  assert.equal(summary.unpaid, 2)
  assert.equal(summary.left, 1)
  assert.equal(summary.open, 1)
})

test('period counts only people who opened Stripe in that range', () => {
  const users = {
    'shopper-1': { phone_e164: 'email:one@example.com', email: 'one@example.com' },
  }
  const summary = summarizeCheckoutAbandon([
    session({ client_reference_id: 'shopper-1', metadata: { userId: 'shopper-1' } }),
  ], users, { startDay: '2026-12-19', endDay: '2026-12-20' })
  assert.equal(summary.unpaid, 0)
})

test('treats admin, test, and local checkouts as internal', () => {
  assert.equal(isInternalCheckout(session({}), { phone_e164: '+19259637453' }), true)
  assert.equal(isInternalCheckout(session({ cancel_url: 'http://localhost:5173/?card=1' }), null), true)
  assert.equal(isInternalCheckout(session({}), { phone_e164: '+13086601728', email: 'shopper@example.com' }), false)
})
