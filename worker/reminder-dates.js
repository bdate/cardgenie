export const FREE_REMINDER_LIMIT = 25
export const PAID_REMINDER_LIMIT = 100
export const PLUS_REMINDER_LIMIT = 500
export const REMINDER_PLAN_CENTS = 1000
export const REMINDER_PLUS_CENTS = 2400
export const REMINDER_PLAN_CREDITS = 5
export const REMINDER_PLANS = {
  100: { id: '100', cents: REMINDER_PLAN_CENTS, limit: PAID_REMINDER_LIMIT, credits: REMINDER_PLAN_CREDITS },
  500: { id: '500', cents: REMINDER_PLUS_CENTS, limit: PLUS_REMINDER_LIMIT, credits: REMINDER_PLAN_CREDITS },
}
export const REMINDER_ZONES = {
  'America/Los_Angeles': 'Pacific',
  'America/Denver': 'Mountain',
  'America/Chicago': 'Central',
  'America/New_York': 'Eastern',
}
export const TEXT_HOURS = [9, 13, 17]
const EMAIL_HOUR = 8
const monthLengths = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

export const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

export const isRealMonthDay = (month, day) =>
  month >= 1 && month <= 12 && day >= 1 && day <= monthLengths[month]

export const planIsActive = (planUntil, now = Date.now()) => {
  const time = Date.parse(String(planUntil || ''))
  return Number.isFinite(time) && time > now
}

export const reminderPlanById = (id) => REMINDER_PLANS[String(id || '')] || null

export const storageLimit = (planUntil, planLimit, now) => {
  if (!planIsActive(planUntil, now)) return FREE_REMINDER_LIMIT
  return Number(planLimit) === PLUS_REMINDER_LIMIT ? PLUS_REMINDER_LIMIT : PAID_REMINDER_LIMIT
}

export const textLeadOffset = (settings) => {
  const lead = Number(settings?.textLead)
  return lead === 0 || lead === 7 ? lead : 1
}

export const zonedParts = (now, timeZone) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour) }
}

export const addDays = (year, month, day, days) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() + days)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

/** Month/day values that should remind today for this many days of lead. Includes Feb 29 on Feb 28 in a common year. */
export const monthDaysDue = (today, offset) => {
  const event = addDays(today.year, today.month, today.day, offset)
  const keys = [{ month: event.month, day: event.day, eventYear: event.year }]
  if (!isLeapYear(event.year) && event.month === 2 && event.day === 28) {
    keys.push({ month: 2, day: 29, eventYear: event.year })
  }
  return keys
}

export const sendingIds = (reminders, limit) => {
  const ids = reminders
    .filter((reminder) => !reminder.paused)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)))
    .slice(0, limit)
    .map((reminder) => reminder.id)
  return new Set(ids)
}

export const reminderPhrase = (reminder, offset, eventYear) => {
  const name = reminder.name
  const when = offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : `in ${offset} days`
  const occasion = String(reminder.occasion || 'reminder')
  if (/^birthday$/i.test(occasion) && reminder.year) {
    const age = eventYear - Number(reminder.year)
    if (age >= 1 && age <= 110) return `${name} turns ${age} ${when}`
  }
  return `${name}'s ${occasion.toLowerCase()} is ${when}`
}

export const enabledOffsets = (settings) => {
  const offsets = []
  if (settings.leadDayOf) offsets.push(0)
  if (settings.leadDayBefore) offsets.push(1)
  if (settings.leadWeekBefore) offsets.push(7)
  return offsets
}

export const zoneWindows = (now) =>
  Object.keys(REMINDER_ZONES).flatMap((timeZone) => {
    const today = zonedParts(now, timeZone)
    const windows = []
    if (today.hour === EMAIL_HOUR || today.hour === EMAIL_HOUR + 1) windows.push({ timeZone, today, channel: 'email' })
    if (TEXT_HOURS.includes(today.hour) || TEXT_HOURS.includes(today.hour - 1)) windows.push({ timeZone, today, channel: 'text' })
    return windows
  })
