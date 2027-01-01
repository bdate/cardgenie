import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRenewalEmail,
  buildRenewalText,
  daysUntilPlanEnd,
  lastPaymentLine,
  reminderCountLine,
  reminderRenewalNote,
  planGoodUntilLabel,
  renewalDetails,
  renewalNoticeKind,
  renewalState,
} from '../worker/reminder-renewal.js'
import { buildReminderEmail } from '../worker/reminder-email.js'
import { activateReminderPlan, addReminder, collectDueReminders, createMemoryReminderDb } from '../worker/reminders.js'

const settings = (planUntil, timeZone = 'America/Los_Angeles') => ({ planUntil, timeZone })

test('days until the plan ends use the shopper’s calendar day', () => {
  const now = new Date('2026-12-16T20:00:00.000Z')
  assert.equal(daysUntilPlanEnd('2026-12-30T23:00:00.000Z', now, 'America/Los_Angeles'), 14)
  assert.equal(daysUntilPlanEnd('2026-12-16T20:00:00.000Z', now, 'America/Los_Angeles'), 0)
})

test('renewal emails go at 14 days, 7 days, the day of, and once after', () => {
  const until = '2026-12-30T20:00:00.000Z'
  assert.equal(renewalNoticeKind(settings(until), new Date('2026-12-16T20:00:00.000Z')), 'before14')
  assert.equal(renewalNoticeKind(settings(until), new Date('2026-12-23T20:00:00.000Z')), 'before7')
  assert.equal(renewalNoticeKind(settings(until), new Date('2026-12-30T18:00:00.000Z')), 'dayOf')
  assert.equal(renewalNoticeKind(settings(until), new Date('2026-12-31T20:00:00.000Z')), 'after')
  assert.equal(renewalNoticeKind(settings(until), new Date('2026-12-10T20:00:00.000Z')), '')
})

test('reminder notes get louder as the end date gets closer, and stay on after it ends', () => {
  const until = '2026-12-30T20:00:00.000Z'
  assert.equal(reminderRenewalNote(settings(until), new Date('2026-11-29T20:00:00.000Z')), null)
  assert.equal(reminderRenewalNote(settings(until), new Date('2026-12-10T20:00:00.000Z')).tone, 'quiet')
  assert.equal(reminderRenewalNote(settings(until), new Date('2026-12-20T20:00:00.000Z')).tone, 'soon')
  assert.equal(reminderRenewalNote(settings(until), new Date('2026-12-28T20:00:00.000Z')).tone, 'urgent')
  const after = reminderRenewalNote(settings(until), new Date('2027-01-05T20:00:00.000Z'))
  assert.equal(after.tone, 'urgent')
  assert.match(after.text, /did not renew/)
  assert.match(reminderRenewalNote(settings(until), new Date('2026-12-10T20:00:00.000Z')).text, /does not renew/)
})

test('My Reminders shows the renewal banner from 30 days out through 30 days after', () => {
  const until = '2026-12-30T20:00:00.000Z'
  assert.equal(renewalState(settings(until), new Date('2026-11-20T20:00:00.000Z')).showBanner, false)
  assert.equal(renewalState(settings(until), new Date('2026-12-05T20:00:00.000Z')).showBanner, true)
  assert.equal(renewalState(settings(until), new Date('2027-01-10T20:00:00.000Z')).showBanner, true)
  assert.equal(renewalState(settings(until), new Date('2027-02-10T20:00:00.000Z')).showBanner, false)
  assert.equal(planGoodUntilLabel(until, 'America/Los_Angeles'), 'December 30, 2027')
  const banner = renewalState(settings(until), new Date('2026-12-16T20:00:00.000Z'), renewalDetails({
    reminders: [{ paused: false }],
    settings: { planUntil: until, planLimit: 100, timeZone: 'America/Los_Angeles' },
    payment: { paidAt: '2025-12-17T20:00:00.000Z', amountCents: 1000 },
    now: new Date('2026-12-16T20:00:00.000Z'),
  }))
  assert.equal(banner.paymentAmount, '$10')
  assert.equal(banner.paymentOn, 'December 17, 2025')
  assert.equal(banner.priceLabel, '$10')
  assert.equal(banner.goodUntil, 'December 30, 2027')
})

test('renewal emails say the plan does not renew, and early renewal keeps unused days', () => {
  const mail = buildRenewalEmail({ kind: 'before14', name: 'Dori', endsOn: 'December 30, 2026', planLimit: 100 })
  assert.match(mail.subject, /December 30, 2026/)
  assert.match(mail.text, /does not renew on its own/)
  assert.match(mail.text, /days left on this year stay/)
  const ended = buildRenewalEmail({ kind: 'after', name: 'Dori', endsOn: 'December 30, 2026', planLimit: 100 })
  assert.match(ended.text, /did not renew/)
})

test('renewal notes name the saved dates and the last plan payment', () => {
  const now = new Date('2026-12-16T20:00:00.000Z')
  const details = renewalDetails({
    reminders: [
      { paused: false },
      { paused: false },
      { paused: true },
    ],
    settings: { planUntil: '2026-12-30T20:00:00.000Z', planLimit: 100, timeZone: 'America/Los_Angeles' },
    payment: { paidAt: '2025-12-17T20:00:00.000Z', amountCents: 1000 },
    now,
  })
  assert.equal(reminderCountLine({ saved: 3, on: 2 }), 'You have 3 dates saved. 2 of them are set to remind you.')
  assert.equal(
    lastPaymentLine({ paidAt: '2025-12-17T20:00:00.000Z', amountCents: 1000 }, now, 'America/Los_Angeles'),
    'You last paid $10 for this plan on December 17, 2025. That was 11 months ago.',
  )
  const mail = buildRenewalEmail({
    kind: 'before14',
    name: 'Dori Block',
    endsOn: 'December 30, 2026',
    planLimit: 100,
    details,
  })
  assert.match(mail.text, /Hi Dori,/)
  assert.match(mail.text, /You have 3 dates saved/)
  assert.match(mail.text, /This plan covers 100 dates/)
  assert.match(mail.text, /You last paid \$10 for this plan on December 17, 2025. That was 11 months ago./)
  const note = reminderRenewalNote(
    { planUntil: '2026-12-30T20:00:00.000Z', timeZone: 'America/Los_Angeles' },
    now,
    details,
  )
  assert.match(note.text, /You have 3 dates saved/)
  assert.match(note.text, /You last paid \$10/)
  assert.match(buildRenewalText({ endsOn: 'December 30, 2026', details }), /for 3 dates/)
  assert.match(buildRenewalText({ endsOn: 'December 30, 2026', details }), /You last paid \$10/)
})

test('renewing early adds a year after the current end date', async () => {
  const db = createMemoryReminderDb()
  const first = await activateReminderPlan(db, 'user-renew', 'pi_one', 100)
  const second = await activateReminderPlan(db, 'user-renew', 'pi_two', 100)
  assert.equal(Date.parse(second), Date.UTC(
    new Date(first).getUTCFullYear() + 1,
    new Date(first).getUTCMonth(),
    new Date(first).getUTCDate(),
    new Date(first).getUTCHours(),
    new Date(first).getUTCMinutes(),
    new Date(first).getUTCSeconds(),
    new Date(first).getUTCMilliseconds(),
  ))
})

test('a reminder email near the end date carries the renewal note', async () => {
  const db = createMemoryReminderDb()
  await db.rememberUser({ id: 'user-note', email: 'pat@example.com', phone: '' })
  await db.saveSettings('user-note', {
    notifyEmail: 'pat@example.com',
    timeZone: 'America/Los_Angeles',
    planUntil: '2026-06-10T20:00:00.000Z',
    planLimit: 100,
    leadDayBefore: 1,
  })
  await db.rememberPlanPayment('user-note', { paidAt: '2025-06-10T20:00:00.000Z', amountCents: 1000 })
  await addReminder(db, 'user-note', { name: 'Mindy Gaemi', occasion: 'Birthday', month: 6, day: 1, year: 1967 })
  const due = await collectDueReminders(db, new Date('2026-05-31T15:00:00Z'), {
    cardUrl: () => 'https://www.card-genie.com/?create=1',
    unsubscribeUrl: async () => '',
  })
  assert.equal(due.length, 1)
  assert.match(due[0].text, /does not renew/)
  assert.match(due[0].text, /You have 1 date saved/)
  assert.match(due[0].text, /You last paid \$10 for this plan on June 10, 2025/)
  const mail = buildReminderEmail({
    reminder: { name: 'Mindy Gaemi', occasion: 'Birthday', month: 6, day: 1, year: 1967 },
    offset: 1,
    eventYear: 2026,
    link: 'https://www.card-genie.com/?create=1',
    renewalNote: { tone: 'quiet', text: 'Your yearly plan ends on June 10, 2026. It does not renew on its own.', href: 'https://www.card-genie.com/reminders/plan' },
  })
  assert.match(mail.html, /does not renew on its own/)
})
