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
