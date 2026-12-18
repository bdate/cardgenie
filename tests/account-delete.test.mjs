import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { accountDeleteDestination, accountPlanUntil, deleteUserAccount } from '../worker/account-delete.js'

const database = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      phone_e164 TEXT,
      email TEXT,
      credit_balance INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE credit_events (id TEXT PRIMARY KEY, user_id TEXT NOT NULL);
    CREATE TABLE reminders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL);
    CREATE TABLE payments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, receipt_email TEXT);
    CREATE TABLE reminder_settings (user_id TEXT PRIMARY KEY, plan_until TEXT);
  `)
  const adapter = {
    prepare(sql) {
      let params = []
      return {
        bind(...args) {
          params = args
          return this
        },
        async run() {
          return db.prepare(sql).run(...params)
        },
        async first() {
          return db.prepare(sql).get(...params)
        },
        async all() {
          return { results: db.prepare(sql).all(...params) }
        },
      }
    },
  }
  return { db, adapter }
}

test('a phone account gets a text, and an email account gets an email', () => {
  assert.deepEqual(accountDeleteDestination({ phone_e164: '+14155550100', email: 'ada@example.com' }), {
    channel: 'phone',
    to: '+14155550100',
  })
  assert.deepEqual(accountDeleteDestination({ phone_e164: 'email:ada@example.com', email: 'ada@example.com' }), {
    channel: 'email',
    to: 'ada@example.com',
  })
  assert.equal(accountDeleteDestination({ phone_e164: '', email: '' }), null)
})

test('an active yearly plan is named, and a finished plan is not', async () => {
  const { adapter } = database()
  const later = new Date(Date.now() + 86400000).toISOString()
  const earlier = new Date(Date.now() - 86400000).toISOString()
  await adapter.prepare('INSERT INTO reminder_settings (user_id, plan_until) VALUES (?, ?)').bind('on', later).run()
  await adapter.prepare('INSERT INTO reminder_settings (user_id, plan_until) VALUES (?, ?)').bind('off', earlier).run()
  assert.equal(await accountPlanUntil(adapter, 'on'), later)
  assert.equal(await accountPlanUntil(adapter, 'off'), null)
  assert.equal(await accountPlanUntil(adapter, 'missing'), null)
})

test('deleting an account removes the person and keeps the charge without the receipt email', async () => {
  const { db, adapter } = database()
  const store = new Map()
  const env = {
    ACCOUNT_DB: adapter,
    CARD_STORE: {
      async get(key) {
        return store.get(key) ?? null
      },
      async put(key, value) {
        store.set(key, value)
      },
      async delete(key) {
        store.delete(key)
      },
    },
  }
  db.prepare('INSERT INTO users (id, phone_e164, email, credit_balance) VALUES (?, ?, ?, ?)').run(
    'user-1',
    '+14155550100',
    'ada@example.com',
    2,
  )
  db.prepare('INSERT INTO credit_events (id, user_id) VALUES (?, ?)').run('credit-1', 'user-1')
  db.prepare('INSERT INTO reminders (id, user_id) VALUES (?, ?)').run('date-1', 'user-1')
  db.prepare('INSERT INTO payments (id, user_id, receipt_email) VALUES (?, ?, ?)').run(
    'pay-1',
    'user-1',
    'ada@example.com',
  )
  await env.CARD_STORE.put('user:phone:+14155550100', '{}')
  await env.CARD_STORE.put('user:email:ada@example.com', '{}')

  await deleteUserAccount(env, { id: 'user-1', phone_e164: '+14155550100', email: 'ada@example.com' })

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM credit_events').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reminders').get().n, 0)
  assert.equal(db.prepare('SELECT receipt_email FROM payments').get().receipt_email, null)
  assert.equal(store.has('user:phone:+14155550100'), false)
  assert.equal(store.has('user:email:ada@example.com'), false)
  assert.equal(store.has('deleted-user:user-1'), true)
})
