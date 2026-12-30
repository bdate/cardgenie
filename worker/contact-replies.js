// After a contact note is saved, draft a reply for Nasser. Send it only if he answers Send.

import { applyCreditChange } from './account-db.js'
import {
  getContactMessageByToken,
  markContactCreditsGranted,
  markContactMessageHandled,
  markContactMessageSent,
  saveContactDraft,
} from './contact-messages.js'
import { planIsActive } from './reminder-dates.js'
import { checkDraftFacts, claimedCreditGrant, loadSupportKnowledge } from './support-knowledge.js'

export const CONTACT_FORM_TO = 'support@card-genie.com'
export const SUPPORT_CC = CONTACT_FORM_TO
export const APPROVE_MAILBOX = 'approve@reply.card-genie.com'
export const APPROVE_SENDERS = new Set([
  'support@card-genie.com',
  'cardgenie@gcuniverse.com',
  'nasser@gcuniverse.com',
])
export const SUPPORT_SIGNATURE = 'Regards,\nVictor - Card Genie Support Team'

const TOKEN_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export const firstName = (name) => {
  const part = String(name || '').trim().split(/\s+/)[0] || ''
  return part.replace(/[^A-Za-z'-]/g, '') || 'there'
}

export const withSupportSignature = (body) => {
  const text = String(body || '').replace(/\s+$/g, '')
  if (text.endsWith(SUPPORT_SIGNATURE)) return text
  const withoutOld = text
    .replace(/\n*Regards,\s*\n+Victor - Card Genie Support Team\s*$/i, '')
    .replace(/\n*Victor - Card Genie Support Team\s*$/i, '')
    .replace(/\n*(?:Best regards|Kind regards|Warm regards|Thanks|Thank you|Sincerely|Best),?\s*$/i, '')
    .replace(/\s+$/g, '')
  return `${withoutOld}\n\n${SUPPORT_SIGNATURE}`
}

export const approveAddressFor = () => APPROVE_MAILBOX

export const extractReplyToken = ({ to = '', subject = '', text = '' } = {}) => {
  const haystacks = [to, subject, text]
  for (const value of haystacks) {
    const match = String(value || '').match(TOKEN_PATTERN)
    if (match) return match[0].toLowerCase()
  }
  return ''
}

export const replyBodyWithoutQuote = (text) => {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const kept = []
  for (const line of lines) {
    if (/^>/.test(line)) break
    if (/^On .+ wrote:$/i.test(line.trim())) break
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(line.trim())) break
    if (/^From:\s+/i.test(line) && kept.length) break
    kept.push(line)
  }
  return kept.join('\n').trim()
}

const normalizedReply = (text) =>
  replyBodyWithoutQuote(text)
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const isSendApproval = (text) => {
  const body = normalizedReply(text)
  return body === 'send' || body === 'yes send' || body === 'send it' || body === 'send this'
}

export const isHandledReply = (text) => {
  const body = normalizedReply(text)
  if (!body || isSendApproval(text)) return false
  if (/\b(change|rewrite|revise|edit|correct|instead|update the draft)\b/.test(body)) return false
  return (
    /\balready replied\b/.test(body) ||
    /\balready answered\b/.test(body) ||
    /\bi replied\b/.test(body) ||
    /\btaken care of\b/.test(body) ||
    /\bno need to send\b/.test(body) ||
    /\bnothing to send\b/.test(body) ||
    body === 'handled' ||
    body === 'already handled'
  )
}

export const senderEmail = (value) => {
  const raw = String(value || '').trim()
  const angled = raw.match(/<([^>]+)>/)
  return (angled ? angled[1] : raw).trim().toLowerCase()
}

const decodeQuotedPrintable = (value) =>
  String(value || '')
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))

export const textFromRawEmail = (raw) => {
  const source = String(raw || '').replace(/\r\n/g, '\n')
  const splitAt = source.indexOf('\n\n')
  const headers = splitAt >= 0 ? source.slice(0, splitAt) : ''
  let body = splitAt >= 0 ? source.slice(splitAt + 2) : source
  const type = (headers.match(/^content-type:\s*([^\n;]+)/im) || [])[1] || 'text/plain'
  const encoding = ((headers.match(/^content-transfer-encoding:\s*([^\n]+)/im) || [])[1] || '').trim().toLowerCase()
  if (/multipart\//i.test(type)) {
    const boundary = (headers.match(/boundary="?([^";\n]+)"?/i) || [])[1]
    if (boundary) {
      const parts = body.split(`--${boundary}`)
      const plain = parts.find((part) => /content-type:\s*text\/plain/i.test(part))
      if (plain) return textFromRawEmail(plain.trim())
    }
  }
  if (encoding === 'quoted-printable') body = decodeQuotedPrintable(body)
  if (encoding === 'base64') {
    try {
      body = atob(body.replace(/\s+/g, ''))
    } catch {
      // Keep the raw body if it is not valid base64.
    }
  }
  return body.replace(/\n--\n[\s\S]*$/, '').trim()
}

const money = (cents) => `$${(Math.max(0, Number(cents) || 0) / 100).toFixed(2).replace(/\.00$/, '')}`

const pacificDay = (value) => {
  const time = Date.parse(String(value || ''))
  if (!Number.isFinite(time)) return ''
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(time))
}

export const gatherShopperFacts = async (env, note) => {
  const facts = {
    name: note.name,
    email: note.email,
    topic: note.topic,
    signedIn: note.signed_in || note.signedIn || '',
    supportCreditsGranted: Number(note.credits_granted) || 0,
    accounts: [],
  }
  if (!env.ACCOUNT_DB) return facts

  const users = []
  try {
    if (note.user_id || note.userId) {
      const byId = await env.ACCOUNT_DB.prepare('SELECT * FROM users WHERE id = ?').bind(note.user_id || note.userId).first()
      if (byId) users.push(byId)
    }
    const byEmail = await env.ACCOUNT_DB.prepare(
      `SELECT * FROM users WHERE lower(email) = ? AND status != 'test_retired' ORDER BY created_at ASC`,
    ).bind(String(note.email || '').trim().toLowerCase()).all()
    for (const row of byEmail.results || []) {
      if (!users.some((user) => user.id === row.id)) users.push(row)
    }
  } catch {
    return facts
  }

  const readOrEmpty = async (work, fallback) => {
    try {
      return await work()
    } catch {
      return fallback
    }
  }

  for (const user of users.slice(0, 3)) {
    const [settings, reminderCounts, payments, cards, dates, deliveries, printOrders] = await Promise.all([
      readOrEmpty(() => env.ACCOUNT_DB.prepare('SELECT plan_until, plan_limit, text_enabled FROM reminder_settings WHERE user_id = ?').bind(user.id).first(), null),
      readOrEmpty(() => env.ACCOUNT_DB.prepare(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN paused = 1 THEN 1 ELSE 0 END) AS paused,
                SUM(CASE WHEN source = 'import' THEN 1 ELSE 0 END) AS imported
         FROM reminders WHERE user_id = ?`,
      ).bind(user.id).first(), null),
      readOrEmpty(() => env.ACCOUNT_DB.prepare(
        `SELECT created_at, paid_at, status, credits_purchased, amount_cents, amount_refunded_cents
         FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 8`,
      ).bind(user.id).all(), { results: [] }),
      readOrEmpty(() => env.ACCOUNT_DB.prepare(
        `SELECT created_at, status, recipient_name, occasion
         FROM cards WHERE user_id = ? ORDER BY created_at DESC LIMIT 8`,
      ).bind(user.id).all(), { results: [] }),
      readOrEmpty(() => env.ACCOUNT_DB.prepare(
        `SELECT name, occasion, month, day, year, paused, source, created_at
         FROM reminders WHERE user_id = ? ORDER BY month, day, name LIMIT 40`,
      ).bind(user.id).all(), { results: [] }),
      readOrEmpty(() => env.ACCOUNT_DB.prepare(
        `SELECT created_at, method, status, error_code, is_sender_copy
         FROM deliveries WHERE user_id = ? ORDER BY created_at DESC LIMIT 8`,
      ).bind(user.id).all(), { results: [] }),
      readOrEmpty(() => env.ACCOUNT_DB.prepare(
        `SELECT order_number, created_at, status, credit_cost
         FROM print_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
      ).bind(user.id).all(), { results: [] }),
    ])
    const planUntil = settings?.plan_until || ''
    facts.accounts.push({
      signIn: String(user.phone_e164 || '').startsWith('email:')
        ? String(user.email || user.phone_e164.slice('email:'.length))
        : (user.phone_e164 || user.email || ''),
      email: user.email || '',
      credits: Number(user.credit_balance) || 0,
      paidCredits: Number(user.paid_credit_balance) || 0,
      amountPaid: money(user.amount_paid_cents),
      amountRefunded: money(user.amount_refunded_cents),
      planUntil: planIsActive(planUntil) ? pacificDay(planUntil) : '',
      planLimit: planIsActive(planUntil) ? Number(settings?.plan_limit) || 100 : 25,
      textReminders: Boolean(settings?.text_enabled),
      datesSaved: Number(reminderCounts?.total) || 0,
      datesPaused: Number(reminderCounts?.paused) || 0,
      datesImported: Number(reminderCounts?.imported) || 0,
      dates: (dates.results || []).map((row) => ({
        name: row.name || '',
        occasion: row.occasion || '',
        month: Number(row.month) || 0,
        day: Number(row.day) || 0,
        year: row.year || null,
        paused: Boolean(row.paused),
        source: row.source || '',
        added: pacificDay(row.created_at),
      })),
      deliveries: (deliveries.results || []).map((row) => ({
        when: pacificDay(row.created_at),
        method: row.method || '',
        status: row.status || '',
        error: row.error_code || '',
        senderCopy: Boolean(row.is_sender_copy),
      })),
      printOrders: (printOrders.results || []).map((row) => ({
        order: Number(row.order_number) || 0,
        when: pacificDay(row.created_at),
        status: row.status || '',
        credits: Number(row.credit_cost) || 0,
      })),
      payments: (payments.results || []).map((payment) => ({
        when: pacificDay(payment.paid_at || payment.created_at),
        status: payment.status,
        amount: money(payment.amount_cents),
        refunded: money(payment.amount_refunded_cents),
        credits: Number(payment.credits_purchased) || 0,
      })),
      cards: (cards.results || []).map((card) => ({
        when: pacificDay(card.created_at),
        status: card.status,
        recipient: card.recipient_name || '',
        occasion: card.occasion || '',
      })),
    })
  }
  if (env.ACCOUNT_DB && note.email) {
    try {
      const earlier = await env.ACCOUNT_DB.prepare(
        `SELECT created_at, topic, message, status
         FROM contact_messages
         WHERE lower(email) = ? AND id != ?
         ORDER BY created_at DESC LIMIT 5`,
      ).bind(String(note.email || '').trim().toLowerCase(), note.id || '').all()
      facts.earlierNotes = (earlier.results || []).map((row) => ({
        when: pacificDay(row.created_at),
        topic: row.topic || '',
        status: row.status || '',
        message: String(row.message || '').slice(0, 500),
      }))
    } catch {
      facts.earlierNotes = []
    }
  }
  return facts
}

export const fallbackDraft = (note) => ({
  subject: 'Your Card Genie message',
  text: withSupportSignature(
    `Hi ${firstName(note.name)},\n\nThank you for writing. We received your note and will look into it.`,
  ),
})

const shopperFactsBlock = (facts) => `Account facts:
${JSON.stringify(facts.accounts || [], null, 2)}

Support credits already added for this note: ${Number(facts.supportCreditsGranted) || 0}

Earlier notes from this shopper:
${JSON.stringify(facts.earlierNotes || [], null, 2)}`

const CREDIT_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20,
}

const creditAmount = (value) => {
  const raw = String(value || '').trim().toLowerCase()
  if (CREDIT_WORDS[raw]) return CREDIT_WORDS[raw]
  const amount = Math.floor(Number(raw))
  return Number.isFinite(amount) ? amount : 0
}

export const creditGrantFromComment = (comment) => {
  const text = String(comment || '')
  if (/\b(?:do not|don't|dont|never)\b[\s\S]{0,24}\b(?:add|give|grant|put)\b/i.test(text)) return 0
  const amountToken = '(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)'
  const patterns = [
    new RegExp(`\\b(?:add|give|grant|put)\\b[\\s\\S]{0,48}?\\b${amountToken}\\s+(?:extra\\s+|more\\s+)?credits?\\b`, 'i'),
    new RegExp(`\\b${amountToken}\\s+(?:extra\\s+|more\\s+)?credits?\\b[\\s\\S]{0,32}?\\b(?:to|onto|on)\\b`, 'i'),
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    const amount = creditAmount(match?.[1])
    if (amount >= 1 && amount <= 500) return amount
  }
  return 0
}

const findGrantAccount = async (env, note) => {
  if (!env.ACCOUNT_DB) return { error: 'Account storage is not configured.' }
  if (note.user_id) {
    const byId = await env.ACCOUNT_DB.prepare('SELECT * FROM users WHERE id = ?').bind(note.user_id).first()
    if (byId) return { user: byId }
  }
  const email = String(note.email || '').trim().toLowerCase()
  if (email) {
    const byEmail = await env.ACCOUNT_DB.prepare(
      `SELECT * FROM users WHERE lower(email) = ? AND status != 'test_retired' ORDER BY created_at ASC`,
    ).bind(email).all()
    const rows = byEmail.results || []
    if (rows.length === 1) return { user: rows[0] }
    if (rows.length > 1) return { error: 'More than one account uses that email, so credits were not added.' }
  }
  const signedIn = String(note.signed_in || '').trim()
  if (/^\+\d{10,15}$/.test(signedIn)) {
    const byPhone = await env.ACCOUNT_DB.prepare('SELECT * FROM users WHERE phone_e164 = ?').bind(signedIn).first()
    if (byPhone) return { user: byPhone }
  }
  return { error: 'No Card Genie account was found for this note, so credits were not added.' }
}

const grantSupportCredits = async (env, note, amount) => {
  const already = Number(note.credits_granted) || 0
  if (already > 0) {
    return {
      ok: true,
      alreadyGranted: true,
      amount: already,
      balance: Number(note.credits_grant_balance) || 0,
      notice: `${already} credits were already added for this note. Nothing more was added.`,
    }
  }
  const found = await findGrantAccount(env, note)
  if (!found.user) return { ok: false, error: found.error }
  const grantNote = `Support grant from contact note ${note.id}`
  const existing = await env.ACCOUNT_DB.prepare(
    `SELECT balance_after, credits_delta FROM credit_events WHERE user_id = ? AND reason = 'support_grant' AND note = ?`,
  ).bind(found.user.id, grantNote).first().catch(() => null)
  if (existing) {
    const amountGranted = Number(existing.credits_delta) || amount
    const balance = Number(existing.balance_after) || Number(found.user.credit_balance) || 0
    await markContactCreditsGranted(env, {
      id: note.id,
      amount: amountGranted,
      userId: found.user.id,
      balance,
    })
    return {
      ok: true,
      alreadyGranted: true,
      amount: amountGranted,
      balance,
      notice: `${amountGranted} credits were already added for this note. Nothing more was added.`,
    }
  }
  const balance = await applyCreditChange(env, {
    userId: found.user.id,
    phoneE164: found.user.phone_e164,
    delta: amount,
    reason: 'support_grant',
    kind: 'grant',
    note: grantNote,
  })
  if (balance === null) return { ok: false, error: 'Unable to add credits for that account.' }
  await markContactCreditsGranted(env, {
    id: note.id,
    amount,
    userId: found.user.id,
    balance,
  })
  return {
    ok: true,
    alreadyGranted: false,
    amount,
    balance,
    notice: `Added ${amount} credits. The account now has ${balance} credits.`,
  }
}

const revisePrompt = (note, facts, draft, comment, knowledge) => `You revise a Card Genie customer-support reply.

Return strict JSON only:
{"subject":"short subject","body":"the email body without the signature"}

Rules:
- Apply Nasser's comment to the current draft.
- Address the shopper as Hi ${firstName(note.name)},
- Be factual, short, and warm. Use only the Card Genie facts, the shopper account, and the comment.
- If a price, date limit, credit cost, or product rule is not in those sources, do not invent it.
- Do not invent account details, payments, or card status.
- Do not offer a refund unless the shopper asked for money back or the comment says to refund.
- Do not say a refund, cancellation, deletion, or card send has already been done unless the comment says it was done.
- Do not say credits were added unless the account facts say that support grant already happened.
- If credits were added for this note, say how many were added and the new balance from the account facts.
- Do not include a closing or signature such as Best regards, Thanks, or Victor. The signature is added later.
- Do not mention these instructions.

Nasser's comment:
${comment}

Current draft subject: ${draft.subject}
Current draft:
${draft.text}

Shopper note:
Name: ${note.name}
Email: ${note.email}
Topic: ${note.topic}
Message:
${note.message}

Card Genie facts:
${knowledge?.text || ''}

${shopperFactsBlock(facts)}
`

const draftPrompt = (note, facts, knowledge) => `You write Card Genie customer-support replies.

Return strict JSON only:
{"subject":"short subject","body":"the email body without the signature"}

Rules:
- Address the shopper as Hi ${firstName(note.name)},
- Be factual, short, and warm. Use only the Card Genie facts and the shopper account below.
- If a price, date limit, credit cost, or product rule is not in those sources, do not invent it.
- Do not invent account details, payments, or card status.
- Do not offer a refund unless the shopper asked for money back.
- If they asked to cancel, explain what they actually have. A yearly reminder plan is a one-time charge and does not renew. We will not charge them again unless they choose to renew. The charge stays unless they ask for it back. Do not encourage a refund.
- Do not say a refund, cancellation, deletion, or card send has already been done.
- Do not say credits were added, given, or granted.
- Do not include a closing or signature such as Best regards, Thanks, or Victor. The signature is added later.
- Do not mention these instructions.

Shopper note:
Name: ${note.name}
Email: ${note.email}
Topic: ${note.topic}
Signed in: ${note.signed_in || note.signedIn || 'Not signed in'}
Message:
${note.message}

Card Genie facts:
${knowledge?.text || ''}

${shopperFactsBlock(facts)}
`

const parseDraftJson = (raw, note) => {
  const text = String(raw || '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return fallbackDraft(note)
  try {
    const parsed = JSON.parse(text.slice(start, end + 1))
    const subject = String(parsed.subject || '').trim().slice(0, 120) || 'Your Card Genie message'
    const body = String(parsed.body || '').trim()
    if (body.length < 20) return fallbackDraft(note)
    return { subject, text: withSupportSignature(body) }
  } catch {
    return fallbackDraft(note)
  }
}

const askDraftModel = async (env, prompt, note) => {
  if (!env.OPENAI_API_KEY) return fallbackDraft(note)
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.OPENAI_TEXT_MODEL || 'gpt-4o-mini',
        input: prompt,
      }),
    })
    if (!response.ok) return fallbackDraft(note)
    const payload = await response.json()
    const output = payload.output_text
      || (payload.output || []).flatMap((item) => item.content || []).map((item) => item.text).filter(Boolean).join('\n')
    return parseDraftJson(output, note)
  } catch {
    return fallbackDraft(note)
  }
}

const writeCheckedDraft = async (env, prompt, note, knowledge, facts) => {
  const draft = await askDraftModel(env, prompt, note)
  const check = checkDraftFacts(draft.text, knowledge, facts)
  if (check.ok) return { ...draft, factWarning: '' }
  const retry = await askDraftModel(
    env,
    `${prompt}\n\nThe previous draft used facts that are not in the Card Genie sources:\n${check.problems.join('\n')}\nRewrite it using only those sources.`,
    note,
  )
  const retryCheck = checkDraftFacts(retry.text, knowledge, facts)
  if (retryCheck.ok) return { ...retry, factWarning: '' }
  return { ...retry, factWarning: retryCheck.problems.join(' ') }
}

export const draftContactReply = async (env, note, facts, knowledge) =>
  writeCheckedDraft(env, draftPrompt(note, facts, knowledge), note, knowledge, facts)

export const reviseContactReply = async (env, note, facts, draft, comment, knowledge) => {
  const revised = await writeCheckedDraft(env, revisePrompt(note, facts, draft, comment, knowledge), note, knowledge, facts)
  if (revised.text === fallbackDraft(note).text && draft?.text) {
    return { subject: draft.subject, text: draft.text, revised: false, factWarning: '' }
  }
  return { ...revised, revised: true }
}

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

export const buildDraftNoticeCopy = ({ note, draft, token, intro = '' }) => {
  const approveTo = approveAddressFor()
  const warning = draft?.factWarning
    ? `Check this draft before sending. ${draft.factWarning}`
    : ''
  const text = [
    ...(intro ? [intro, ''] : []),
    ...(warning ? [warning, ''] : []),
    `Reply Send to this email to send the draft below to ${note.email}.`,
    'Or reply with a comment. If you want credits added, say how many. If you already answered the shopper, say that. If you want a change, say what to change and a corrected draft will come back.',
    'If you do not reply, nothing is sent.',
    '',
    '--- Draft that will be sent ---',
    `To: ${note.email}`,
    `Cc: ${SUPPORT_CC}`,
    `Subject: ${draft.subject}`,
    '',
    draft.text,
    '',
    '--- Their note ---',
    note.message,
    '',
    `Name: ${note.name}`,
    `Email: ${note.email}`,
    `Topic: ${note.topic}`,
    `Signed in: ${note.signed_in || note.signedIn || ''}`,
  ].join('\n')
  return {
    subject: `Draft reply for ${note.name}: ${note.topic} [${token}]`,
    replyTo: approveTo,
    replyToName: 'Card Genie drafts',
    text,
    html: `<pre style="font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; white-space: pre-wrap; font-size: 15px; line-height: 1.5;">${escapeHtml(text)}</pre>`,
  }
}

export const shopperReplyCopy = (draft) => ({
  subject: draft.subject,
  fromName: 'Card Genie Support',
  replyTo: SUPPORT_CC,
  replyToName: 'Card Genie Support',
  cc: [SUPPORT_CC],
  text: draft.text,
  html: `<div style="font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; white-space: pre-wrap; font-size: 15px; line-height: 1.55;">${escapeHtml(draft.text).replace(/\n/g, '<br>')}</div>`,
})

export const prepareContactDraft = async (env, saved, note, { sendEmail }) => {
  if (!saved?.id || !saved.replyToken) return null
  const facts = await gatherShopperFacts(env, { ...note, id: saved.id, user_id: note.userId, signed_in: note.signedIn })
  const knowledge = await loadSupportKnowledge(env)
  const draft = await draftContactReply(env, note, facts, knowledge)
  await saveContactDraft(env, { id: saved.id, subject: draft.subject, text: draft.text })
  await sendEmail({
    env,
    to: CONTACT_FORM_TO,
    copy: buildDraftNoticeCopy({ note, draft, token: saved.replyToken }),
  })
  return draft
}

export const sendApprovedContactReply = async (env, note, { sendEmail }) => {
  if (!note?.draft_text || !note?.email) {
    throw new Error('That draft is not ready to send.')
  }
  if (note.sent_at) return { alreadySent: true }
  const claimed = claimedCreditGrant(note.draft_text)
  const granted = Number(note.credits_granted) || 0
  if (claimed && claimed !== granted) {
    return {
      alreadySent: false,
      blocked: true,
      error: `The draft says ${claimed} credits were added, but that grant is not on this note. Nothing was sent.`,
    }
  }
  await sendEmail({
    env,
    to: note.email,
    copy: shopperReplyCopy({ subject: note.draft_subject || 'Your Card Genie message', text: note.draft_text }),
  })
  await markContactMessageSent(env, note.id)
  return { alreadySent: false }
}

export const handleContactApprovalEmail = async (message, env, { sendEmail }) => {
  const from = senderEmail(message.from)
  if (!APPROVE_SENDERS.has(from)) {
    message.setReject?.('Address not allowed')
    return { ignored: true, reason: 'sender' }
  }
  const raw = await new Response(message.raw).text()
  const text = textFromRawEmail(raw)
  const token = extractReplyToken({
    to: message.to,
    subject: message.headers?.get?.('subject') || '',
    text: `${text}\n${raw}`,
  })
  if (!token) return { ignored: true, reason: 'token' }
  let note = await getContactMessageByToken(env, token)
  if (!note) return { ignored: true, reason: 'missing' }
  if (note.sent_at) {
    await sendEmail({
      env,
      to: CONTACT_FORM_TO,
      copy: {
        subject: `Already sent: ${note.name}`,
        text: `The reply to ${note.email} had already been sent.`,
        html: `<p>The reply had already been sent.</p>`,
      },
    })
    return { alreadySent: true }
  }
  if (isHandledReply(text)) {
    await markContactMessageHandled(env, note.id)
    await sendEmail({
      env,
      to: CONTACT_FORM_TO,
      copy: {
        subject: `Taken care of: ${note.name}`,
        text: `Marked as taken care of. Nothing was sent to ${note.email}.`,
        html: `<p>Marked as taken care of. Nothing was sent to ${escapeHtml(note.email)}.</p>`,
      },
    })
    return { handled: true }
  }
  if (!isSendApproval(text)) {
    const comment = replyBodyWithoutQuote(text)
    if (!comment) {
      await sendEmail({
        env,
        to: CONTACT_FORM_TO,
        copy: {
          subject: `Not sent: ${note.name}`,
          text: `Nothing was sent to ${note.email}. Reply Send to the draft email if you want that reply to go out.`,
          html: `<p>Nothing was sent to ${escapeHtml(note.email)}. Reply Send to the draft email if you want that reply to go out.</p>`,
        },
      })
      return { ignored: true, reason: 'not-send' }
    }
    const requested = creditGrantFromComment(comment)
    let grant = null
    if (requested) {
      grant = await grantSupportCredits(env, note, requested)
      note = (await getContactMessageByToken(env, token)) || note
    }
    const facts = await gatherShopperFacts(env, note)
    const knowledge = await loadSupportKnowledge(env)
    const current = {
      subject: note.draft_subject || 'Your Card Genie message',
      text: note.draft_text || fallbackDraft(note).text,
    }
    const grantComment = grant
      ? `${comment}\n\n${grant.ok ? grant.notice : grant.error} ${grant.ok ? 'The credits are already on the account.' : 'Do not say credits were added.'}`
      : comment
    const draft = await reviseContactReply(env, note, facts, current, grantComment, knowledge)
    await saveContactDraft(env, { id: note.id, subject: draft.subject, text: draft.text })
    const rewriteIntro = draft.revised === false
      ? 'The draft could not be rewritten from that comment. The previous draft is below.'
      : 'Here is the corrected draft.'
    await sendEmail({
      env,
      to: CONTACT_FORM_TO,
      copy: buildDraftNoticeCopy({
        note: {
          name: note.name,
          email: note.email,
          topic: note.topic,
          message: note.message,
          signed_in: note.signed_in,
        },
        draft,
        token: note.reply_token || token,
        intro: [grant?.ok ? grant.notice : grant?.error, rewriteIntro].filter(Boolean).join('\n\n'),
      }),
    })
    return { revised: draft.revised !== false, reason: 'comment', grant }
  }
  const result = await sendApprovedContactReply(env, note, { sendEmail })
  if (result.blocked) {
    await sendEmail({
      env,
      to: CONTACT_FORM_TO,
      copy: {
        subject: `Not sent: ${note.name}`,
        text: result.error,
        html: `<p>${escapeHtml(result.error)}</p>`,
      },
    })
    return { sent: false, blocked: true, reason: 'grant-missing' }
  }
  await sendEmail({
    env,
    to: CONTACT_FORM_TO,
    copy: {
      subject: result.alreadySent ? `Already sent: ${note.name}` : `Sent: ${note.name}`,
      text: result.alreadySent
        ? `The reply to ${note.email} had already been sent.`
        : `The reply was sent to ${note.email}, with ${SUPPORT_CC} copied.`,
      html: `<p>${result.alreadySent ? 'The reply had already been sent.' : `The reply was sent to ${escapeHtml(note.email)}, with ${SUPPORT_CC} copied.`}</p>`,
    },
  })
  return { sent: !result.alreadySent, alreadySent: result.alreadySent }
}
