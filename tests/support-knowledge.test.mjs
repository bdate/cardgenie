import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  checkDraftFacts,
  claimedCreditGrant,
  htmlToText,
  loadSupportKnowledge,
  supportBrief,
} from '../worker/support-knowledge.js'
import { REMINDER_PLAN_CENTS, REMINDER_PLUS_CENTS } from '../worker/reminder-dates.js'

test('turns a help page into plain support text', () => {
  const text = htmlToText('<h2>The yearly plans</h2><p>$10 per year covers 100 dates.</p><script>ignore()</script>')
  assert.match(text, /The yearly plans/)
  assert.match(text, /\$10 per year covers 100 dates/)
  assert.equal(text.includes('ignore'), false)
})

test('keeps the live plan prices in the product rules and the FAQ', () => {
  const brief = supportBrief()
  const faq = readFileSync(new URL('../public/faq/index.html', import.meta.url), 'utf8')
  assert.match(brief, /\$10 yearly plan covers 100 dates/)
  assert.match(brief, /\$24 yearly plan covers 500 dates/)
  assert.equal(REMINDER_PLAN_CENTS, 1000)
  assert.equal(REMINDER_PLUS_CENTS, 2400)
  assert.match(faq, /\$10 per year/)
  assert.match(faq, /\$24 per year/)
})

test('reads the live FAQ into the support knowledge', async () => {
  const knowledge = await loadSupportKnowledge(
    { PUBLIC_APP_URL: 'https://www.card-genie.com' },
    async (url) => ({
      ok: String(url).endsWith('/faq/'),
      text: async () => '<p>$10 per year reminds you about 100 dates. $24 per year reminds you about 500 dates.</p>',
    }),
  )
  assert.match(knowledge.text, /\$10 per year reminds you about 100 dates/)
  assert.match(knowledge.text, /\$24 yearly plan covers 500 dates/)
})

test('flags a draft that invents yearly prices', () => {
  const knowledge = { text: supportBrief() }
  const bad = checkDraftFacts(
    'Hi Aharon,\n\nOur plan allows for 100 reminders at $29.99 per year or 500 reminders at $99.99 per year.',
    knowledge,
    { accounts: [] },
  )
  assert.equal(bad.ok, false)
  assert.match(bad.problems.join(' '), /\$29\.99/)
  assert.match(bad.problems.join(' '), /\$99\.99/)

  const good = checkDraftFacts(
    'Hi Aharon,\n\nFree reminders cover up to 25 dates. The $10 yearly plan covers 100 dates. The $24 yearly plan covers 500 dates.',
    knowledge,
    { accounts: [] },
  )
  assert.equal(good.ok, true)
})

test('flags a draft that says credits were added before the grant happened', () => {
  const knowledge = { text: supportBrief() }
  const text = "Hi Joanna,\n\nI've added 5 credits to your account."
  assert.equal(claimedCreditGrant(text), 5)
  const bad = checkDraftFacts(text, knowledge, { accounts: [{ credits: 5 }], supportCreditsGranted: 0 })
  assert.equal(bad.ok, false)
  assert.match(bad.problems.join(' '), /5 credits were added/)
  const good = checkDraftFacts(text, knowledge, { accounts: [{ credits: 10 }], supportCreditsGranted: 5 })
  assert.equal(good.ok, true)
})
