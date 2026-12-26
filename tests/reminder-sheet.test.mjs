import test from 'node:test'
import assert from 'node:assert/strict'
import { previewBremReminders } from '../worker/brem-reminders.js'
import { previewReminderSheet } from '../worker/reminder-sheet.js'

const sheet = [
  'Name,Occasion,Date,Email,Phone',
  'Mindy,Birthday,3/14/1967,mindy@example.com,9255550101',
  'Ed & Ellie,Anniversary,June 1,,',
  'Jamie,,March 2,,,',
  'No Date,Birthday,,,,',
  '"Chen, Boda",Graduation,"March 14, 1980",,',
].join('\n')

test('a spreadsheet keeps a name and a date, and sets the rest aside', () => {
  const preview = previewReminderSheet(sheet)
  assert.equal(preview.dates, 4)
  assert.equal(preview.setAside, 1)
  assert.deepEqual(preview.skipped, { notes: 0, tests: 0, names: 0, dates: 1 })
  assert.deepEqual(preview.items.map((item) => [item.name, item.occasion, item.month, item.day, item.year, item.email, item.phone]), [
    ['Mindy', 'Birthday', 3, 14, 1967, 'mindy@example.com', '9255550101'],
    ['Ed & Ellie', 'Anniversary', 6, 1, null, '', ''],
    ['Jamie', 'Birthday', 3, 2, null, '', ''],
    ['Chen, Boda', 'Graduation', 3, 14, 1980, '', ''],
  ])
})

test('separate name and date columns are one reminder', () => {
  const preview = previewReminderSheet([
    'First Name,Last Name,Month,Day,Year',
    'Ed:Ellie,Grenville,6,1,1994',
    'Mindy,Gaemi,March,14,',
  ].join('\n'))
  assert.deepEqual(preview.items.map((item) => [item.name, item.month, item.day, item.year]), [
    ['Ed Grenville & Ellie Grenville', 6, 1, 1994],
    ['Mindy Gaemi', 3, 14, null],
  ])
})

test('a spreadsheet row with no name is counted separately from a missing date', () => {
  const preview = previewReminderSheet([
    'Name,Occasion,Date',
    'Mindy,Birthday,3/14/1967',
    ',Birthday,3/15/1967',
    'Jamie,Birthday,',
  ].join('\n'))
  assert.equal(preview.dates, 1)
  assert.equal(preview.setAside, 2)
  assert.deepEqual(preview.skipped, { notes: 0, tests: 0, names: 1, dates: 1 })
})

test('a Birthday Reminders file is read before a spreadsheet', () => {
  const bds = [
    'firstname\tlastname\tevent\tevent_date\temail',
    'Mindy\tGaemi\tBirthday\tMarch 14, 1967\tmindy@example.com',
  ].join('\n')
  assert.ok(previewBremReminders(bds))
  assert.equal(previewBremReminders(sheet), null)
  assert.equal(previewReminderSheet('hello'), null)
})
