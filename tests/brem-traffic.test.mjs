import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import ts from 'typescript'
import { recordPartnerEvent } from '../worker/partner-traffic.js'
import { formatBremLine, formatReminderSendsLine, formatReminderTrafficLine, formatRemindersLine, formatRevenueLine } from '../worker/daily-report.js'

const output = ts.transpileModule(readFileSync(new URL('../src/trafficAttribution.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
}).outputText
const client = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)

const storage = () => {
  const values = new Map()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), clear: () => values.clear() }
}
globalThis.localStorage = storage()
globalThis.window = globalThis
function locationAt(url) {
  globalThis.location = new URL(url, 'https://www.card-genie.com')
  globalThis.document = { referrer: '' }
}

test('a Birthday Reminders page, link, or referrer is BREM', () => {
  assert.equal(client.isBremVisit({ path: '/welcome/brem', search: '', referrer: '' }), true)
  assert.equal(client.isBremVisit({ path: '/welcome/reminders/', search: '', referrer: '' }), true)
  assert.equal(client.isBremVisit({ path: '/', search: '?utm_source=brem-rem&create=1', referrer: '' }), true)
  assert.equal(client.isBremVisit({ path: '/', search: '', referrer: 'https://www.birthday-reminders.com/account' }), true)
  assert.equal(client.isBremVisit({ path: '/welcome/gcu', search: '', referrer: '' }), false)
  assert.equal(client.isBremVisit({ path: '/', search: '?utm_source=google', referrer: '' }), false)
})

test('a later Birthday Reminders visit replaces an older direct visit', () => {
  localStorage.clear()
  locationAt('/?utm_source=newsletter')
  const first = client.captureTrafficAttribution()
  assert.equal(first.channel, 'other')
  locationAt('/welcome/brem')
  document.referrer = ''
  const next = client.captureTrafficAttribution()
  assert.equal(next.channel, 'brem')
  assert.equal(next.source, 'brem-rem')
})

test('a Birthday Reminders visit is counted once per person per day', async () => {
  const db = new DatabaseSync(':memory:')
  const env = {
    ACCOUNT_DB: {
      prepare(sql) {
        const statement = db.prepare(sql)
        return {
          bind(...args) {
            return { run: () => statement.run(...args), all: () => statement.all(...args), get: () => statement.get(...args) }
          },
          run: (...args) => statement.run(...args),
          all: (...args) => statement.all(...args),
          get: (...args) => statement.get(...args),
        }
      },
    },
  }
  const visitor = 'a'.repeat(32)
  assert.equal(await recordPartnerEvent(env, { visitor, event: 'view' }), true)
  assert.equal(await recordPartnerEvent(env, { visitor, event: 'view' }), true)
  assert.equal(await recordPartnerEvent(env, { visitor: 'not valid', event: 'view' }), false)
  const rows = db.prepare(`SELECT event, COUNT(*) AS n FROM partner_events GROUP BY event`).all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].event, 'view')
  assert.equal(Number(rows[0].n), 1)
  assert.equal(await recordPartnerEvent(env, {
    visitor: '11111111-2222-4333-8444-555555555555',
    event: 'purchase',
    amountCents: 500,
    eventId: 'brem:purchase:cs_live_123',
  }), true)
  const paid = db.prepare(`SELECT amount_cents FROM partner_events WHERE event = 'purchase'`).get()
  assert.equal(paid.amount_cents, 500)
})

test('the report line counts reminders added and imported', () => {
  assert.equal(formatRemindersLine({ added: 3, imported: 120 }), 'Reminders: 3 added, 120 imported')
  assert.equal(formatRemindersLine(), 'Reminders: 0 added, 0 imported')
})

test('the report line counts reminder emails and texts that went out', () => {
  assert.equal(formatReminderSendsLine({ emails: 18, texts: 2 }), 'Reminders sent: 18 emails, 2 texts')
  assert.equal(formatReminderSendsLine({ emails: 1, texts: 1 }), 'Reminders sent: 1 email, 1 text')
  assert.equal(formatReminderSendsLine(), 'Reminders sent: 0 emails, 0 texts')
})

test('the report line splits credit packs from yearly plans', () => {
  assert.equal(
    formatRevenueLine({ packCents: 500, packs: 1, planCents: 4000, plans: 4 }),
    'Revenue: $5.00 from 1 credit pack, $40.00 from 4 yearly plans',
  )
  assert.equal(formatRevenueLine(), 'Revenue: $0.00 from 0 credit packs, $0.00 from 0 yearly plans')
})

test('a reminder link is its own visit, and it replaces an older direct visit', () => {
  const id = '11111111-2222-4333-8444-555555555555'
  assert.equal(client.isReminderVisit({ search: `?create=1&r=${id}&utm_source=reminder` }), true)
  assert.equal(client.isReminderVisit({ search: `?create=1&r=${id}` }), true)
  assert.equal(client.isReminderVisit({ search: '?utm_source=reminder&utm_medium=email' }), true)
  assert.equal(client.isReminderVisit({ search: '?create=1' }), false)
  assert.equal(client.isReminderVisit({ search: '?r=open-token' }), false)
  localStorage.clear()
  locationAt('/?utm_source=newsletter')
  assert.equal(client.captureTrafficAttribution().channel, 'other')
  locationAt(`/?create=1&r=${id}&utm_source=reminder&utm_medium=email`)
  document.referrer = ''
  const next = client.captureTrafficAttribution()
  assert.equal(next.channel, 'reminder')
  assert.equal(next.source, 'reminder')
})

test('a reminder visit is counted apart from Birthday Reminders', async () => {
  const db = new DatabaseSync(':memory:')
  const env = {
    ACCOUNT_DB: {
      prepare(sql) {
        const statement = db.prepare(sql)
        return {
          bind(...args) {
            return { run: () => statement.run(...args), all: () => statement.all(...args), get: () => statement.get(...args) }
          },
          run: (...args) => statement.run(...args),
          all: (...args) => statement.all(...args),
          get: (...args) => statement.get(...args),
        }
      },
    },
  }
  const visitor = 'b'.repeat(32)
  assert.equal(await recordPartnerEvent(env, { partner: 'reminder', visitor, event: 'view' }), true)
  assert.equal(await recordPartnerEvent(env, { partner: 'reminder', visitor, event: 'view' }), true)
  assert.equal(await recordPartnerEvent(env, { partner: 'nope', visitor, event: 'view' }), false)
  const rows = db.prepare(`SELECT partner, event, COUNT(*) AS n FROM partner_events GROUP BY partner, event`).all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].partner, 'reminder')
  assert.equal(Number(rows[0].n), 1)
})

test('the report line names visits and the steps that follow', () => {
  assert.equal(
    formatBremLine({ visits: 4, starts: 2, cards: 1, sent: 1, accounts: 1, purchases: 1, cents: 500 }),
    'Birthday Reminders: 4 visits, 2 started a card, 1 card created, 1 sent, 1 new account, $5.00 from 1 purchase',
  )
  assert.equal(
    formatReminderTrafficLine({ visits: 4, starts: 2, cards: 1, sent: 1, accounts: 1, purchases: 1, cents: 500 }),
    'From reminders: 4 visits, 2 started a card, 1 card created, 1 sent, 1 new account, $5.00 from 1 purchase',
  )
  assert.equal(formatReminderTrafficLine(), 'From reminders: 0 visits, 0 started a card, 0 cards created, 0 sent, 0 new accounts, $0.00 from 0 purchases')
})
