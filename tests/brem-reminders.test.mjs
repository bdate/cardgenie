import test from 'node:test'
import assert from 'node:assert/strict'
import { previewBremReminders } from '../worker/brem-reminders.js'

const sample = [
  'firstname\tlastname\tevent\tevent_date\tnickname\temail',
  'Dorie\tWishmeyer\tBirthday\tJanuary 02, 1964\tDorie W.\t',
  'Ed:Ellie\tGrenville:Grenville\tAnniversary\tJanuary 15, 1994\tEd & Ellie\t',
  'Mike\tFake\tBirthday\tApril 19, 1954\tMike F.\tmike@example.com',
  'Boda\tChen\tBirthday\tJanuary 23, 1966\tBoda C.\tboda.test@bigdates.com',
  'Custom Event\tProfile\tDentist appt\tDecember 07, 2004\tCustom P.\t',
  'Mindy\tGaemi\tGraduation\tSeptember 30, 2002\tWifey\t',
].join('\n')

test('a Birthday Reminders export counts yearly dates and sets the rest aside', () => {
  const preview = previewBremReminders(sample)
  assert.equal(preview.dates, 2)
  assert.equal(preview.setAside, 4)
  assert.deepEqual(preview.skipped, { notes: 2, tests: 2, names: 0, dates: 0 })
  assert.deepEqual(preview.names, ['Dorie Wishmeyer', 'Ed Grenville & Ellie Grenville'])
})

test('an import uses first and last name, not the nickname', () => {
  const preview = previewBremReminders([
    'firstname\tlastname\tevent\tevent_date\tnickname\temail',
    'Mindy\tGaemi\tBirthday\tMarch 23, 1967\tWifey\tmindy@example.com',
    'Alex:Jordan\tSmith:Lee\tAnniversary\tJune 01, 2010\tAl & Jo\t',
  ].join('\n'))
  assert.deepEqual(preview.names, ['Mindy Gaemi', 'Alex Smith & Jordan Lee'])
})

test('a file that is not a reminder export is refused', () => {
  assert.equal(previewBremReminders('hello\nthere'), null)
})

test('a Birthday Reminders year of 0 still keeps the month and day', () => {
  const preview = previewBremReminders([
    'firstname\tlastname\tevent\tevent_date\tnickname\temail',
    'Beth\tMiller\tBirthday\tJanuary 03, 0\tBeth M.\t',
    'Harriet:Howard\tPlissner:Plissner\tAnniversary\tJune 11, 2011\tHarriet & Howard\t',
    'Custom Event\tProfile\tPassport renewal\tJanuary 10, 0\tCustom P.\t',
  ].join('\n'))
  assert.equal(preview.dates, 2)
  assert.equal(preview.setAside, 1)
  assert.deepEqual(preview.skipped, { notes: 1, tests: 0, names: 0, dates: 0 })
  assert.deepEqual(preview.items.map((item) => [item.name, item.occasion, item.month, item.day, item.year]), [
    ['Beth Miller', 'Birthday', 1, 3, null],
    ['Harriet Plissner & Howard Plissner', 'Anniversary', 6, 11, 2011],
  ])
})

test('a missing name or an unreadable date is counted separately', () => {
  const preview = previewBremReminders([
    'firstname\tlastname\tevent\tevent_date\tnickname\temail',
    'Beth\tMiller\tBirthday\tJanuary 03, 0\tBeth M.\t',
    '\t\tBirthday\tJanuary 04, 0\t\t',
    'Arthur\tKalita\tBirthday\tnot a date\tArthur K.\t',
  ].join('\n'))
  assert.equal(preview.dates, 1)
  assert.equal(preview.setAside, 2)
  assert.deepEqual(preview.skipped, { notes: 0, tests: 0, names: 1, dates: 1 })
})
