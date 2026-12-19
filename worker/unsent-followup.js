const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export const UNSENT_FOLLOWUP_MIN_AGE_MS = 20 * HOUR
export const UNSENT_FOLLOWUP_MAX_AGE_MS = 4 * DAY
export const UNSENT_FOLLOWUP_SENT_PREFIX = 'unsent-followup:sent:'
export const UNSENT_FOLLOWUP_OPTOUT_PREFIX = 'unsent-followup:optout:'
export const UNSENT_FOLLOWUP_BATCH = 20

const ADMIN_PHONES = new Set(['+19259637453', '+19254511586', '+19255551234'])

export const isUnsentFollowUpHour = (date = new Date()) => {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(date))
  return hour >= 9 && hour < 18
}

export const shopperFollowUpContact = (user = {}, notifyEmail = '') => {
  const phone = String(user.phone_e164 || user.phone || '').trim()
  const emailFromPhone = phone.startsWith('email:') ? phone.slice('email:'.length).trim() : ''
  const email = String(user.email || '').trim() || emailFromPhone || String(notifyEmail || '').trim()
  const textPhone = phone.startsWith('+') && !ADMIN_PHONES.has(phone) ? phone : ''
  return { email, phone: textPhone }
}

export const unsentFollowUpWindow = (now = Date.now()) => ({
  newest: new Date(now - UNSENT_FOLLOWUP_MIN_AGE_MS).toISOString(),
  oldest: new Date(now - UNSENT_FOLLOWUP_MAX_AGE_MS).toISOString(),
})

export const buildUnsentFollowUpCopy = ({ name, recipientName, cardUrl, optOutUrl }) => {
  const firstName = String(name || '').trim().split(/\s+/)[0] || ''
  const recipient = String(recipientName || '').trim() || 'them'
  const greeting = firstName ? `Hi ${firstName},` : 'Hi there,'
  const subject = recipient === 'them' ? 'Your card is still here' : `Your card for ${recipient} is still here`
  const line = recipient === 'them'
    ? 'You made a card and have not sent it yet. It is still here when you are ready.'
    : `You made a card for ${recipient} and have not sent it yet. It is still here when you are ready.`
  return {
    subject,
    fromName: 'Card Genie',
    text: [
      greeting,
      '',
      line,
      '',
      `Open your card: ${cardUrl}`,
      '',
      'Card Genie',
      '',
      optOutUrl ? `Stop these notes: ${optOutUrl}` : 'You can ask us to stop these notes.',
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; color: #302632; line-height: 1.5; max-width: 560px;">
        <p>${greeting}</p>
        <p>${line}</p>
        <p><a href="${cardUrl}" style="display:inline-block;padding:12px 18px;background:#f59e33;color:#fff;text-decoration:none;border-radius:12px;font-weight:700;">Open your card</a></p>
        <p>Card Genie</p>
        <p style="margin-top: 28px; color: #888; font-size: 12px;">${optOutUrl ? `<a href="${optOutUrl}" style="color:#888;">Stop these notes</a>` : ''}</p>
      </div>
    `,
    sms: `${line} ${cardUrl} Reply STOP to opt out.`,
  }
}

export const isFollowUpAdminPhone = (phone) => ADMIN_PHONES.has(String(phone || ''))
