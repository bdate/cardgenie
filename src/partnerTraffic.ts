import { isBremVisit, isReminderVisit } from './trafficAttribution'

const sent = new Set<string>()
const apiBase = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? 'https://api.card-genie.com' : '')).replace(/\/$/, '')

const visitorId = (storageKey: string) => {
  try {
    const existing = localStorage.getItem(storageKey) || ''
    if (/^[a-f0-9]{32}$/.test(existing)) return existing
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    localStorage.setItem(storageKey, id)
    return id
  } catch {
    return ''
  }
}

const trackPartner = (partner: 'brem' | 'reminder', event: 'view' | 'card_start' | 'account_created') => {
  const onVisit = partner === 'brem' ? isBremVisit() : isReminderVisit()
  if (event !== 'account_created' && !onVisit) return
  const visitor = visitorId(partner === 'brem' ? 'cardGenieBremVisitor' : 'cardGenieReminderVisitor')
  if (!visitor) return
  const key = `${partner}:${visitor}:${event}`
  if (sent.has(key)) return
  sent.add(key)
  void fetch(`${apiBase}/api/partner-events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ partner, visitor, event }),
    keepalive: true,
  })
    .then((response) => {
      if (!response.ok) sent.delete(key)
    })
    .catch(() => sent.delete(key))
}

/** Records one Birthday Reminders visit or step. A person counts once per event per day. */
export const trackBrem = (event: 'view' | 'card_start' | 'account_created') => trackPartner('brem', event)

/** Records one visit or step that started from a reminder. A person counts once per event per day. */
export const trackReminder = (event: 'view' | 'card_start' | 'account_created') => trackPartner('reminder', event)
