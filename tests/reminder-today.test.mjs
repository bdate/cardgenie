import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { listTodayReminderEmails, pacificDayBounds } from '../worker/reminder-today.js'

test('a Pacific day starts at 8:00 UTC in December', () => {
  const bounds = pacificDayBounds('2026-12-21')
  assert.equal(bounds.start, '2026-12-21T08:00:00.000Z')
  assert.equal(bounds.end, '2026-12-22T08:00:00.000Z')
})

test('today’s reminder emails include the message and the useful facts', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, phone_e164 TEXT, preferred_name TEXT, credit_balance INTEGER);
    CREATE TABLE reminder_settings (user_id TEXT PRIMARY KEY, notify_email TEXT, plan_until TEXT, plan_limit INTEGER);
    CREATE TABLE reminders (
      id TEXT PRIMARY KEY, user_id TEXT, name TEXT, occasion TEXT, month INTEGER, day INTEGER, year INTEGER,
      contact_email TEXT, contact_phone TEXT
    );
    CREATE TABLE reminder_sends (id TEXT PRIMARY KEY, user_id TEXT, reminder_id TEXT, channel TEXT, created_at TEXT);
    CREATE TABLE cards (id TEXT PRIMARY KEY, user_id TEXT, recipient_name TEXT, created_at TEXT, status TEXT);
    CREATE TABLE deliveries (id TEXT PRIMARY KEY, card_id TEXT, status TEXT, is_sender_copy INTEGER);
    INSERT INTO users VALUES ('u1', 'ada@example.com', '+14155550100', 'Ada', 4);
    INSERT INTO reminder_settings VALUES ('u1', 'ada@example.com', '2027-10-06T00:00:00.000Z', 100);
    INSERT INTO reminders VALUES ('r1', 'u1', 'Joe', 'Birthday', 12, 22, 1986, 'joe@example.com', '');
    INSERT INTO reminder_sends VALUES ('r1:2026-12-22:1:email', 'u1', 'r1', 'email', '2026-12-21T16:05:00.000Z');
    INSERT INTO reminder_sends VALUES ('r1:2026-12-22:0:text', 'u1', 'r1', 'text', '2026-12-21T17:05:00.000Z');
    INSERT INTO cards VALUES ('c1', 'u1', 'Joe', '2026-12-20T18:00:00.000Z', 'sent');
    INSERT INTO deliveries VALUES ('d1', 'c1', 'sent', 0);
    INSERT INTO users VALUES ('admin', 'admin@example.com', '+19259637453', 'Admin', 9);
    INSERT INTO reminder_sends VALUES ('x:2026-12-21-12-21:0:email', 'admin', 'r1', 'email', '2026-12-21T16:10:00.000Z');
    INSERT INTO reminder_sends VALUES ('old:2026-12-20-12-20:0:email', 'u1', 'r1', 'email', '2026-12-21T07:00:00.000Z');
  `)
  const prepare = (sql) => ({
    bind: (...params) => ({
      all: async () => ({ results: db.prepare(sql).all(...params) }),
    }),
  })
  const report = await listTodayReminderEmails({ prepare }, new Date('2026-12-21T20:00:00.000Z'))
  assert.equal(report.day, '2026-12-21')
  assert.equal(report.emails, 1)
  assert.equal(report.texts, 1)
  assert.equal(report.aboutTomorrow, 1)
  assert.equal(report.withCardEmail, 1)
  assert.equal(report.cardAlreadySent, 1)
  assert.equal(report.items[0].images.length, 6)
  assert.match(report.items[0].images[0].src, /^https:\/\/www\.card-genie\.com\/birthday-cards\/img\//)
  assert.equal(report.items[0].subject, 'Joe turns 40 tomorrow')
  assert.match(report.items[0].preview, /Make Joe a custom birthday card/)
  assert.equal(report.items[0].to, 'ada@example.com')
  assert.ok(report.items[0].facts.includes('A text also went out at 9:05 AM'))
  assert.ok(report.items[0].facts.some((fact) => fact.startsWith('A card was sent')))
  assert.ok(report.items[0].facts.includes('100-date plan'))
})
