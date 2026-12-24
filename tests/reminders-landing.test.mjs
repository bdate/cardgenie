import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../public/reminders/index.html', import.meta.url), 'utf8')
const routes = readFileSync(new URL('../functions/[[path]].js', import.meta.url), 'utf8')
const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

test('the reminders landing page is a public page search engines can read', () => {
  assert.match(page, /<title>Free Birthday Reminders and Cards \| Card Genie<\/title>/)
  assert.match(page, /rel="canonical" href="https:\/\/www.card-genie.com\/reminders\/"/)
  assert.match(page, /Free for 25 email reminders/)
  assert.match(page, /\$10 a year/)
  assert.match(page, /\$24 a year/)
  assert.match(page, /Make the card/)
  assert.match(page, /href="\/reminders\/\?start=1"/)
  assert.doesNotMatch(page, /noindex/)
})

test('reminders and reminders\/ both serve the landing page, and the plan page stays the app', () => {
  assert.match(routes, /REMINDERS_LANDING = \/\^\\\/reminders\\\/\?\$\/i/)
  assert.match(routes, /\/reminders\/index\.html/)
  assert.match(routes, /REMINDERS_PLAN = \/\^\\\/reminders\\\/plan\\\/\?\$\/i/)
  assert.match(routes, /REMINDER_SAMPLES = \/\^\\\/reminders\\\/samples\\\/\?\$\/i/)
  assert.match(routes, /\/reminders\/samples\/index\.html/)
  assert.match(sitemap, /https:\/\/www\.card-genie\.com\/reminders\//)
  assert.match(home, /href="\/reminders\/"/)
})
