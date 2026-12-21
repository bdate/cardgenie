import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  getContactMessageByToken,
  listContactMessages,
  markContactMessageSent,
  saveContactDraft,
  saveContactMessage,
} from '../worker/contact-messages.js'
import {
  SUPPORT_SIGNATURE,
  buildDraftNoticeCopy,
  extractReplyToken,
  handleContactApprovalEmail,
  isSendApproval,
  shopperReplyCopy,
  withSupportSignature,
} from '../worker/contact-replies.js'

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

test('signs the draft with no blank line inside the signature', () => {
  const text = withSupportSignature('Hi Teresa,\n\nThe $10 plan covers 100 dates.\n\nBest regards,')
  assert.equal(text.endsWith(SUPPORT_SIGNATURE), true)
  assert.equal(text.includes('Regards,\n\nVictor'), false)
  assert.match(text, /Regards,\nVictor - Card Genie Support Team$/)
})

test('accepts only a Send reply, even when the original draft is quoted', () => {
  assert.equal(isSendApproval('Send'), true)
  assert.equal(isSendApproval('Send\n\nOn Sun, Dec 20, 2026 at 10:00 PM Card Genie wrote:\n> draft'), true)
  assert.equal(isSendApproval('Please change the second sentence.'), false)
  assert.equal(isSendApproval(''), false)
})

test('reads the reply token from the approve address or subject', () => {
  const token = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  assert.equal(extractReplyToken({ subject: `Draft reply for Teresa [${token}]` }), token)
})

test('sends the draft notice only to support', () => {
  const copy = buildDraftNoticeCopy({
    note: { name: 'Teresa Hazlett', email: 'hazlettteresa@gmail.com', topic: 'Credits and Billing', message: 'How can I upgrade?' },
    draft: { subject: 'Your reminder plan', text: 'Hi Teresa,\n\nThe $10 plan covers 100 dates.' },
    token: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  })
  assert.equal(copy.cc, undefined)
  assert.equal(copy.replyTo, 'approve@reply.card-genie.com')
})

test('copies support and keeps the Victor signature on the shopper email', () => {
  const copy = shopperReplyCopy({
    subject: 'Your yearly plan',
    text: withSupportSignature('Hi Victoria,\n\nThe $10 plan does not renew.'),
  })
  assert.deepEqual(copy.cc, ['support@card-genie.com'])
  assert.equal(copy.replyTo, 'support@card-genie.com')
  assert.match(copy.text, /Regards,\nVictor - Card Genie Support Team$/)
})

test('does not send the shopper reply unless the approval is Send', async () => {
  const env = { ACCOUNT_DB: database() }
  const saved = await saveContactMessage(env, {
    name: 'Teresa Hazlett',
    email: 'hazlettteresa@gmail.com',
    topic: 'Credits and Billing',
    message: 'How can I upgrade to the $24 plan?',
    signedIn: 'Not signed in',
  })
  await saveContactDraft(env, {
    id: saved.id,
    subject: 'Your reminder plan',
    text: withSupportSignature('Hi Teresa,\n\nThe $10 plan already covers 100 dates.'),
  })

  const sent = []
  const message = {
    from: 'cardgenie@gcuniverse.com',
    to: 'approve@reply.card-genie.com',
    headers: { get: () => `Re: Draft reply for Teresa [${saved.replyToken}]` },
    raw: new TextEncoder().encode('Please rewrite this.'),
    setReject() {},
  }
  const result = await handleContactApprovalEmail(message, env, {
    sendEmail: async (payload) => {
      sent.push(payload)
    },
  })
  assert.equal(result.reason, 'not-send')
  assert.equal(sent.some((item) => item.to === 'hazlettteresa@gmail.com'), false)
  const rows = await listContactMessages(env)
  assert.equal(rows[0].status, 'drafted')
  assert.equal(rows[0].sent_at, null)
})

test('sends the stored draft only after Send, then marks the note answered', async () => {
  const env = { ACCOUNT_DB: database() }
  const saved = await saveContactMessage(env, {
    name: 'Teresa Hazlett',
    email: 'hazlettteresa@gmail.com',
    topic: 'Credits and Billing',
    message: 'How can I upgrade to the $24 plan?',
    signedIn: 'Not signed in',
  })
  const draft = withSupportSignature('Hi Teresa,\n\nThe $10 plan already covers 100 dates.')
  await saveContactDraft(env, { id: saved.id, subject: 'Your reminder plan', text: draft })

  const sent = []
  const message = {
    from: 'Nasser <cardgenie@gcuniverse.com>',
    to: 'approve@reply.card-genie.com',
    headers: { get: () => `Re: Draft reply for Teresa [${saved.replyToken}]` },
    raw: new TextEncoder().encode('Send'),
    setReject() {},
  }
  const result = await handleContactApprovalEmail(message, env, {
    sendEmail: async (payload) => {
      sent.push(payload)
    },
  })
  assert.equal(result.sent, true)
  const shopper = sent.find((item) => item.to === 'hazlettteresa@gmail.com')
  assert.ok(shopper)
  assert.deepEqual(shopper.copy.cc, ['support@card-genie.com'])
  assert.equal(shopper.copy.replyTo, 'support@card-genie.com')
  assert.equal(shopper.copy.text, draft)
  const row = await getContactMessageByToken(env, saved.replyToken)
  assert.equal(row.status, 'sent')
  assert.ok(row.answered_at)
  assert.ok(row.sent_at)

  await markContactMessageSent(env, saved.id)
  const again = await handleContactApprovalEmail(message, env, {
    sendEmail: async (payload) => {
      sent.push(payload)
    },
  })
  assert.equal(again.alreadySent, true)
  assert.equal(sent.filter((item) => item.to === 'hazlettteresa@gmail.com').length, 1)
})
