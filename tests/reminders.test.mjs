import test from 'node:test'
import assert from 'node:assert/strict'
import { monthDaysDue, reminderUpgradeQuote, resolveReminderZone, sendingIds, zoneWindows } from '../worker/reminder-dates.js'
import { buildReminderEmail, coupleFromName, genderFromName, pickReminderSamples, reminderSampleHint, samplesForOccasion } from '../worker/reminder-email.js'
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
    const expected = occasion === 'Birthday' ? 117 : occasion === 'Anniversary' ? 27 : 10
    assert.equal(gallery.files.length, expected)
    assert.equal(new Set(gallery.files).size, gallery.files.length)
    for (const file of gallery.files) {
      assert.equal(existsSync(new URL(`../public/${gallery.folder}/img/${file}`, import.meta.url)), true)
    }
    const picked = pickReminderSamples(gallery)
    assert.equal(picked.length, 6)
    assert.equal(new Set(picked).size, 6)
    for (const file of picked) assert.equal(gallery.files.includes(file), true)
    if (gallery.plain) {
      assert.equal(gallery.plain.every((file) => gallery.files.includes(file)), true)
      assert.equal(picked.filter((file) => gallery.plain.includes(file)).length, 2)
      for (const row of [picked.slice(0, 3), picked.slice(3, 6)]) {
        assert.equal(row.filter((file) => gallery.plain.includes(file)).length, 1)
      }
    }
    if (gallery.sameSex) {
      assert.equal(gallery.sameSex.every((file) => gallery.files.includes(file)), true)
      assert.ok(picked.filter((file) => gallery.sameSex.includes(file)).length <= 1)
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const again = pickReminderSamples(gallery)
        assert.ok(again.filter((file) => gallery.sameSex.includes(file)).length <= 1)
      }
    }
  }
  const birthdayEmail = buildReminderEmail({
    reminder: { name: 'Mindy Gaemi', occasion: 'Birthday', month: 6, day: 1, year: 1967 },
    offset: 1,
    eventYear: 2026,
    link: 'https://www.card-genie.com/',
    stop: '',
  })
  const anniversaryEmail = buildReminderEmail({
    reminder: { name: 'Mindy Gaemi', occasion: 'Anniversary', month: 6, day: 1 },
    offset: 1,
    eventYear: 2026,
    link: 'https://www.card-genie.com/',
    stop: '',
  })
  const birthdayFiles = birthdayEmail.html.match(/birthday-cards\/img\/([^"]+\.jpg)/g) || []
  const anniversaryFiles = anniversaryEmail.html.match(/anniversary-cards\/img\/([^"]+\.jpg)/g) || []
  assert.equal(birthdayFiles.length, 6)
  assert.equal(anniversaryFiles.length, 6)
  assert.equal(new Set(birthdayFiles).size, 6)
  assert.equal(new Set(anniversaryFiles).size, 6)
  for (const src of birthdayFiles) assert.equal(samplesForOccasion('Birthday').files.includes(src.split('/').pop()), true)
  for (const src of anniversaryFiles) assert.equal(samplesForOccasion('Anniversary').files.includes(src.split('/').pop()), true)
  const birthdayPlain = samplesForOccasion('Birthday').plain
  const anniversaryPlain = samplesForOccasion('Anniversary').plain
  const birthdayPicked = birthdayFiles.map((src) => src.split('/').pop())
  const anniversaryPicked = anniversaryFiles.map((src) => src.split('/').pop())
  assert.equal(birthdayPicked.filter((file) => birthdayPlain.includes(file)).length, 2)
  assert.equal(anniversaryPicked.filter((file) => anniversaryPlain.includes(file)).length, 2)
  for (const row of [birthdayPicked.slice(0, 3), birthdayPicked.slice(3, 6)]) {
    assert.equal(row.filter((file) => birthdayPlain.includes(file)).length, 1)
  }
  for (const row of [anniversaryPicked.slice(0, 3), anniversaryPicked.slice(3, 6)]) {
    assert.equal(row.filter((file) => anniversaryPlain.includes(file)).length, 1)
  }
  assert.ok(anniversaryPicked.filter((file) => samplesForOccasion('Anniversary').sameSex.includes(file)).length <= 1)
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
  assert.match(birthdayEmail.html, /href="https:\/\/www\.card-genie\.com\/reminders\/\?start=1#email-reminders"/)
  assert.match(birthdayEmail.html, /You can turn these off in your Card Genie account\./)
  assert.match(birthdayEmail.text, /https:\/\/www\.card-genie\.com\/reminders\/\?start=1#email-reminders/)
  assert.equal(genderFromName('Mindy Gaemi'), 'female')
  assert.equal(genderFromName('Leo Park'), 'male')
  assert.equal(genderFromName('Mom'), 'female')
  assert.equal(genderFromName('Dad'), 'male')
  assert.equal(genderFromName('Jordan Lee'), '')
  assert.equal(genderFromName('Anna and Mike'), '')
  assert.equal(genderFromName('Mike Chen'), 'male')
  assert.equal(coupleFromName('Anna and Mike'), 'mixed')
  assert.equal(coupleFromName('Anna & Mike'), 'mixed')
  assert.equal(coupleFromName('Emma and Olivia'), 'women')
  assert.equal(coupleFromName('Mike and James'), 'men')
  assert.equal(reminderSampleHint({ name: 'Anna and Mike', occasion: 'Anniversary' }).couple, 'mixed')
  assert.equal(reminderSampleHint({ name: 'Mindy Gaemi', occasion: 'Birthday', year: 1967 }, 2026).age, 59)
  const birthdayPeople = samplesForOccasion('Birthday').people
  for (const [file, tag] of Object.entries(birthdayPeople)) {
    if (tag.min != null) assert.equal(tag.max - tag.min <= 5, true, file)
  }
  const maleBirthdayCharacters = Object.entries(birthdayPeople).filter(([, tag]) => tag.gender === 'male').map(([file]) => file)
  const femaleBirthdayCharacters = Object.entries(birthdayPeople).filter(([, tag]) => tag.gender === 'female').map(([file]) => file)
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const mindy = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Mindy Gaemi', occasion: 'Birthday', year: 1967 }, 2026))
    assert.equal(mindy.some((file) => maleBirthdayCharacters.includes(file)), false)
    assert.equal(mindy.filter((file) => femaleBirthdayCharacters.includes(file)).length >= 4, true)
    assert.equal(mindy.includes('mom-birthday-pencil.jpg'), false)
    assert.equal(mindy.includes('elder-woman-vintage.jpg'), false)
    assert.equal(mindy.includes('grandma-80th-watercolor.jpg'), false)
    assert.equal(mindy.includes('woman-sixty-five-watercolor.jpg'), false)
    assert.equal(mindy.includes('woman-seventy-vintage.jpg'), false)
    assert.equal(mindy.some((file) => ['woman-late-fifties-watercolor.jpg', 'woman-fifty-nine-watercolor.jpg', 'woman-fifty-eight-editorial.jpg', 'woman-late-fifties-vintage.jpg'].includes(file)), true)
    const ruth = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Grandma Ruth', occasion: 'Birthday', year: 1946 }, 2026))
    assert.equal(ruth.includes('woman-late-fifties-watercolor.jpg'), false)
    assert.equal(ruth.includes('woman-fifty-nine-watercolor.jpg'), false)
    assert.equal(ruth.includes('woman-sixties-pencil.jpg'), false)
    assert.equal(ruth.includes('mom-birthday-pencil.jpg'), false)
    assert.equal(ruth.includes('late-fifties-still-life-watercolor.jpg'), false)
    const helen = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Helen Brooks', occasion: 'Birthday', year: 1956 }, 2026))
    assert.equal(helen.includes('grandma-80th-watercolor.jpg'), false)
    assert.equal(helen.includes('elder-woman-vintage.jpg'), false)
    assert.equal(helen.includes('woman-late-fifties-watercolor.jpg'), false)
    assert.equal(helen.includes('woman-sixty-five-watercolor.jpg'), false)
    assert.equal(helen.includes('mom-birthday-pencil.jpg'), false)
    const susan = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Susan Hale', occasion: 'Birthday', year: 1981 }, 2026))
    assert.equal(susan.includes('late-fifties-still-life-watercolor.jpg'), false)
    assert.equal(susan.includes('late-fifties-garden-still-life-watercolor.jpg'), false)
    assert.equal(susan.includes('cake-candles-watercolor.jpg') || susan.includes('mid-forties-still-life-watercolor.jpg') || susan.includes('mid-forties-garden-still-life-vintage.jpg'), true)
    const leo = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Leo Park', occasion: 'Birthday', year: 2020 }, 2026))
    assert.equal(leo.some((file) => femaleBirthdayCharacters.includes(file)), false)
    assert.equal(leo.includes('nephew-6th-storybook.jpg') || leo.includes('white-boy-five-comic.jpg') || leo.includes('black-boy-toddler-storybook.jpg'), true)
  }
  const graduationFemale = pickReminderSamples(samplesForOccasion('Graduation'), 6, Math.random, { gender: 'female' })
  assert.equal(graduationFemale.filter((file) => samplesForOccasion('Graduation').people[file]?.gender === 'female').length >= 4, true)
  const retirementMale = pickReminderSamples(samplesForOccasion('Retirement'), 6, Math.random, { gender: 'male' })
  assert.equal(retirementMale.filter((file) => samplesForOccasion('Retirement').people[file]?.gender === 'male').length >= 4, true)
  const anniversaryGallery = samplesForOccasion('Anniversary')
  const weddingGallery = samplesForOccasion('Wedding')
  const babyGallery = samplesForOccasion('New baby')
  assert.equal(weddingGallery.files.length, 7)
  assert.equal(babyGallery.files.length, 7)
  for (const file of weddingGallery.files) {
    assert.equal(existsSync(new URL(`../public/${weddingGallery.folder}/img/${file}`, import.meta.url)), true)
  }
  for (const file of babyGallery.files) {
    assert.equal(existsSync(new URL(`../public/${babyGallery.folder}/img/${file}`, import.meta.url)), true)
  }
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const coupleHint = reminderSampleHint({ name: 'Anna and Mike', occasion: 'Anniversary' })
    const anniversary = pickReminderSamples(anniversaryGallery, 6, Math.random, coupleHint)
    assert.equal(anniversary.some((file) => anniversaryGallery.sameSex.includes(file)), false)
    assert.equal(anniversary.some((file) => anniversaryGallery.white.includes(file)), true)
    const wedding = pickReminderSamples(weddingGallery, 6, Math.random, reminderSampleHint({ name: 'Anna and Mike', occasion: 'Wedding' }))
    assert.equal(wedding.includes('two-grooms-editorial.jpg'), false)
    assert.equal(wedding.some((file) => weddingGallery.white.includes(file)), true)
    const baby = pickReminderSamples(babyGallery, 6, Math.random, reminderSampleHint({ name: 'Anna and Mike', occasion: 'New baby' }))
    assert.equal(baby.includes('adoption-watercolor.jpg'), false)
    assert.equal(baby.some((file) => babyGallery.white.includes(file)), true)
    const jake = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Jake Miller', occasion: 'Birthday', year: 2010 }, 2026))
    assert.equal(jake.includes('blonde-boy-sixteen-watercolor.jpg'), true)
    assert.equal(jake.some((file) => samplesForOccasion('Birthday').white.includes(file)), true)
    const chloe = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Chloe Adams', occasion: 'Birthday', year: 2010 }, 2026))
    assert.equal(chloe.includes('teen-girl-sixteen-watercolor.jpg'), true)
    const mindyWhite = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Mindy Gaemi', occasion: 'Birthday', year: 1967 }, 2026))
    assert.equal(mindyWhite.some((file) => samplesForOccasion('Birthday').white.includes(file)), true)
    const priya = pickReminderSamples(samplesForOccasion('Birthday'), 6, Math.random, reminderSampleHint({ name: 'Priya Shah', occasion: 'Birthday', year: 2000 }, 2026))
    assert.equal(priya.some((file) => samplesForOccasion('Birthday').white.includes(file)), true)
  }
  for (const occasion of ['Congratulations', 'Sympathy', 'Graduation', 'Retirement', 'Thank you', 'Get well', 'Christmas', 'Valentine’s Day', 'Mother’s Day', 'Father’s Day']) {
    const gallery = samplesForOccasion(occasion)
    if (!gallery.white?.length) continue
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const picked = pickReminderSamples(gallery, 6, Math.random, reminderSampleHint({ name: occasion === 'Mother’s Day' ? 'Mom' : occasion === 'Father’s Day' ? 'Dad' : 'Mindy Gaemi', occasion }))
      assert.equal(picked.some((file) => gallery.white.includes(file)), true, occasion)
    }
  }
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

test('buying a yearly plan turns on dates the free plan held back, and leaves a shopper pause off', async () => {
  const db = createMemoryReminderDb()
  const items = Array.from({ length: 28 }, (_, index) => ({
    name: `Person ${index}`,
    occasion: 'Birthday',
    month: 1,
    day: (index % 28) + 1,
  }))
  const imported = await importReminders(db, 'user-wait', items)
  assert.equal(imported.reminders.filter((row) => !row.paused).length, 25)
  const held = imported.reminders.find((row) => row.paused)
  const keptOn = imported.reminders.find((row) => !row.paused)
  await updateReminder(db, 'user-wait', { ...keptOn, paused: true })
  await activateReminderPlan(db, 'user-wait', 'pi_wait', 100)
  const after = await performReminderAction(db, 'user-wait', 'list', {})
  assert.equal(after.body.reminders.filter((row) => !row.paused).length, 27)
  assert.equal(after.body.reminders.find((row) => row.id === held.id).paused, false)
  assert.equal(after.body.reminders.find((row) => row.id === keptOn.id).paused, true)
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
