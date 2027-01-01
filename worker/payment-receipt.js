const money = (cents) => `$${(Math.max(0, Number(cents) || 0) / 100).toFixed(2)}`

const longDate = (value) => {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' })
}

const shortDate = (value) => {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric', timeZone: 'America/Los_Angeles' })
}

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const reminderLines = ({ saved = 0, on = 0, limit = 25, planActive = false } = {}) => {
  if (!saved) return []
  const waiting = Math.max(0, saved - on)
  const lines = [
    saved === 1 ? 'You have 1 date saved.' : `You have ${saved} dates saved.`,
    on === 1 ? '1 of those dates will get reminders.' : `${on} of those dates will get reminders.`,
  ]
  if (waiting === 0) {
    lines.push('You will receive reminders for all of your saved dates.')
  } else if (on >= limit) {
    lines.push(
      waiting === 1
        ? '1 saved date is paused, so it will not get reminders. You can turn it on from your reminders page.'
        : `${waiting} saved dates are paused, so they will not get reminders. You can turn them on from your reminders page.`,
    )
  } else {
    lines.push(
      waiting === 1
        ? '1 saved date is off. You can turn it on from your reminders page.'
        : `${waiting} saved dates are off. You can turn them on from your reminders page.`,
    )
  }
  if (planActive) lines.push(`This plan covers ${limit} dates.`)
  else lines.push('The free plan covers 25 dates.')
  return lines
}

export const buildPaymentReceiptCopy = ({
  kind = 'credits',
  amountCents = 0,
  paidAt = new Date(),
  creditsAdded = 0,
  creditBalance = 0,
  planLimit = 0,
  planUntil = '',
  renewing = false,
  upgrade = false,
  reminders = null,
  remindersUrl = 'https://www.card-genie.com/reminders',
} = {}) => {
  const paidOn = longDate(paidAt)
  const amount = money(amountCents)
  const until = planUntil ? longDate(planUntil) : ''
  const what = []

  if (kind === 'reminder_plan') {
    if (upgrade) {
      what.push(`This payment raised your yearly reminder plan to ${planLimit || 500} dates.`)
      if (until) what.push(`The plan end date stays ${until}.`)
    } else if (renewing) {
      what.push(`This payment added another year to your yearly reminder plan for ${planLimit || 100} dates.`)
      if (until) what.push(`Your plan is now good through ${until}.`)
      what.push('The unused days from the earlier year stayed on the plan.')
    } else {
      what.push(`This payment started your yearly reminder plan for ${planLimit || 100} dates.`)
      if (until) what.push(`Your plan is good through ${until}.`)
    }
    what.push('This is a one-time charge. It does not renew on its own, and we will not charge you again unless you choose to renew.')
    if (creditsAdded) what.push(`It also added ${creditsAdded} credits for sending a card.`)
  } else {
    what.push(`This payment added ${creditsAdded} credits for sending a card.`)
  }

  if (creditBalance || creditBalance === 0) {
    what.push(creditBalance === 1 ? 'You now have 1 credit.' : `You now have ${creditBalance} credits.`)
  }

  const reminder = reminderLines(reminders || {})
  const expires = planUntil ? shortDate(planUntil) : ''
  const subjectBase = kind === 'reminder_plan'
    ? `Your Card Genie receipt for the yearly reminder plan`
    : `Your Card Genie receipt for ${creditsAdded} credits`
  const subject = expires ? `${subjectBase} - expires ${expires}` : subjectBase

  const text = [
    'Thank you for your payment.',
    '',
    `Amount paid: ${amount}`,
    paidOn ? `Date: ${paidOn}` : null,
    '',
    ...what,
    reminder.length ? '' : null,
    ...reminder,
    reminder.length ? '' : null,
    reminder.length ? `Your reminders: ${remindersUrl}` : null,
    '',
    'Card Genie by GreetingCardUniverse.com',
    '154 East Prospect Avenue, Suite B · Danville, CA 94526',
  ].filter((line) => line !== null).join('\n')

  const htmlParts = [
    '<p>Thank you for your payment.</p>',
    `<p><strong>Amount paid:</strong> ${escapeHtml(amount)}<br>${paidOn ? `<strong>Date:</strong> ${escapeHtml(paidOn)}` : ''}</p>`,
    ...what.map((line) => `<p>${escapeHtml(line)}</p>`),
    ...reminder.map((line) => `<p>${escapeHtml(line)}</p>`),
    reminder.length ? `<p><a href="${escapeHtml(remindersUrl)}">Open your reminders</a></p>` : '',
    '<p style="color:#68756b;font-size:13px;">Card Genie by GreetingCardUniverse.com<br>154 East Prospect Avenue, Suite B · Danville, CA 94526</p>',
  ]

  return {
    subject,
    text,
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#24312b;">${htmlParts.join('')}</div>`,
  }
}
