// Count shoppers who opened Stripe Checkout and never completed a purchase.
import Stripe from 'stripe'

const TIME_ZONE = 'America/Los_Angeles'
const ADMIN_PHONES = new Set(['+19259637453', '+19254511586'])
const TEST_PHONE_PREFIX = '+19255551234'
const stripeApiVersion = '2026-08-26.dahlia'

const pacificDay = (unixSeconds) =>
  new Date(Number(unixSeconds) * 1000).toLocaleDateString('en-CA', { timeZone: TIME_ZONE })

const personKey = (session) =>
  String(session?.client_reference_id || session?.metadata?.userId || session?.customer_details?.email || session?.customer_email || session?.id || '').trim()

export const isInternalCheckout = (session, user) => {
  const phone = String(user?.phone_e164 || '')
  const email = String(user?.email || session?.customer_details?.email || session?.customer_email || '').toLowerCase()
  const ref = String(session?.client_reference_id || '')
  if (ADMIN_PHONES.has(phone) || phone.startsWith(TEST_PHONE_PREFIX)) return true
  if (email.endsWith('@gcuniverse.com') || ref.startsWith('qa-price-')) return true
  if (String(session?.cancel_url || '').includes('localhost')) return true
  return false
}

export const summarizeCheckoutAbandon = (sessions, usersById = {}, range = null) => {
  const paid = new Set()
  const started = new Map()
  for (const session of sessions || []) {
    const key = personKey(session)
    if (!key) continue
    const user = usersById[key] || null
    if (isInternalCheckout(session, user)) continue
    if (session.status === 'complete' && session.payment_status === 'paid') paid.add(key)
    const day = pacificDay(session.created)
    if (range?.startDay && day < range.startDay) continue
    if (range?.endDay && day > range.endDay) continue
    const current = started.get(key) || { open: false }
    if (session.status === 'open' && session.payment_status !== 'paid') current.open = true
    started.set(key, current)
  }
  let unpaid = 0
  let open = 0
  let left = 0
  for (const [key, info] of started) {
    if (paid.has(key)) continue
    unpaid += 1
    if (info.open) open += 1
    else left += 1
  }
  return {
    started: started.size,
    paid: [...started.keys()].filter((key) => paid.has(key)).length,
    unpaid,
    open,
    left,
  }
}

const checkoutStripe = (env) => {
  const secretKey = String(env.STRIPE_SECRET_KEY || '').trim()
  if (!secretKey) return null
  return new Stripe(secretKey, {
    apiVersion: stripeApiVersion,
    httpClient: Stripe.createFetchHttpClient(),
  })
}

export const listCheckoutSessions = async (stripe) => {
  const sessions = []
  let startingAfter
  for (;;) {
    const page = await stripe.checkout.sessions.list({
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    })
    sessions.push(...(page.data || []))
    if (!page.has_more || !page.data?.length) break
    startingAfter = page.data[page.data.length - 1].id
  }
  return sessions
}

const loadCheckoutUsers = async (env, sessions) => {
  const ids = [...new Set(sessions.map(personKey).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))]
  const usersById = {}
  if (!env.ACCOUNT_DB || !ids.length) return usersById
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40)
    const placeholders = chunk.map(() => '?').join(', ')
    const rows = await env.ACCOUNT_DB.prepare(
      `SELECT id, phone_e164, email FROM users WHERE id IN (${placeholders})`,
    ).bind(...chunk).all()
    for (const row of rows.results || []) usersById[row.id] = row
  }
  return usersById
}

export const loadCheckoutAbandon = async (env, ranges = {}) => {
  const stripe = checkoutStripe(env)
  if (!stripe) return null
  const sessions = await listCheckoutSessions(stripe)
  const usersById = await loadCheckoutUsers(env, sessions)
  return {
    totals: summarizeCheckoutAbandon(sessions, usersById),
    period: ranges.period ? summarizeCheckoutAbandon(sessions, usersById, ranges.period) : null,
    today: ranges.today ? summarizeCheckoutAbandon(sessions, usersById, ranges.today) : null,
  }
}
