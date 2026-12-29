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
  creditGrantFromComment,
  handleContactApprovalEmail,
  isHandledReply,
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

test('treats an already-answered note as handled, and a rewrite as a comment', () => {
  assert.equal(isHandledReply('I already replied back to Teresa'), true)
  assert.equal(isHandledReply('Taken care of'), true)
  assert.equal(isHandledReply('Please change the second sentence.'), false)
  assert.equal(isHandledReply('I already replied, but change the refund sentence.'), false)
  assert.equal(isHandledReply('Send'), false)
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
  assert.match(copy.text, /Or reply with a comment/)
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

test('a draft with invented yearly prices is rewritten before it is saved', async () => {
  const env = { ACCOUNT_DB: database(), OPENAI_API_KEY: 'test-key' }
  const saved = await saveContactMessage(env, {
    name: 'Aharon Subar',
    email: 'subara1836@gmail.com',
    topic: 'General questions',
    message: 'Can I use your site for free to send myself birthday reminders?',
    signedIn: 'Not signed in',
  })
  await saveContactDraft(env, {
    id: saved.id,
    subject: 'Using Card Genie for Reminders',
    text: withSupportSignature('Hi Aharon,\n\nYes, reminders can be free.'),
  })

  const originalFetch = globalThis.fetch
  let openaiCalls = 0
  globalThis.fetch = async (url) => {
    if (!String(url).includes('api.openai.com')) return { ok: false }
    openaiCalls += 1
    const body = openaiCalls === 1
      ? 'Hi Aharon,\n\nOur plan allows for 100 reminders at $29.99 per year or 500 reminders at $99.99 per year.'
      : 'Hi Aharon,\n\nFree reminders cover up to 25 dates. The $10 yearly plan covers 100 dates. The $24 yearly plan covers 500 dates.'
    return {
      ok: true,
      json: async () => ({
        output_text: JSON.stringify({ subject: 'Using Card Genie for Reminders', body }),
      }),
    }
  }

  try {
    await handleContactApprovalEmail({
      from: 'nasser@gcuniverse.com',
      to: 'approve@reply.card-genie.com',
      headers: { get: () => `Re: Draft reply for Aharon [${saved.replyToken}]` },
      raw: new TextEncoder().encode('Please rewrite this with the current reminder prices.'),
      setReject() {},
    }, env, {
      sendEmail: async () => {},
    })
    assert.equal(openaiCalls, 2)
    const row = await getContactMessageByToken(env, saved.replyToken)
    assert.match(row.draft_text, /\$10 yearly plan covers 100 dates/)
    assert.equal(row.draft_text.includes('$29.99'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a comment rewrite is given the same Card Genie prices as the first draft', async () => {
  const env = { ACCOUNT_DB: database(), OPENAI_API_KEY: 'test-key', PUBLIC_APP_URL: 'https://www.card-genie.com' }
  const saved = await saveContactMessage(env, {
    name: 'Aharon Subar',
    email: 'subara1836@gmail.com',
    topic: 'General questions',
    message: 'Can I use your site for free to send myself birthday reminders?',
    signedIn: 'Not signed in',
  })
  await saveContactDraft(env, {
    id: saved.id,
    subject: 'Using Card Genie for Reminders',
    text: withSupportSignature('Hi Aharon,\n\nThe yearly plans are $29.99 and $99.99.'),
  })

  const originalFetch = globalThis.fetch
  let prompt = ''
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('api.openai.com')) {
      prompt = String(options.body || '')
      return {
        ok: true,
        json: async () => ({
          output_text: JSON.stringify({
            subject: 'Using Card Genie for Reminders',
            body: 'Hi Aharon,\n\nFree reminders cover up to 25 dates. The $10 yearly plan covers 100 dates. The $24 yearly plan covers 500 dates.',
          }),
        }),
      }
    }
    return {
      ok: String(url).endsWith('/faq/'),
      text: async () => '<p>$10 per year covers 100 dates. $24 per year covers 500 dates.</p>',
    }
  }

  try {
    await handleContactApprovalEmail({
      from: 'nasser@gcuniverse.com',
      to: 'approve@reply.card-genie.com',
      headers: { get: () => `Re: Draft reply for Aharon [${saved.replyToken}]` },
      raw: new TextEncoder().encode('Those prices are incorrect. It is $10 and $24 per year.'),
      setReject() {},
    }, env, {
      sendEmail: async () => {},
    })
    assert.match(prompt, /\$10 yearly plan covers 100 dates/)
    assert.match(prompt, /\$24 yearly plan covers 500 dates/)
    assert.match(prompt, /\$10 per year covers 100 dates/)
    const row = await getContactMessageByToken(env, saved.replyToken)
    assert.match(row.draft_text, /\$10 yearly plan covers 100 dates/)
    assert.equal(row.draft_text.includes('$29.99'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a comment rewrites the draft and does not email the shopper', async () => {
  const env = { ACCOUNT_DB: database(), OPENAI_API_KEY: 'test-key' }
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

  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      output_text: JSON.stringify({
        subject: 'Your reminder plan',
        body: 'Hi Teresa,\n\nYes, we will refund your $10 payment.',
      }),
    }),
  })

  const sent = []
  const message = {
    from: 'cardgenie@gcuniverse.com',
    to: 'approve@reply.card-genie.com',
    headers: { get: () => `Re: Draft reply for Teresa [${saved.replyToken}]` },
    raw: new TextEncoder().encode('Please rewrite this. Say we will refund the $10.'),
    setReject() {},
  }
  try {
    const result = await handleContactApprovalEmail(message, env, {
      sendEmail: async (payload) => {
        sent.push(payload)
      },
    })
    assert.equal(result.reason, 'comment')
    assert.equal(result.revised, true)
    assert.equal(sent.some((item) => item.to === 'hazlettteresa@gmail.com'), false)
    const notice = sent.find((item) => item.to === 'support@card-genie.com')
    assert.ok(notice)
    assert.match(notice.copy.text, /Yes, we will refund your \$10 payment/)
    assert.match(notice.copy.subject, new RegExp(saved.replyToken))
    const row = await getContactMessageByToken(env, saved.replyToken)
    assert.equal(row.status, 'drafted')
    assert.equal(row.sent_at, null)
    assert.match(row.draft_text, /Yes, we will refund your \$10 payment/)
    assert.match(row.draft_text, /Regards,\nVictor - Card Genie Support Team$/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('an already-answered reply marks the note handled and does not email the shopper', async () => {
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
  const result = await handleContactApprovalEmail({
    from: 'nasser@gcuniverse.com',
    to: 'approve@reply.card-genie.com',
    headers: { get: () => `Re: Draft reply for Teresa [${saved.replyToken}]` },
    raw: new TextEncoder().encode('I already replied back to Teresa'),
    setReject() {},
  }, env, {
    sendEmail: async (payload) => {
      sent.push(payload)
    },
  })
  assert.equal(result.handled, true)
  assert.equal(sent.some((item) => item.to === 'hazlettteresa@gmail.com'), false)
  assert.match(sent[0].copy.subject, /Taken care of/)
  const row = await getContactMessageByToken(env, saved.replyToken)
  assert.equal(row.status, 'handled')
  assert.ok(row.answered_at)
  assert.equal(row.sent_at, null)
})

test('Send after a comment emails the corrected draft', async () => {
  const env = { ACCOUNT_DB: database(), OPENAI_API_KEY: 'test-key' }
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

  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      output_text: JSON.stringify({
        subject: 'Your reminder plan',
        body: 'Hi Teresa,\n\nYes, we will refund your $10 payment.',
      }),
    }),
  })

  const sent = []
  try {
    await handleContactApprovalEmail({
      from: 'cardgenie@gcuniverse.com',
      to: 'approve@reply.card-genie.com',
      headers: { get: () => `Re: Draft reply for Teresa [${saved.replyToken}]` },
      raw: new TextEncoder().encode('Say we will refund the $10.'),
      setReject() {},
    }, env, {
      sendEmail: async (payload) => {
        sent.push(payload)
      },
    })
    const result = await handleContactApprovalEmail({
      from: 'Nasser <cardgenie@gcuniverse.com>',
      to: 'approve@reply.card-genie.com',
      headers: { get: () => `Re: Draft reply for Teresa [${saved.replyToken}]` },
      raw: new TextEncoder().encode('Send'),
      setReject() {},
    }, env, {
      sendEmail: async (payload) => {
        sent.push(payload)
      },
    })
    assert.equal(result.sent, true)
    const shopper = sent.find((item) => item.to === 'hazlettteresa@gmail.com')
    assert.ok(shopper)
    assert.match(shopper.copy.text, /Yes, we will refund your \$10 payment/)
    assert.deepEqual(shopper.copy.cc, ['support@card-genie.com'])
  } finally {
    globalThis.fetch = originalFetch
  }
})

const accountDatabase = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      phone_e164 TEXT NOT NULL UNIQUE,
      email TEXT,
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
      amount_paid_cents INTEGER NOT NULL DEFAULT 0,
      first_purchase_at TEXT,
      last_purchase_at TEXT,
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
      payment_id TEXT,
      note TEXT
    );
  `)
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
    raw: db,
  }
}

test('reads a credit grant from the support comment', () => {
  assert.equal(creditGrantFromComment('give her 5 extra credits'), 5)
  assert.equal(creditGrantFromComment('Please add 5 credits to her account.'), 5)
  assert.equal(creditGrantFromComment('add five credits'), 5)
  assert.equal(creditGrantFromComment('She has 5 credits left.'), 0)
  assert.equal(creditGrantFromComment('Do not add 5 credits.'), 0)
})

test('a comment that asks for credits adds them before the corrected draft', async () => {
  const ACCOUNT_DB = accountDatabase()
  const env = { ACCOUNT_DB, OPENAI_API_KEY: 'test-key' }
  ACCOUNT_DB.raw.prepare(
    `INSERT INTO users (
      id, phone_e164, email, created_at, last_used_at, last_login_at, credit_balance, credits_granted, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('user-joanna', '+19172323075', 'joannaroland27@gmail.com', '2026-12-29T16:23:11.765Z', '2026-12-29T16:23:11.765Z', '2026-12-29T16:23:11.765Z', 5, 2, '2026-12-29T16:23:11.765Z')

  const saved = await saveContactMessage(env, {
    name: 'Joanna Roland',
    email: 'joannaroland27@gmail.com',
    topic: 'General questions',
    message: 'Changing the cover is using up credits.',
    signedIn: '+19172323075',
    userId: 'user-joanna',
  })
  await saveContactDraft(env, {
    id: saved.id,
    subject: 'Credit Issues and Image Update',
    text: withSupportSignature('Hi Joanna,\n\nChanging the cover uses 1 credit.'),
  })

  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      output_text: JSON.stringify({
        subject: 'Credit Issues and Image Update',
        body: 'Hi Joanna,\n\nI added 5 credits to your account. You now have 10 credits.',
      }),
    }),
  })

  const sent = []
  try {
    const result = await handleContactApprovalEmail({
      from: 'nasser@gcuniverse.com',
      to: 'approve@reply.card-genie.com',
      headers: { get: () => `Re: Draft reply for Joanna [${saved.replyToken}]` },
      raw: new TextEncoder().encode('give her 5 extra credits'),
      setReject() {},
    }, env, {
      sendEmail: async (payload) => {
        sent.push(payload)
      },
    })
    assert.equal(result.reason, 'comment')
    assert.equal(result.grant.ok, true)
    assert.equal(result.grant.amount, 5)
    assert.equal(result.grant.balance, 10)
    const user = ACCOUNT_DB.raw.prepare('SELECT credit_balance, credits_granted FROM users WHERE id = ?').get('user-joanna')
    assert.equal(user.credit_balance, 10)
    assert.equal(user.credits_granted, 7)
    const row = await getContactMessageByToken(env, saved.replyToken)
    assert.equal(row.credits_granted, 5)
    assert.equal(row.credits_grant_balance, 10)
    assert.equal(sent.some((item) => item.to === 'joannaroland27@gmail.com'), false)
    assert.match(sent[0].copy.text, /Added 5 credits. The account now has 10 credits./)

    const again = await handleContactApprovalEmail({
      from: 'nasser@gcuniverse.com',
      to: 'approve@reply.card-genie.com',
      headers: { get: () => `Re: Draft reply for Joanna [${saved.replyToken}]` },
      raw: new TextEncoder().encode('give her 5 extra credits'),
      setReject() {},
    }, env, {
      sendEmail: async (payload) => {
        sent.push(payload)
      },
    })
    assert.equal(again.grant.alreadyGranted, true)
    const after = ACCOUNT_DB.raw.prepare('SELECT credit_balance FROM users WHERE id = ?').get('user-joanna')
    assert.equal(after.credit_balance, 10)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Send is blocked when the draft claims credits that were not added', async () => {
  const env = { ACCOUNT_DB: database() }
  const saved = await saveContactMessage(env, {
    name: 'Joanna Roland',
    email: 'joannaroland27@gmail.com',
    topic: 'General questions',
    message: 'Changing the cover is using up credits.',
    signedIn: '+19172323075',
  })
  await saveContactDraft(env, {
    id: saved.id,
    subject: 'Credit Issues and Image Update',
    text: withSupportSignature("Hi Joanna,\n\nI've added 5 credits to your account."),
  })

  const sent = []
  const result = await handleContactApprovalEmail({
    from: 'nasser@gcuniverse.com',
    to: 'approve@reply.card-genie.com',
    headers: { get: () => `Re: Draft reply for Joanna [${saved.replyToken}]` },
    raw: new TextEncoder().encode('Send'),
    setReject() {},
  }, env, {
    sendEmail: async (payload) => {
      sent.push(payload)
    },
  })
  assert.equal(result.blocked, true)
  assert.equal(sent.some((item) => item.to === 'joannaroland27@gmail.com'), false)
  assert.match(sent[0].copy.subject, /Not sent/)
  const row = await getContactMessageByToken(env, saved.replyToken)
  assert.equal(row.sent_at, null)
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
