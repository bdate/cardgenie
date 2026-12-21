import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { upsertUserOnEmailLogin, upsertUserOnLogin } from '../worker/account-db.js'
import {
  linkSignedInAccount,
  resolveEmailLoginAccount,
  resolvePhoneLoginAccount,
} from '../worker/account-link.js'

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
      paid_credit_balance INTEGER NOT NULL DEFAULT 0,
      credits_granted INTEGER NOT NULL DEFAULT 0,
      credits_purchased INTEGER NOT NULL DEFAULT 0,
      credits_spent INTEGER NOT NULL DEFAULT 0,
      credits_refunded INTEGER NOT NULL DEFAULT 0,
      amount_paid_cents INTEGER NOT NULL DEFAULT 0,
      amount_refunded_cents INTEGER NOT NULL DEFAULT 0,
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
    CREATE TABLE reminder_settings (
      user_id TEXT PRIMARY KEY,
      notify_email TEXT,
      notify_phone TEXT,
      plan_until TEXT,
      plan_limit INTEGER,
      plan_payment_intent TEXT,
      text_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE reminders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      occasion TEXT NOT NULL,
      month INTEGER NOT NULL,
      day INTEGER NOT NULL
    );
    CREATE TABLE payments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL);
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

const stamp = () => new Date().toISOString()

const addPhoneUser = (db, { id, phone, email = null, credits = 2 }) => {
  const now = stamp()
  db.prepare(
    `INSERT INTO users (
      id, phone_e164, email, created_at, last_used_at, last_login_at, status, signup_source,
      credit_balance, credits_granted, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'active', 'web', ?, ?, ?)`,
  ).run(id, phone, email, now, now, now, credits, credits, now)
}

const addEmailUser = (db, { id, email, credits = 2 }) => {
  const now = stamp()
  db.prepare(
    `INSERT INTO users (
      id, phone_e164, email, created_at, last_used_at, last_login_at, status, signup_source,
      credit_balance, credits_granted, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'active', 'web', ?, ?, ?)`,
  ).run(id, `email:${email}`, email, now, now, now, credits, credits, now)
}

const addSettings = (db, userId, { notifyEmail = null, notifyPhone = null, planLimit = null, planUntil = null } = {}) => {
  db.prepare(
    `INSERT INTO reminder_settings (user_id, notify_email, notify_phone, plan_until, plan_limit, text_enabled, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  ).run(userId, notifyEmail, notifyPhone, planUntil, planLimit, stamp())
}

test('saving a reminder email on a phone account lets that email open the same account', async () => {
  const { env, db } = database()
  addPhoneUser(db, { id: 'phone-user', phone: '+14155550100' })
  addSettings(db, 'phone-user', { notifyEmail: 'ada@example.com' })
  const linked = await linkSignedInAccount(env, 'phone-user')
  assert.equal(linked.userId, 'phone-user')
  assert.equal(db.prepare(`SELECT email FROM users WHERE id = 'phone-user'`).get().email, 'ada@example.com')

  await resolveEmailLoginAccount(env, 'ada@example.com')
  const signedIn = await upsertUserOnEmailLogin(env, {
    email: 'ada@example.com',
    request: { headers: { get: () => 'test' } },
  })
  assert.equal(signedIn.id, 'phone-user')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1)
})

test('a first phone sign-in opens the email account that already listed that phone', async () => {
  const { env, db } = database()
  addEmailUser(db, { id: 'email-user', email: 'ada@example.com', credits: 4 })
  addSettings(db, 'email-user', { notifyPhone: '4155550100', planLimit: 100, planUntil: '2027-12-21T00:00:00.000Z' })
  db.prepare(
    `INSERT INTO reminders (id, user_id, name, occasion, month, day) VALUES ('date-1', 'email-user', 'Ada', 'Birthday', 1, 2)`,
  ).run()

  await resolvePhoneLoginAccount(env, '+14155550100')
  const signedIn = await upsertUserOnLogin(env, {
    phoneE164: '+14155550100',
    request: { headers: { get: () => 'test' } },
  })
  assert.equal(signedIn.id, 'email-user')
  assert.equal(signedIn.phoneE164, '+14155550100')
  assert.equal(signedIn.isNew, false)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1)
  assert.equal(db.prepare(`SELECT user_id FROM reminders WHERE id = 'date-1'`).get().user_id, 'email-user')
})

test('cross-linked email and phone accounts join, and the dates stay', async () => {
  const { env, db } = database()
  addPhoneUser(db, { id: 'phone-user', phone: '+14155550100', credits: 7 })
  addEmailUser(db, { id: 'email-user', email: 'ada@example.com', credits: 2 })
  addSettings(db, 'phone-user', {
    notifyEmail: 'ada@example.com',
    planLimit: 500,
    planUntil: '2027-12-21T00:00:00.000Z',
  })
  addSettings(db, 'email-user', {
    notifyPhone: '4155550100',
    planLimit: 100,
    planUntil: '2027-12-20T00:00:00.000Z',
  })
  db.prepare(
    `INSERT INTO reminders (id, user_id, name, occasion, month, day) VALUES ('date-1', 'phone-user', 'Ada', 'Birthday', 1, 2)`,
  ).run()
  db.prepare(`INSERT INTO payments (id, user_id) VALUES ('pay-email', 'email-user')`).run()

  const resolved = await resolveEmailLoginAccount(env, 'ada@example.com')
  assert.equal(resolved.id, 'phone-user')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1)
  assert.equal(db.prepare(`SELECT phone_e164 FROM users WHERE id = 'phone-user'`).get().phone_e164, '+14155550100')
  assert.equal(db.prepare(`SELECT email FROM users WHERE id = 'phone-user'`).get().email, 'ada@example.com')
  assert.equal(db.prepare(`SELECT credit_balance FROM users WHERE id = 'phone-user'`).get().credit_balance, 9)
  assert.equal(db.prepare(`SELECT user_id FROM reminders WHERE id = 'date-1'`).get().user_id, 'phone-user')
  assert.equal(db.prepare(`SELECT user_id FROM payments WHERE id = 'pay-email'`).get().user_id, 'phone-user')
  assert.equal(db.prepare(`SELECT plan_limit FROM reminder_settings WHERE user_id = 'phone-user'`).get().plan_limit, 500)
})

test('an email account is left alone when the phone account never listed that email', async () => {
  const { env, db } = database()
  addPhoneUser(db, { id: 'phone-user', phone: '+14155550100' })
  addEmailUser(db, { id: 'email-user', email: 'ada@example.com' })
  addSettings(db, 'email-user', { notifyPhone: '4155550100' })

  const resolved = await resolvePhoneLoginAccount(env, '+14155550100')
  assert.equal(resolved.id, 'phone-user')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2)
})
