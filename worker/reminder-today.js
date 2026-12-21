import { isAdminPhone, pacificDayKeyFromDate, TEST_LOGIN_PHONE } from './account-db.js'
import { birthdayAge, buildReminderEmail, reminderWhen } from './reminder-email.js'
import { planIsActive } from './reminder-dates.js'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const allRows = async (db, sql, params = []) => {
  const result = await db.prepare(sql).bind(...params).all()
  return result?.results || []
}

/** UTC start (inclusive) and end (exclusive) of a Pacific calendar day. */
export const pacificDayBounds = (dayKey) => {
  const [year, month, day] = String(dayKey).split('-').map((part) => Number(part))
  const offsetMinutes = (hour) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      timeZoneName: 'shortOffset',
      hour: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(new Date(Date.UTC(year, month - 1, day, hour, 0, 0)))
    const name = parts.find((part) => part.type === 'timeZoneName')?.value || 'GMT-8'
    const match = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
    if (!match) return -480
    const sign = match[1] === '-' ? -1 : 1
    return sign * (Number(match[2]) * 60 + Number(match[3] || 0))
  }
  const start = new Date(Date.UTC(year, month - 1, day, 0, 0, 0) - offsetMinutes(12) * 60 * 1000)
  const nextKey = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10)
  const [ny, nm, nd] = nextKey.split('-').map((part) => Number(part))
  const endProbe = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    timeZoneName: 'shortOffset',
  }).formatToParts(new Date(start.getTime() + 20 * 60 * 60 * 1000))
  const endName = endProbe.find((part) => part.type === 'timeZoneName')?.value || 'GMT-8'
  const endMatch = endName.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
  const endSign = endMatch?.[1] === '-' ? -1 : 1
  const endOffset = endMatch ? endSign * (Number(endMatch[2]) * 60 + Number(endMatch[3] || 0)) : -480
  const end = new Date(Date.UTC(ny, nm - 1, nd, 0, 0, 0) - endOffset * 60 * 1000)
  return { start: start.toISOString(), end: end.toISOString() }
}

const pacificClock = (iso) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))

const pacificDate = (iso) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'long',
    day: 'numeric',
  }).format(new Date(iso))

const monthDay = (month, day) => {
  const label = MONTHS[Number(month) - 1] || ''
  return label && day ? `${label} ${Number(day)}` : ''
}

const claimParts = (id) => {
  const match = String(id || '').match(/:(\d{4})-(\d{1,2})-(\d{1,2}):(\d+):(email|text)$/)
  if (!match) return { eventYear: 0, offset: null, channel: '' }
  return {
    eventYear: Number(match[1]),
    offset: Number(match[4]),
    channel: match[5],
  }
}

const skippedPhone = (phone) => {
  const value = String(phone || '')
  return isAdminPhone(value) || value === TEST_LOGIN_PHONE || value.startsWith(`${TEST_LOGIN_PHONE}#`)
}

const planLabel = (row, now) => {
  if (!planIsActive(row.plan_until, now)) return 'Free plan'
  return Number(row.plan_limit) === 500 ? '500-date plan' : '100-date plan'
}

const sameName = (left, right) => String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase()

export const listTodayReminderEmails = async (db, now = new Date()) => {
  const day = pacificDayKeyFromDate(now)
  const bounds = pacificDayBounds(day)
  const rows = await allRows(
    db,
    `SELECT s.id, s.user_id, s.reminder_id, s.channel, s.created_at,
            r.name, r.occasion, r.month, r.day, r.year, r.contact_email, r.contact_phone,
            u.email AS account_email, u.phone_e164, u.preferred_name, u.credit_balance,
            rs.notify_email, rs.plan_until, rs.plan_limit
     FROM reminder_sends s
     LEFT JOIN reminders r ON r.id = s.reminder_id
     LEFT JOIN users u ON u.id = s.user_id
     LEFT JOIN reminder_settings rs ON rs.user_id = s.user_id
     WHERE s.created_at >= ? AND s.created_at < ?
     ORDER BY s.created_at ASC`,
    [bounds.start, bounds.end],
  )
  const shopperRows = rows.filter((row) => !skippedPhone(row.phone_e164))
  const userIds = [...new Set(shopperRows.map((row) => row.user_id).filter(Boolean))]
  let cards = []
  if (userIds.length) {
    try {
      const marks = userIds.map(() => '?').join(', ')
      const since = new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000).toISOString()
      cards = await allRows(
        db,
        `SELECT c.user_id, c.recipient_name, c.created_at, c.status,
                (SELECT COUNT(*) FROM deliveries d
                  WHERE d.card_id = c.id AND d.status = 'sent' AND COALESCE(d.is_sender_copy, 0) = 0) AS sent
         FROM cards c
         WHERE c.user_id IN (${marks}) AND c.created_at >= ?`,
        [...userIds, since],
      )
    } catch {
      cards = []
    }
  }

  const texts = shopperRows.filter((row) => row.channel === 'text')
  const emails = shopperRows.filter((row) => row.channel === 'email')
  const textByReminder = new Map(texts.map((row) => [`${row.user_id}:${row.reminder_id}`, row]))
  const items = emails.map((row) => {
    const claim = claimParts(row.id)
    const reminder = {
      name: row.name || 'Someone',
      occasion: row.occasion || 'reminder',
      month: row.month,
      day: row.day,
      year: row.year,
    }
    const mail = buildReminderEmail({
      reminder,
      offset: claim.offset ?? 0,
      eventYear: claim.eventYear || now.getUTCFullYear(),
      link: 'https://www.card-genie.com/',
      stop: '',
      planCredits: planIsActive(row.plan_until, now.getTime()),
    })
    const preview = String(mail.text || '').split('\n').find((line) => /Make .+ a custom/.test(line)) || mail.subject
    const when = claim.offset == null ? '' : reminderWhen(claim.offset)
    const age = birthdayAge(reminder, claim.eventYear || now.getUTCFullYear())
    const card = cards
      .filter((item) => item.user_id === row.user_id && sameName(item.recipient_name, row.name))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
    const text = textByReminder.get(`${row.user_id}:${row.reminder_id}`)
    const facts = []
    if (when) facts.push(when === 'today' ? 'The date is today' : when === 'tomorrow' ? 'The date is tomorrow' : `The date is ${when}`)
    const date = monthDay(row.month, row.day)
    if (date) facts.push(age ? `${date}, turning ${age}` : date)
    facts.push(planLabel(row, now.getTime()))
    const credits = Number(row.credit_balance)
    if (Number.isFinite(credits)) facts.push(`${credits} credit${credits === 1 ? '' : 's'}`)
    if (row.contact_email) facts.push('An email is saved for this person')
    if (row.contact_phone) facts.push('A phone number is saved for this person')
    if (text) facts.push(`A text also went out at ${pacificClock(text.created_at)}`)
    if (card) {
      const sent = Number(card.sent) > 0 || card.status === 'sent'
      facts.push(sent ? `A card was sent ${pacificDate(card.created_at)}` : `A card was started ${pacificDate(card.created_at)}`)
    }
    return {
      id: row.id,
      sentAt: row.created_at,
      sentLabel: pacificClock(row.created_at),
      to: row.notify_email || row.account_email || '',
      accountName: String(row.preferred_name || '').trim(),
      phone: row.phone_e164 || '',
      subject: mail.subject,
      preview,
      images: (mail.samples || []).map((sample) => ({ src: sample.src, alt: sample.alt })),
      name: reminder.name,
      occasion: reminder.occasion,
      when,
      facts,
      cardSent: Boolean(card && (Number(card.sent) > 0 || card.status === 'sent')),
      hasCardEmail: Boolean(row.contact_email),
    }
  })

  const countWhen = (word) => items.filter((item) => item.when === word).length
  return {
    day,
    timezone: 'America/Los_Angeles',
    emails: items.length,
    texts: texts.length,
    accounts: new Set(items.map((item) => item.to || item.phone).filter(Boolean)).size,
    aboutToday: countWhen('today'),
    aboutTomorrow: countWhen('tomorrow'),
    aboutLater: items.filter((item) => item.when && item.when !== 'today' && item.when !== 'tomorrow').length,
    withCardEmail: items.filter((item) => item.hasCardEmail).length,
    cardAlreadySent: items.filter((item) => item.cardSent).length,
    items,
  }
}
