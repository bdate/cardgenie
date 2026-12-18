import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { contactSignInValue, emailLoginPhoneKey, isEmailLoginKey, upsertUserOnEmailLogin } from '../worker/account-db.js'

const database = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      phone_e164 TEXT NOT NULL UNIQUE,
      email TEXT,
      email_updated_at TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      signup_source TEXT NOT NULL DEFAULT 'web',
      credit_balance INTEGER NOT NULL DEFAULT 0,
      credits_granted INTEGER NOT NULL DEFAULT 0,
      credits_purchased INTEGER NOT NULL DEFAULT 0,
      credits_spent INTEGER NOT NULL DEFAULT 0,
      last_client TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE credit_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      kind TEXT NOT NULL,
      reason TEXT NOT NULL,
      credits_delta INTEGER,
      balance_after INTEGER,
      actor_type TEXT,
      note TEXT
    );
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
    async batch(statements) {
      for (const statement of statements) await statement.run()
    },
  }
  return { env: { ACCOUNT_DB: adapter }, db }
}

test('an email login key is not shown as a phone number', () => {
  assert.equal(emailLoginPhoneKey(' Ada@Example.com '), 'email:ada@example.com')
  assert.equal(isEmailLoginKey('email:ada@example.com'), true)
  assert.equal(isEmailLoginKey('+19255551234'), false)
})

test('a new email gets 2 credits, and the next code opens the same account', async () => {
  const { env, db } = database()
  const request = { headers: { get: () => 'test' } }
  const created = await upsertUserOnEmailLogin(env, { email: 'Ada@Example.com', request })
  assert.equal(created.isNew, true)
  assert.equal(created.phoneVerifyBonusCredits, 2)
  assert.equal(created.phoneE164, '')
  assert.equal(created.email, 'ada@example.com')
  assert.equal(created.creditBalance, 2)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1)
  assert.equal(db.prepare(`SELECT reason FROM credit_events`).get().reason, 'email_verify_bonus')

  const again = await upsertUserOnEmailLogin(env, { email: 'ada@example.com', request })
  assert.equal(again.isNew, false)
  assert.equal(again.phoneVerifyBonusCredits, 0)
  assert.equal(again.id, created.id)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1)
})

test('an email already saved on a phone account opens that account', async () => {
  const { env, db } = database()
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO users (
      id, phone_e164, email, created_at, last_used_at, last_login_at, status, signup_source,
      credit_balance, credits_granted, updated_at
    ) VALUES ('phone-user', '+14155550100', 'ada@example.com', ?, ?, ?, 'active', 'web', 6, 6, ?)`,
  ).run(now, now, now, now)
  const signedIn = await upsertUserOnEmailLogin(env, {
    email: 'ada@example.com',
    request: { headers: { get: () => 'test' } },
  })
  assert.equal(signedIn.id, 'phone-user')
  assert.equal(signedIn.phoneE164, '+14155550100')
  assert.equal(signedIn.isNew, false)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1)
})

test('a contact note shows the email when that is how they signed in', () => {
  assert.equal(contactSignInValue({ phoneE164: '+14155550100' }), '+14155550100')
  assert.equal(contactSignInValue({ phoneE164: '', email: 'ada@example.com' }), 'ada@example.com')
  assert.equal(contactSignInValue({ phoneE164: 'email:ada@example.com' }), 'ada@example.com')
  assert.equal(contactSignInValue(null), 'Not signed in')
})
