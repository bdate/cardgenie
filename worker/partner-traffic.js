// Birthday Reminders visits and the steps that follow. No names, emails, or card text.
const EVENTS = new Set(['view', 'card_start', 'account_created', 'purchase'])
const PARTNERS = new Set(['brem', 'reminder'])

const pacificDay = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

export const ensurePartnerEvents = async (db) => {
  await db.prepare(`CREATE TABLE IF NOT EXISTS partner_events (
    id TEXT PRIMARY KEY,
    partner TEXT NOT NULL,
    visitor TEXT NOT NULL,
    event TEXT NOT NULL,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`).run()
}

export const recordPartnerEvent = async (env, { partner = 'brem', visitor, event, amountCents = 0, eventId } = {}) => {
  if (!env?.ACCOUNT_DB || !PARTNERS.has(partner) || !EVENTS.has(event)) return false
  const person = String(visitor || '').trim().toLowerCase()
  if (!/^[a-z0-9-]{8,80}$/.test(person)) return false
  await ensurePartnerEvents(env.ACCOUNT_DB)
  const now = new Date()
  const id = eventId || `${partner}:${person}:${event}:${pacificDay(now)}`
  await env.ACCOUNT_DB.prepare(
    `INSERT OR IGNORE INTO partner_events (id, partner, visitor, event, amount_cents, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, partner, person, event, Math.max(0, Math.floor(Number(amountCents) || 0)), now.toISOString())
    .run()
  return true
}
