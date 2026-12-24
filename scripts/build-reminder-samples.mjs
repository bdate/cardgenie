#!/usr/bin/env node
/**
 * Write the reminder review pages from the current reminder card galleries.
 * Run this whenever reminder images or matching change.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildReminderEmail, reminderSampleHint, samplesForOccasion } from '../worker/reminder-email.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const origin = 'https://www.card-genie.com'
const outDir = path.join(root, 'public', 'reminders', 'samples')

const emails = [
  ['Girl turning 2, age and name known', { name: 'Mia Chen', occasion: 'Birthday', month: 3, day: 4, year: 2024 }],
  ['Boy turning 6, age and name known', { name: 'Leo Park', occasion: 'Birthday', month: 5, day: 9, year: 2020 }],
  ['Girl turning 9, age and name known', { name: 'Zoe Adams', occasion: 'Birthday', month: 8, day: 2, year: 2017 }],
  ['Teen boy turning 16, age and name known', { name: 'Jake Miller', occasion: 'Birthday', month: 4, day: 11, year: 2010 }],
  ['Teen girl turning 16, age and name known', { name: 'Chloe Adams', occasion: 'Birthday', month: 4, day: 11, year: 2010 }],
  ['Girl turning 11, age and name known', { name: 'Emma Walsh', occasion: 'Birthday', month: 8, day: 2, year: 2015 }],
  ['Woman turning 26, age and name known', { name: 'Priya Shah', occasion: 'Birthday', month: 7, day: 18, year: 2000 }],
  ['Man turning 34, age and name known', { name: 'Daniel Brooks', occasion: 'Birthday', month: 2, day: 14, year: 1992 }],
  ['Woman turning 45, age and name known', { name: 'Susan Hale', occasion: 'Birthday', month: 11, day: 8, year: 1981 }],
  ['Man turning 50, relationship word Dad', { name: 'Dad', occasion: 'Birthday', month: 10, day: 3, year: 1976 }],
  ['Woman turning 59, Mindy with birth year', { name: 'Mindy Gaemi', occasion: 'Birthday', month: 6, day: 1, year: 1967 }],
  ['Man turning 62, age and name known', { name: 'Frank Diaz', occasion: 'Birthday', month: 9, day: 14, year: 1964 }],
  ['Woman turning 70, age and name known', { name: 'Helen Brooks', occasion: 'Birthday', month: 4, day: 6, year: 1956 }],
  ['Woman turning 80, Grandma Ruth', { name: 'Grandma Ruth', occasion: 'Birthday', month: 1, day: 20, year: 1946 }],
  ['Man turning 80, Grandpa Joe', { name: 'Grandpa Joe', occasion: 'Birthday', month: 2, day: 2, year: 1946 }],
  ['Birthday, name only, age unknown', { name: 'Jordan Lee', occasion: 'Birthday', month: 4, day: 2 }],
  ['Christmas, Mom', { name: 'Mom', occasion: 'Christmas', month: 12, day: 25 }],
  ['Graduation, Emma', { name: 'Emma Walsh', occasion: 'Graduation', month: 6, day: 12 }],
  ['Graduation, Andre', { name: 'Andre Cole', occasion: 'Graduation', month: 6, day: 12 }],
  ['Retirement, Susan', { name: 'Susan Hale', occasion: 'Retirement', month: 12, day: 31 }],
  ['Retirement, Frank', { name: 'Frank Diaz', occasion: 'Retirement', month: 12, day: 31 }],
  ['Thank you, Nurse Elena', { name: 'Nurse Elena', occasion: 'Thank you', month: 5, day: 8 }],
  ['Thank you, Coach Malik', { name: 'Coach Malik', occasion: 'Thank you', month: 5, day: 8 }],
  ['Work anniversary, Aisha', { name: 'Aisha Khan', occasion: 'Work anniversary', month: 9, day: 1 }],
  ['Work anniversary, Marcus', { name: 'Marcus Reed', occasion: 'Work anniversary', month: 9, day: 1 }],
  ['Sympathy, Diane', { name: 'Diane Moore', occasion: 'Sympathy', month: 3, day: 23 }],
  ['Sympathy, James', { name: 'James Ortiz', occasion: 'Sympathy', month: 3, day: 23 }],
  ['Anniversary couple, Anna and Mike', { name: 'Anna and Mike', occasion: 'Anniversary', month: 9, day: 4 }],
  ['Wedding couple, Anna and Mike', { name: 'Anna and Mike', occasion: 'Wedding', month: 9, day: 4 }],
  ['New baby, Anna and Mike', { name: 'Anna and Mike', occasion: 'New baby', month: 9, day: 4 }],
]

const cardGrid = (occasion) => {
  const gallery = samplesForOccasion(occasion)
  const cards = gallery.files.map((file) => {
    const kind = gallery.plain?.includes(file) ? 'No character' : 'Character'
    const tag = gallery.people?.[file]
    const who = tag ? [tag.gender, tag.pair, tag.min ? `${tag.min}–${tag.max}` : ''].filter(Boolean).join(', ') : ''
    return `<figure style="margin:0;background:#fff;border-radius:14px;padding:10px;box-shadow:0 1px 4px rgba(36,49,43,.08);">
      <img src="${origin}/${gallery.folder}/img/${file}" alt="${file}" width="220" style="width:100%;height:auto;border-radius:10px;display:block;">
      <figcaption style="margin-top:8px;font:13px/1.4 Arial,sans-serif;color:#3d4a43;">${file}<br><span style="color:#68756b;">${kind}${who ? ` · ${who}` : ''}</span></figcaption>
    </figure>`
  }).join('')
  return `<section style="margin:0 0 40px;">
    <h2 style="font-family:Georgia,serif;color:#24312b;">${occasion} cards (${gallery.files.length})</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px;">${cards}</div>
  </section>`
}

const emailCards = emails.map(([label, reminder]) => {
  const hint = reminderSampleHint(reminder, 2026)
  const mail = buildReminderEmail({
    reminder,
    offset: 1,
    eventYear: 2026,
    link: `${origin}/`,
    stop: '',
    assetBase: origin,
  })
  const gallery = samplesForOccasion(reminder.occasion)
  const files = mail.samples.map((sample) => {
    const file = sample.src.split('/').pop()
    return gallery.plain?.includes(file) ? `${file} (no character)` : file
  }).join(', ')
  const known = [hint.age ? `age ${hint.age}` : 'age unknown', hint.couple ? `${hint.couple} couple` : (hint.gender || 'gender unknown')].join(', ')
  return `<section style="margin:0 0 40px;"><h2 style="font-family:Arial,sans-serif;font-size:16px;color:#24312b;">${label}</h2><p style="font-family:Arial,sans-serif;font-size:13px;color:#68756b;">Using ${known}. ${files}</p>${mail.html}</section>`
}).join('\n')

const emailsPage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Reminder email samples</title>
</head>
<body style="margin:0;padding:24px;background:#e8e2d8;">
  <h1 style="font-family:Georgia,serif;color:#24312b;">Reminder emails matched to age and gender</h1>
  <p style="font-family:Arial,sans-serif;color:#3d4a43;"><a href="/reminders/samples/cards">See every reminder card</a>. This page is rebuilt when reminder images or matching change.</p>
  ${emailCards}
</body>
</html>
`

const cardsPage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>All reminder card images</title>
</head>
<body style="margin:0;padding:24px;background:#e8e2d8;">
  <h1 style="font-family:Georgia,serif;color:#24312b;">Reminder card images</h1>
  <p style="font-family:Arial,sans-serif;color:#3d4a43;">Every reminder sample. <a href="/reminders/samples">See the matched email samples</a>.</p>
  ${['Birthday', 'Anniversary', 'Work anniversary', 'Sympathy', 'Graduation', 'Retirement', 'Thank you', 'Get well', 'Christmas', 'Wedding', 'Valentine’s Day', 'Mother’s Day', 'Father’s Day', 'New baby', 'Invitations'].map(cardGrid).join('')}
</body>
</html>
`

mkdirSync(path.join(outDir, 'cards'), { recursive: true })
writeFileSync(path.join(outDir, 'index.html'), emailsPage)
writeFileSync(path.join(outDir, 'cards', 'index.html'), cardsPage)
console.log(`Wrote reminder samples for ${emails.length} emails.`)
