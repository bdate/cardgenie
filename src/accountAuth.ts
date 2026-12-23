export const accountSessionStorageKey = 'cardGenieAccountSession'

export type AccountSession = {
  token: string
  phoneE164: string
  copyEmail: string
}

const getPhoneDigits = (phoneNumber: string) => phoneNumber.replace(/\D/g, '')

export const formatPhoneNumberDisplay = (phoneNumber: string) => {
  const digits = getPhoneDigits(phoneNumber)
  const national =
    digits.length === 11 && digits.startsWith('1')
      ? digits.slice(1)
      : digits.length === 10
        ? digits
        : ''
  if (!national) return phoneNumber.trim()
  return `+1 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`
}

const formatPhoneNumberE164 = (phoneNumber: string) => {
  const digits = getPhoneDigits(phoneNumber)
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  if (/^\+[1-9]\d{7,14}$/.test(phoneNumber.trim())) return phoneNumber.trim()
  return ''
}

export const validateSignInPhone = (phoneNumber: string) => {
  const trimmed = phoneNumber.trim()
  if (!trimmed) return { ok: false as const, message: 'Enter your mobile number.' }
  const digits = getPhoneDigits(trimmed)
  if (digits.length < 10) {
    return { ok: false as const, message: 'Cellphone number looks incomplete. Use 10 digits, like (925) 555-1234.' }
  }
  if (digits.length === 11 && !digits.startsWith('1')) {
    return { ok: false as const, message: 'US cellphone numbers should start with 1 or use 10 digits. Example: (925) 555-1234.' }
  }
  if (digits.length > 11) {
    return { ok: false as const, message: 'Cellphone number has too many digits. Use a US number like (925) 555-1234.' }
  }
  const e164 = formatPhoneNumberE164(trimmed)
  if (!e164) return { ok: false as const, message: 'Enter a valid US cellphone number. Example: (925) 555-1234.' }
  return { ok: true as const, value: e164, display: formatPhoneNumberDisplay(e164) }
}

export const validateSignInEmail = (email: string) => {
  const formatted = email.trim().toLowerCase()
  if (!formatted) return { ok: false as const, message: 'Enter your email address.' }
  if (/\s/.test(formatted)) return { ok: false as const, message: 'Remove spaces from the email address.' }
  if (!formatted.includes('@')) return { ok: false as const, message: 'Email is missing the @ symbol. Example: jamie@example.com' }
  const [localPart, domainPart, ...extraParts] = formatted.split('@')
  if (!localPart || !domainPart || extraParts.length > 0) {
    return { ok: false as const, message: 'Enter a complete email address. Example: jamie@example.com' }
  }
  if (!domainPart.includes('.')) {
    return { ok: false as const, message: 'Email domain is missing a period. Did you mean something like example.com?' }
  }
  if (domainPart.startsWith('.') || domainPart.endsWith('.') || domainPart.includes('..')) {
    return { ok: false as const, message: 'Check the email domain. Example: jamie@example.com' }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formatted)) {
    return { ok: false as const, message: 'Enter a valid email address. Example: jamie@example.com' }
  }
  const topLevelDomain = domainPart.split('.').at(-1) || ''
  if (topLevelDomain.length < 2) {
    return { ok: false as const, message: 'Email ending looks incomplete. Did you mean .com, .net, or .org?' }
  }
  return { ok: true as const, value: formatted }
}

export const readAccountSession = (): AccountSession | null => {
  try {
    const parsed = JSON.parse(localStorage.getItem(accountSessionStorageKey) || 'null') as Partial<AccountSession> | null
    const token = String(parsed?.token || '')
    const phoneE164 = String(parsed?.phoneE164 || '')
    const copyEmail = String(parsed?.copyEmail || '')
    if (!token || (!phoneE164 && !copyEmail)) return null
    return { token, phoneE164, copyEmail }
  } catch {
    return null
  }
}

export const saveAccountSession = (session: AccountSession) => {
  localStorage.setItem(accountSessionStorageKey, JSON.stringify({
    token: session.token,
    phoneE164: session.phoneE164,
    copyEmail: session.copyEmail,
  }))
}

export const clearAccountSession = () => {
  localStorage.removeItem(accountSessionStorageKey)
}

export const sessionFromSignIn = (data: { token?: unknown; phoneE164?: unknown; email?: unknown }, fallback: { phone?: string; email?: string }): AccountSession | null => {
  const token = String(data.token || '')
  if (!token) return null
  const signedInPhone = String(data.phoneE164 || fallback.phone || '')
  const signedInEmail = String(data.email || fallback.email || '')
  return {
    token,
    phoneE164: signedInPhone.startsWith('email:') ? '' : signedInPhone,
    copyEmail: signedInEmail,
  }
}
