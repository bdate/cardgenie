import test from 'node:test'
import assert from 'node:assert/strict'
import { monthDaysDue, reminderUpgradeQuote, resolveReminderZone, sendingIds, zoneWindows } from '../worker/reminder-dates.js'
import { buildReminderEmail, samplesForOccasion } from '../worker/reminder-email.js'
import { activateReminderPlan, addReminder, collectDueReminders, createMemoryReminderDb, dropReminderUpgrade, importReminders, performReminderAction, saveReminderSettings, updateReminder, upgradeReminderPlan } from '../worker/reminders.js'
import { existsSync } from 'node:fs'

test('February 29 is reminded on February 28 in a common year', () => {
  const due = monthDaysDue({ year: 2026, month: 2, day: 27 }, 1)
  assert.deepEqual(due.map((item) => [item.month, item.day]), [[2, 28], [2, 29]])
  const leap = monthDaysDue({ year: 2028, month: 2, day: 28 }, 0)
  assert.deepEqual(leap.map((item) => [item.month, item.day]), [[2, 28]])
})

test('a paused date lets the next one send on the free plan', () => {
  const reminders = Array.from({ length: 26 }, (_, index) => ({
    id: `id-${index}`,
    paused: index === 0,
    createdAt: `2026-01-${String(index + 1).padStart(2, '0')}`,
  }))
  const sending = sendingIds(reminders, 25)
  assert.equal(sending.has('id-0'), false)
  assert.equal(sending.has('id-25'), true)
  assert.equal(sending.size, 25)
})

test('the free list reminds 25 dates, and a repeat import does not duplicate them', async () => {
  const db = createMemoryReminderDb()
  const items = Array.from({ length: 26 }, (_, index) => ({
    name: `Person ${index}`,
    occasion: 'Birthday',
    month: 1,
    day: (index % 28) + 1,
    year: 1980,
  }))
  const first = await importReminders(db, 'user-1', items)
  assert.equal(first.added, 26)
  assert.equal(first.leftOut, 0)
  assert.equal(first.reminders.length, 26)
  assert.equal(first.reminders.filter((row) => !row.paused).length, 25)
  const again = await importReminders(db, 'user-1', items.slice(0, 25))
  assert.equal(again.added, 0)
  assert.equal(again.already, 25)
  assert.equal(again.reminders.filter((row) => !row.paused).length, 25)
  const duplicate = await addReminder(db, 'user-1', items[0])
  assert.match(duplicate.error, /already on your list/)
  const extra = await addReminder(db, 'user-1', { name: 'Extra', occasion: 'Birthday', month: 3, day: 3 })
  assert.equal(extra.reminders.find((row) => row.name === 'Extra').paused, true)
  const waiting = first.reminders.find((row) => row.paused)
  const turnedOn = await updateReminder(db, 'user-1', { ...waiting, paused: false })
  assert.match(turnedOn.error, /25 dates/)
})

test('an import writes every date in one save', async () => {
  const db = createMemoryReminderDb()
  const calls = []
  const original = db.applyReminderWrites
  db.applyReminderWrites = async (change) => {
    calls.push(change.inserts.length)
    if (change.inserts.length !== 40) throw new Error('partial save')
    await original(change)
  }
  const items = Array.from({ length: 40 }, (_, index) => ({
    name: `Person ${index}`,
    occasion: 'Birthday',
    month: (index % 12) + 1,
    day: (index % 28) + 1,
  }))
  const saved = await importReminders(db, 'user-1', items)
  assert.deepEqual(calls, [40])
  assert.equal(saved.reminders.length, 40)
  db.applyReminderWrites = async () => { throw new Error('stopped') }
  await assert.rejects(() => importReminders(db, 'user-2', items), /stopped/)
  assert.equal((await db.listReminders('user-2')).length, 0)
})

test('a future occasion waits, and one timing has to stay on', async () => {
  const db = createMemoryReminderDb()
  await db.rememberUser({ id: 'user-2', email: 'alex@example.com', phone: '+15555550100' })
  await addReminder(db, 'user-2', { name: 'Alex', occasion: 'Anniversary', month: 6, day: 1, year: 2030 })
  const due = await collectDueReminders(db, new Date('2026-05-31T15:00:00Z'), {
    cardUrl: (row) => `https://www.card-genie.com/?r=${row.id}`,
    unsubscribeUrl: async () => '',
  })
  assert.equal(due.length, 0)
  const off = await saveReminderSettings(db, 'user-2', { leadDayOf: false, leadDayBefore: false, leadWeekBefore: false })
  assert.match(off.error, /at least one/)
})

test('a birthday reminder email shows six birthday cards and a clear invitation', async () => {
  const db = createMemoryReminderDb()
  await db.rememberUser({ id: 'user-3', email: 'nasser@example.com', phone: '' })
  await addReminder(db, 'user-3', { name: 'Mindy Gaemi', occasion: 'Birthday', month: 6, day: 1, year: 1967 })
  const due = await collectDueReminders(db, new Date('2026-05-31T15:00:00Z'), {
    cardUrl: (row) => `https://www.card-genie.com/?create=1&r=${row.id}&to=${encodeURIComponent(row.name)}&occasion=${encodeURIComponent(row.occasion)}`,
    unsubscribeUrl: async () => 'https://api.card-genie.com/api/reminders/unsubscribe',
  })
  assert.equal(due.length, 1)
  assert.equal(due[0].subject, 'Mindy Gaemi turns 59 tomorrow')
  assert.equal(due[0].channel, 'email')
  assert.equal((due[0].html.match(/birthday-cards\/img\/[^"]+\.jpg/g) || []).length, 6)
  assert.match(due[0].html, /Make Mindy a personalized birthday card/)
  assert.match(due[0].html, /June 1\. Make Mindy a custom birthday card\. It only takes a minute\./)
  assert.doesNotMatch(due[0].html, /Your plan includes credits to send it/)
  assert.doesNotMatch(due[0].html, /already filled in/)
  assert.match(due[0].html, /A few birthday card samples/)
  assert.match(due[0].html, /GreetingCardUniverse\.com/)
  assert.doesNotMatch(due[0].subject, /is tomorrow/)
  for (const occasion of ['Birthday', 'Anniversary', 'Work anniversary', 'Sympathy', 'Graduation', 'Retirement', 'Thank you']) {
    const gallery = samplesForOccasion(occasion)
    assert.equal(gallery.files.length, 6)
    for (const file of gallery.files) {
      assert.equal(existsSync(new URL(`../public/${gallery.folder}/img/${file}`, import.meta.url)), true)
    }
  }
  const sympathy = buildReminderEmail({
    reminder: { name: 'Mindy Gaemi', occasion: 'Sympathy', month: 3, day: 23 },
    offset: 1,
    eventYear: 2027,
    link: 'https://www.card-genie.com/',
    stop: '',
  })
  assert.match(sympathy.subject, /sympathy is tomorrow/)
  assert.match(sympathy.html, /March 23\. Make Mindy a custom sympathy card\. It only takes a minute\./)
  assert.match(sympathy.html, /sympathy-cards\/img\//)
  assert.doesNotMatch(sympathy.html, /birthday-cards/)
})

test('a typed date is marked added, and a file date is marked imported', async () => {
  const db = createMemoryReminderDb()
  await addReminder(db, 'user-7', { name: 'Ada', occasion: 'Birthday', month: 3, day: 2 })
  await importReminders(db, 'user-7', [{ name: 'Bea', occasion: 'Work anniversary', month: 4, day: 5 }])
  const saved = await db.listReminders('user-7')
  assert.equal(saved.find((row) => row.name === 'Ada').source, 'add')
  assert.equal(saved.find((row) => row.name === 'Bea').source, 'import')
})

test('a text number is kept only while the yearly plan is on', async () => {
  const paid = createMemoryReminderDb()
  await paid.saveSettings('user-1', { planUntil: '2099-01-01T00:00:00.000Z' })
  const saved = await saveReminderSettings(paid, 'user-1', { notifyPhone: '(925) 555-0199' })
  assert.equal(saved.settings.notifyPhone, '9255550199')
  const free = createMemoryReminderDb()
  const ignored = await saveReminderSettings(free, 'user-2', { notifyPhone: '9255550199' })
  assert.equal(ignored.settings.notifyPhone, '')
})

test('a 500-date plan keeps more than 100 dates turned on', async () => {
  const db = createMemoryReminderDb()
  await activateReminderPlan(db, 'user-5', 'pi_500', 500)
  const items = Array.from({ length: 101 }, (_, index) => ({
    name: `Person ${index}`,
    occasion: 'Birthday',
    month: (index % 12) + 1,
    day: (index % 28) + 1,
  }))
  const saved = await importReminders(db, 'user-5', items)
  assert.equal(saved.limit, 500)
  assert.equal(saved.reminders.filter((row) => !row.paused).length, 101)
})

test('a cellphone reminder uses one chosen day, while email can use another', async () => {
  const db = createMemoryReminderDb()
  await db.rememberUser({ id: 'user-6', email: 'alex@example.com', phone: '6045550100' })
  await activateReminderPlan(db, 'user-6', 'pi_100', 100)
  await addReminder(db, 'user-6', { name: 'Alex', occasion: 'Birthday', month: 6, day: 1, year: 1990 })
  const saved = await saveReminderSettings(db, 'user-6', {
    textEnabled: true,
    textConsent: true,
    textLead: 7,
    leadDayBefore: true,
    leadWeekBefore: false,
    leadDayOf: false,
    notifyPhone: '6045550100',
  })
  assert.equal(saved.settings.textLead, 7)
  const rejected = await saveReminderSettings(db, 'user-6', { textLead: 3 })
  assert.match(rejected.error, /one day/)
  const options = {
    cardUrl: () => 'https://www.card-genie.com/?create=1',
    unsubscribeUrl: async () => '',
  }
  const dayBefore = await collectDueReminders(db, new Date('2026-05-31T15:00:00Z'), options)
  assert.deepEqual(dayBefore.map((item) => item.channel), ['email'])
  const weekBefore = await collectDueReminders(db, new Date('2026-05-25T16:00:00Z'), options)
  assert.deepEqual(weekBefore.map((item) => item.channel), ['text'])
  assert.match(weekBefore[0].text, /Your plan includes credits to send a card/)
})

test('a paid reminder email says the plan includes credits to send the card', async () => {
  const db = createMemoryReminderDb()
  await db.rememberUser({ id: 'user-8', email: 'pat@example.com', phone: '' })
  await activateReminderPlan(db, 'user-8', 'pi_paid', 100)
  await addReminder(db, 'user-8', { name: 'Mindy Gaemi', occasion: 'Birthday', month: 6, day: 1, year: 1967, email: 'mindy@example.com' })
  const due = await collectDueReminders(db, new Date('2026-05-31T15:00:00Z'), {
    cardUrl: (row) => `https://www.card-genie.com/?r=${row.id}&email=${encodeURIComponent(row.email || '')}`,
    unsubscribeUrl: async () => '',
  })
  assert.equal(due.length, 1)
  assert.match(due[0].html, /Your plan includes credits to send it/)
  assert.match(due[0].text, /Your plan includes credits to send it/)
  const opened = await performReminderAction(db, 'user-8', 'open', { id: (await db.listReminders('user-8'))[0].id })
  assert.equal(opened.body.email, 'mindy@example.com')
  assert.equal(opened.body.phone, '')
})

test('a $10 upgrade credits whole months and rounds a partial month in the shopper’s favor', () => {
  const now = Date.parse('2026-12-21T20:00:00Z')
  const until = '2027-12-21T20:00:00.000Z'
  const fresh = reminderUpgradeQuote({
    planUntil: until,
    planLimit: 100,
    paidAt: '2026-12-10T20:00:00.000Z',
    now,
  })
  assert.equal(fresh.monthsUsed, 0)
  assert.equal(fresh.remainingMonths, 12)
  assert.equal(fresh.cents, 1400)

  const halfway = reminderUpgradeQuote({
    planUntil: '2027-10-06T20:00:00.000Z',
    planLimit: 100,
    paidAt: '2026-10-06T20:00:00.000Z',
    now,
  })
  assert.equal(halfway.monthsUsed, 2)
  assert.equal(halfway.remainingMonths, 10)
  assert.equal(halfway.creditCents, Math.ceil(1000 * 10 / 12))
  assert.equal(halfway.cents, 2400 - halfway.creditCents)

  assert.equal(reminderUpgradeQuote({ planUntil: until, planLimit: 500, paidAt: '2026-12-10T20:00:00.000Z', now }), null)
})

test('an upgrade raises the date limit and keeps the same end date', async () => {
  const db = createMemoryReminderDb()
  const until = await activateReminderPlan(db, 'user-9', 'pi_ten', 100)
  const kept = await upgradeReminderPlan(db, 'user-9')
  const state = await performReminderAction(db, 'user-9', 'list', {})
  assert.equal(kept, until)
  assert.equal(state.body.limit, 500)
  assert.equal(state.body.planUntil, until)
  await dropReminderUpgrade(db, 'user-9')
  const dropped = await performReminderAction(db, 'user-9', 'list', {})
  assert.equal(dropped.body.limit, 100)
  assert.equal(dropped.body.planUntil, until)
})

test('reminder time zones include the UK, Canada, Australia, and Europe', async () => {
  assert.equal(resolveReminderZone('Europe/London'), 'Europe/London')
  assert.equal(resolveReminderZone('Europe/Berlin'), 'Europe/Paris')
  assert.equal(resolveReminderZone('Australia/Melbourne'), 'Australia/Sydney')
  assert.equal(resolveReminderZone('America/St_Johns'), 'America/St_Johns')
  const londonMorning = zoneWindows(new Date('2026-12-22T08:10:00.000Z'))
  assert.ok(londonMorning.some((window) => window.timeZone === 'Europe/London' && window.channel === 'email'))
  assert.ok(!londonMorning.some((window) => window.timeZone === 'America/Los_Angeles' && window.channel === 'email'))
  const db = createMemoryReminderDb()
  const saved = await saveReminderSettings(db, 'user-uk', { timeZone: 'Europe/London' })
  assert.equal(saved.settings.timeZone, 'Europe/London')
  const listed = await performReminderAction(db, 'user-uk', 'list', {})
  assert.equal(listed.body.settings.timeZone, 'Europe/London')
  assert.equal(listed.body.settingsSaved, true)
})
