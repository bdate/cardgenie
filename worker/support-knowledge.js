// Shared Card Genie facts for support drafts. First drafts and comment rewrites
// both read the live help pages, the shopper account, and the product rules.

import {
  FREE_REMINDER_LIMIT,
  PAID_REMINDER_LIMIT,
  PLUS_REMINDER_LIMIT,
  REMINDER_PLAN_CENTS,
  REMINDER_PLAN_CREDITS,
  REMINDER_PLUS_CENTS,
} from './reminder-dates.js'
import { holidayPriceNote } from './holiday-list.js'

export const SUPPORT_PAGES = [
  { path: '/faq/', label: 'FAQ', limit: 14000 },
  { path: '/reminders/', label: 'Reminders', limit: 8000 },
  { path: '/terms/', label: 'Terms', limit: 6000 },
  { path: '/sms-opt-in/', label: 'SMS opt-in', limit: 4000 },
  { path: '/privacy/', label: 'Privacy', limit: 4000 },
]

const money = (cents) => `$${(Math.max(0, Number(cents) || 0) / 100).toFixed(2).replace(/\.00$/, '')}`

export const htmlToText = (html) =>
  String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|li|div|tr|section|article|details|summary)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#8209;|&minus;/gi, '-')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()

export const supportBrief = (now = Date.now()) => `Product rules that support replies must follow:
- Free reminders email up to ${FREE_REMINDER_LIMIT} dates. People can save more dates than that. Extra dates stay saved and stay quiet until one is paused or a yearly plan is bought.
- The ${money(REMINDER_PLAN_CENTS)} yearly plan covers ${PAID_REMINDER_LIMIT} dates. The ${money(REMINDER_PLUS_CENTS)} yearly plan covers ${PLUS_REMINDER_LIMIT} dates. Both are a one-time charge for one year, do not renew, and include ${REMINDER_PLAN_CREDITS} credits. Both can text a US or Canadian mobile. Email reminders work in every country.
- A shopper can renew before the year ends. Unused days stay, and the new year is added after the current end date. We do not charge them unless they choose to renew.
- Buying a plan does not turn paused dates back on.
- If a yearly plan ends, texts stop. Email continues for the first ${FREE_REMINDER_LIMIT} dates. The charge for that year stays unless the shopper asks for it back. Do not encourage a refund.
- A second import skips a date that already has the same name, occasion, month, and day. It does not delete dates added later. It can fill in a missing year, email, or phone. A Birthday Reminders year of 0 is kept as a date with no year.
- Creating and previewing a card is free. Confirming a mobile number or email adds 2 credits. Sending one person costs 3 credits. ${holidayPriceNote(now)}
- Credit packs are 10 for $5, 21 for $10, 53 for $25, 108 for $50, and 222 for $100. Credits never expire.
- Revising the cover, or having Genie rewrite the inside message, costs 1 credit. Editing the message yourself is free.
- A printed card mailed by USPS is $5 and uses 10 credits.
- Sign-in is at https://www.card-genie.com/account. There is no password. Plans are at https://www.card-genie.com/reminders/plan. Dates are at https://www.card-genie.com/reminders. Help is at https://www.card-genie.com/faq/.
- If a needed fact is not in these rules, the live pages, or the shopper account, do not invent it.
- Do not say credits were added, given, or granted unless the account facts say that support grant already happened.`

const pageOrigin = (env) => String(env?.PUBLIC_APP_URL || 'https://www.card-genie.com').replace(/\/$/, '')

export const loadPublicSupportPages = async (env, fetchImpl = fetch) => {
  const origin = pageOrigin(env)
  const pages = []
  for (const page of SUPPORT_PAGES) {
    try {
      const response = await fetchImpl(`${origin}${page.path}`, {
        headers: { Accept: 'text/html' },
      })
      if (!response?.ok) continue
      const text = htmlToText(await response.text()).slice(0, page.limit)
      if (text) pages.push({ label: page.label, path: page.path, text })
    } catch {
      // A missing page should not block the draft. The product rules still apply.
    }
  }
  return pages
}

export const formatSupportKnowledge = ({ pages = [], brief = supportBrief() } = {}) => {
  const pageText = pages.length
    ? pages.map((page) => `## ${page.label} (${page.path})\n${page.text}`).join('\n\n')
    : 'The live help pages could not be read for this draft. Use the product rules below.'
  return `${brief}\n\nLive Card Genie pages:\n${pageText}`
}

export const loadSupportKnowledge = async (env, fetchImpl = fetch) => {
  const pages = await loadPublicSupportPages(env, fetchImpl)
  const brief = supportBrief()
  return {
    pages,
    brief,
    text: formatSupportKnowledge({ pages, brief }),
  }
}

const moneyAmounts = (text) =>
  [...String(text || '').matchAll(/\$(\d+(?:\.\d{1,2})?)/g)].map((match) => match[1].replace(/\.00$/, ''))

const counted = (text, noun) =>
  [...String(text || '').matchAll(new RegExp(`\\b(\\d+)\\s+${noun}\\b`, 'gi'))].map((match) => Number(match[1]))

const addMoney = (set, value) => {
  const raw = String(value || '').replace(/[^0-9.]/g, '')
  if (!raw) return
  set.add(raw.replace(/\.00$/, ''))
  const cents = Math.round(Number(raw) * 100)
  if (Number.isFinite(cents)) set.add((cents / 100).toFixed(2).replace(/\.00$/, ''))
}

export const checkDraftFacts = (text, knowledge, facts = {}) => {
  const source = `${knowledge?.text || ''}\n${JSON.stringify(facts)}`
  const allowedMoney = new Set(['0', '1.50', '14'])
  for (const amount of moneyAmounts(source)) addMoney(allowedMoney, amount)
  addMoney(allowedMoney, money(REMINDER_PLAN_CENTS))
  addMoney(allowedMoney, money(REMINDER_PLUS_CENTS))

  const allowedDates = new Set([FREE_REMINDER_LIMIT, PAID_REMINDER_LIMIT, PLUS_REMINDER_LIMIT])
  const allowedCredits = new Set([1, 2, 3, 5, 10, 21, 53, 108, 222])
  for (const count of counted(source, 'dates?')) allowedDates.add(count)
  for (const count of counted(source, 'credits?')) allowedCredits.add(count)
  for (const account of facts.accounts || []) {
    if (Number.isFinite(Number(account.datesSaved))) allowedDates.add(Number(account.datesSaved))
    if (Number.isFinite(Number(account.datesPaused))) allowedDates.add(Number(account.datesPaused))
    if (Number.isFinite(Number(account.credits))) allowedCredits.add(Number(account.credits))
    if (Number.isFinite(Number(account.planLimit))) allowedDates.add(Number(account.planLimit))
    for (const payment of account.payments || []) addMoney(allowedMoney, payment.amount)
  }

  const problems = []
  for (const amount of moneyAmounts(text)) {
    if (!allowedMoney.has(amount) && !allowedMoney.has(Number(amount).toFixed(2).replace(/\.00$/, ''))) {
      problems.push(`$${amount} is not a Card Genie price in the support sources.`)
    }
  }
  for (const count of counted(text, 'dates?')) {
    if (!allowedDates.has(count)) problems.push(`${count} dates is not a Card Genie reminder limit or this shopper's saved-date count.`)
  }
  for (const count of counted(text, 'credits?')) {
    if (!allowedCredits.has(count)) problems.push(`${count} credits is not a Card Genie credit amount in the support sources.`)
  }
  const claimedGrant = claimedCreditGrant(text)
  const granted = Number(facts.supportCreditsGranted) || 0
  if (claimedGrant && claimedGrant !== granted) {
    problems.push(`The draft says ${claimedGrant} credits were added, but that grant is not on this note.`)
  }
  return { ok: problems.length === 0, problems }
}

export const claimedCreditGrant = (text) => {
  const source = String(text || '')
  const patterns = [
    /\b(?:i(?:'ve| have)|we(?:'ve| have)|i|we)\s+(?:just\s+)?(?:added|gave|granted)\s+(\d+)\s+(?:extra\s+)?credits?\b/i,
    /\b(\d+)\s+(?:extra\s+)?credits?\s+(?:have been|were|was)\s+added\b/i,
    /\badded\s+(\d+)\s+(?:extra\s+)?credits?\s+to\s+(?:your|the)\s+account\b/i,
  ]
  for (const pattern of patterns) {
    const match = source.match(pattern)
    if (match) return Number(match[1]) || 0
  }
  return 0
}
