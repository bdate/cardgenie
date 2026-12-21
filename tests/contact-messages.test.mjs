import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { deleteContactMessagesForUser, listContactMessages, saveContactMessage } from '../worker/contact-messages.js'

const database = () => {
  const db = new DatabaseSync(':memory:')
  return {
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
}

test('saves a contact note with the same details the email includes', async () => {
  const env = { ACCOUNT_DB: database() }
  const saved = await saveContactMessage(env, {
    name: 'Victoria Pennamped',
    email: 'liammarch23@gmail.com',
    topic: 'Other',
    message: 'I would like to cancel my enrollment.',
    signedIn: '+13035490745',
    userId: 'user-1',
    cardId: 'card-1',
    page: 'https://www.card-genie.com/',
    browser: 'Chrome',
    country: 'US',
  })
  assert.ok(saved.id)
  const rows = await listContactMessages(env)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].name, 'Victoria Pennamped')
  assert.equal(rows[0].email, 'liammarch23@gmail.com')
  assert.equal(rows[0].topic, 'Other')
  assert.equal(rows[0].message, 'I would like to cancel my enrollment.')
  assert.equal(rows[0].signed_in, '+13035490745')
  assert.equal(rows[0].card_id, 'card-1')
  assert.equal(rows[0].page, 'https://www.card-genie.com/')
  assert.equal(rows[0].browser, 'Chrome')
  assert.equal(rows[0].country, 'US')
})

test('deleting an account removes that person\'s contact notes', async () => {
  const env = { ACCOUNT_DB: database() }
  await saveContactMessage(env, {
    name: 'Victoria',
    email: 'liammarch23@gmail.com',
    topic: 'Other',
    message: 'Please cancel.',
    signedIn: '+13035490745',
    userId: 'user-1',
  })
  await saveContactMessage(env, {
    name: 'Someone else',
    email: 'other@example.com',
    topic: 'Other',
    message: 'A different note.',
    signedIn: 'Not signed in',
  })
  await deleteContactMessagesForUser(env.ACCOUNT_DB, { userId: 'user-1', email: 'liammarch23@gmail.com' })
  const rows = await listContactMessages(env)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].email, 'other@example.com')
})
