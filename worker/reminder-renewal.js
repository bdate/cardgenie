import { isAdminPhone } from './account-db.js'
import { planIsActive, resolveReminderZone } from './reminder-dates.js'

const DAY_MS = 24 * 60 * 60 * 1000
const PLAN_PAGE = 'https://www.card-genie.com/reminders/plan'
const AFTER_EXPIRY_DAYS = 30

export const RENEWAL_SENT_PREFIX = 'plan-renewal:'
export const RENEWAL_TEXT_PREFIX = 'plan-renewal-text:'

const zoneOrPacific = (timeZone) => resolveReminderZone(timeZone) || 'America/Los_Angeles'

export const zonedDayKey = (value, timeZone) => {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zoneOrPacific(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

const dayNumber = (key) => {
  const [year, month, day] = String(key || '').split('-').map(Number)
  if (!year || !month || !day) return null
  return Date.UTC(year, month - 1, day) / DAY_MS
}

export const daysUntilPlanEnd = (planUntil, now = new Date(), timeZone) => {
  const end = dayNumber(zonedDayKey(planUntil, timeZone))
  const today = dayNumber(zonedDayKey(now, timeZone))
  if (end == null || today == null) return null
  return end - today
}

export const planEndLabel = (planUntil, timeZone) => {
  const date = new Date(planUntil)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zoneOrPacific(timeZone),
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

export const moneyLabel = (cents) => {
  const amount = Math.max(0, Number(cents) || 0) / 100
  return `$${amount.toFixed(2).replace(/\.00$/, '')}`
}

export const monthsAgoLabel = (paidAt, now = new Date(), timeZone) => {
  const paid = zonedDayKey(paidAt, timeZone)
  const today = zonedDayKey(now, timeZone)
  if (!paid || !today) return ''
  const [paidYear, paidMonth, paidDay] = paid.split('-').map(Number)
  const [nowYear, nowMonth, nowDay] = today.split('-').map(Number)
  let months = (nowYear - paidYear) * 12 + (nowMonth - paidMonth)
  if (nowDay < paidDay) months -= 1
  if (months <= 0) return 'less than a month ago'
  if (months === 1) return '1 month ago'
  return `${months} months ago`
}

export const reminderCountLine = ({ saved = 0, on = 0 } = {}) => {
  const total = Math.max(0, Number(saved) || 0)
  const active = Math.max(0, Number(on) || 0)
  if (total === 0) return 'You have no dates saved yet.'
  if (total === 1) return active ? 'You have 1 date saved, and it is set to remind you.' : 'You have 1 date saved.'
  if (active === total) return `You have ${total} dates saved, and all of them are set to remind you.`
  return `You have ${total} dates saved. ${active} of them ${active === 1 ? 'is' : 'are'} set to remind you.`
}

export const lastPaymentParts = (payment, now = new Date(), timeZone) => {
  const paidAt = payment?.paidAt || payment?.paid_at || payment?.createdAt || payment?.created_at || ''
  const cents = Number(payment?.amountCents ?? payment?.amount_cents)
  if (!paidAt || !Number.isFinite(cents) || cents <= 0) return null
  const date = planEndLabel(paidAt, timeZone)
  const ago = monthsAgoLabel(paidAt, now, timeZone)
  if (!date || !ago) return null
  return { amount: moneyLabel(cents), date, ago }
}

export const lastPaymentLine = (payment, now = new Date(), timeZone) => {
  const parts = lastPaymentParts(payment, now, timeZone)
  if (!parts) return ''
  return `You last paid ${parts.amount} for this plan on ${parts.date}. That was ${parts.ago}.`
}

export const planGoodUntilLabel = (planUntil, timeZone) => {
  const date = new Date(planUntil)
  if (Number.isNaN(date.getTime())) return ''
  date.setUTCFullYear(date.getUTCFullYear() + 1)
  return planEndLabel(date, timeZone)
}

export const planCoverLine = (planLimit, expired = false) => {
  if (expired) return 'Email now covers 25 dates. Extra dates stay saved and quiet until you renew.'
  return Number(planLimit) === 500 ? 'This plan covers 500 dates.' : 'This plan covers 100 dates.'
}

const asDate = (now) => (now instanceof Date ? now : new Date(now))

export const renewalDetails = ({ reminders = [], settings = {}, payment = null, now = new Date() } = {}) => {
  const saved = reminders.length
  const on = reminders.filter((row) => !row.paused).length
  const expired = settings.planUntil ? !planIsActive(settings.planUntil, asDate(now).getTime()) : false
  return {
    saved,
    on,
    planLimit: Number(settings.planLimit) === 500 ? 500 : 100,
    expired,
    countLine: reminderCountLine({ saved, on }),
    coverLine: planCoverLine(settings.planLimit, expired),
    paymentLine: lastPaymentLine(payment, now, settings.timeZone),
    payment: lastPaymentParts(payment, now, settings.timeZone),
  }
}

export const localHour = (now, timeZone) =>
  Number(new Intl.DateTimeFormat('en-US', {
    timeZone: zoneOrPacific(timeZone),
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(now instanceof Date ? now : new Date(now)))

export const isRenewalNoticeHour = (now, timeZone) => {
  const hour = localHour(now, timeZone)
  return hour >= 9 && hour < 18
}

export const reminderRenewalNote = (settings, now = new Date(), details = null) => {
  if (!settings?.planUntil) return null
  const when = asDate(now)
  const days = daysUntilPlanEnd(settings.planUntil, when, settings.timeZone)
  if (days == null) return null
  const expired = !planIsActive(settings.planUntil, when.getTime())
  if (expired && days < -AFTER_EXPIRY_DAYS) return null
  if (!expired && days > 30) return null
  const date = planEndLabel(settings.planUntil, settings.timeZone)
  if (!date) return null
  const extra = [details?.paymentLine, details?.countLine].filter(Boolean).join(' ')
  if (expired || days <= 3) {
    const lead = expired
      ? `Your yearly plan ended on ${date}. It did not renew on its own.`
      : days === 0
        ? `Your yearly plan ends today, ${date}. It does not renew on its own.`
        : `Your yearly plan ends in ${days} day${days === 1 ? '' : 's'}, on ${date}. It does not renew on its own.`
    const close = expired
      ? 'Renew to turn the extra dates back on.'
      : 'Renew to keep reminders for every date.'
    return { tone: 'urgent', text: [lead, extra, close].filter(Boolean).join(' '), href: PLAN_PAGE }
  }
  if (days <= 13) {
    return {
      tone: 'soon',
      text: [`Your yearly plan ends on ${date}.`, extra, 'Renew if you want reminders for every date. It does not renew on its own.'].filter(Boolean).join(' '),
      href: PLAN_PAGE,
    }
  }
  return {
    tone: 'quiet',
    text: [`Your yearly plan ends on ${date}.`, extra, 'It does not renew on its own.'].filter(Boolean).join(' '),
    href: PLAN_PAGE,
  }
}

export const renewalNoticeKind = (settings, now = new Date()) => {
  if (!settings?.planUntil) return ''
  const days = daysUntilPlanEnd(settings.planUntil, asDate(now), settings.timeZone)
  if (days == null) return ''
  if (days < 0 && days >= -7) return 'after'
  if (days === 0) return 'dayOf'
  if (days > 0 && days <= 7) return 'before7'
  if (days > 7 && days <= 14) return 'before14'
  return ''
}

export const renewalState = (settings, now = new Date(), details = null) => {
  if (!settings?.planUntil) return null
  const when = asDate(now)
  const daysLeft = daysUntilPlanEnd(settings.planUntil, when, settings.timeZone)
  if (daysLeft == null) return null
  const expired = !planIsActive(settings.planUntil, when.getTime())
  return {
    endsAt: settings.planUntil,
    endsOn: planEndLabel(settings.planUntil, settings.timeZone),
    daysLeft,
    expired,
    showBanner: daysLeft <= 30 && daysLeft >= -AFTER_EXPIRY_DAYS,
    canRenewEarly: !expired,
    saved: details?.saved ?? null,
    on: details?.on ?? null,
    countLine: details?.countLine || '',
    coverLine: details?.coverLine || '',
    paymentLine: details?.paymentLine || '',
    paymentAmount: details?.payment?.amount || '',
    paymentOn: details?.payment?.date || '',
    paymentAgo: details?.payment?.ago || '',
    planLimit: details?.planLimit || (Number(settings.planLimit) === 500 ? 500 : 100),
    priceLabel: (details?.planLimit || settings.planLimit) === 500 ? '$24' : '$10',
    goodUntil: expired ? '' : planGoodUntilLabel(settings.planUntil, settings.timeZone),
  }
}

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || ''

export const buildRenewalEmail = ({ kind, name, endsOn, planLimit, details = null }) => {
  const greeting = firstName(name) ? `Hi ${firstName(name)},` : 'Hi,'
  const dates = Number(planLimit) === 500 ? '500 dates' : '100 dates'
  const price = Number(planLimit) === 500 ? '$24' : '$10'
  const keep = `Keep my reminders: ${PLAN_PAGE}`
  const noCharge = 'This plan does not renew on its own. We will not charge you unless you choose to renew.'
  const early = `If you renew now, the days left on this year stay. The new year is added after ${endsOn}.`
  const saved = 'Every date stays saved either way.'
  const personal = [details?.paymentLine, details?.countLine, details?.coverLine].filter(Boolean)
  let subject = `Your yearly plan ends on ${endsOn}`
  let lines = []
  if (kind === 'before14') {
    lines = [
      greeting,
      '',
      `Your Card Genie yearly plan ends on ${endsOn}.`,
      ...personal,
      noCharge,
      early,
      '',
      keep,
      '',
      saved,
    ]
  } else if (kind === 'before7') {
    subject = `Your yearly plan ends in a week`
    lines = [
      greeting,
      '',
      `Your Card Genie yearly plan ends on ${endsOn}.`,
      ...personal,
      `Renew if you want reminders for ${dates}.`,
      noCharge,
      early,
      '',
      keep,
      '',
      saved,
    ]
  } else if (kind === 'dayOf') {
    subject = 'Your yearly plan ends today'
    lines = [
      greeting,
      '',
      `Your Card Genie yearly plan ends today, ${endsOn}.`,
      ...personal,
      `Renew to keep reminders for ${dates}.`,
      noCharge,
      '',
      keep,
      '',
      saved,
    ]
  } else {
    subject = 'Your yearly plan has ended'
    lines = [
      greeting,
      '',
      `Your Card Genie yearly plan ended on ${endsOn}.`,
      ...personal,
      'It did not renew. Texts are off.',
      `Renew for ${price} to turn the extra dates back on. We will not charge you unless you choose to renew.`,
      '',
      keep,
    ]
  }
  const text = lines.join('\n')
  const html = `<div style="font-family:Arial,sans-serif;color:#24312b;line-height:1.5;font-size:16px;">${
    lines.map((line) => (line ? `<p style="margin:0 0 12px;">${line.replace(PLAN_PAGE, `<a href="${PLAN_PAGE}">${PLAN_PAGE}</a>`)}</p>` : '')).join('')
  }</div>`
  return { subject, text, html, fromName: 'Card Genie' }
}

export const buildRenewalText = ({ endsOn, details = null }) => {
  const saved = Number(details?.saved)
  const count = Number.isFinite(saved) && saved > 0 ? ` for ${saved} date${saved === 1 ? '' : 's'}` : ''
  const paid = details?.paymentLine ? ` ${details.paymentLine}` : ''
  return `Card Genie: your yearly plan${count} ends on ${endsOn}.${paid} It does not renew on its own. Renew: ${PLAN_PAGE}`
}

export const renewalEmailKey = (userId, planUntil, kind) =>
  `${RENEWAL_SENT_PREFIX}${userId}:${planUntil}:${kind}`

export const renewalTextKey = (userId, planUntil) =>
  `${RENEWAL_TEXT_PREFIX}${userId}:${planUntil}`

export const shouldSkipRenewalAccount = (row) => {
  const phone = String(row?.phone_e164 || '')
  return isAdminPhone(phone) || phone === '+19255551234' || String(row?.status || 'active') !== 'active'
}
