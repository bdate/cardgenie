import { useState } from 'react'
import {
  formatPhoneNumberDisplay,
  saveAccountSession,
  sessionFromSignIn,
  validateSignInEmail,
  validateSignInPhone,
  type AccountSession,
} from './accountAuth'
import { trackBrem } from './partnerTraffic'

const apiBase = (import.meta.env.VITE_API_BASE_URL || 'https://api.card-genie.com').replace(/\/$/, '')

export default function ReminderAccountGate({
  onSignedIn,
}: {
  onSignedIn: (session: AccountSession) => void
}) {
  const [method, setMethod] = useState<'phone' | 'email'>('phone')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const signingInWithEmail = method === 'email'

  const finish = (data: { token?: unknown; phoneE164?: unknown; email?: unknown; isNew?: unknown }, fallback: { phone?: string; email?: string }) => {
    const session = sessionFromSignIn(data, fallback)
    if (!session) throw new Error('Unable to confirm that code.')
    saveAccountSession(session)
    if (data.isNew === true) trackBrem('account_created')
    onSignedIn(session)
  }

  const requestCode = async () => {
    const validated = signingInWithEmail ? validateSignInEmail(email) : validateSignInPhone(phone)
    if (!validated.ok) {
      setError(validated.message)
      return
    }
    setBusy('send')
    setError('')
    try {
      const response = await fetch(`${apiBase}/api/auth/otp/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(signingInWithEmail ? { email: validated.value } : { phone: validated.value }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Unable to send a sign-in code.')
      if (data.token) {
        finish(data, signingInWithEmail ? { email: validated.value } : { phone: validated.value })
        return
      }
      const nextSentTo = signingInWithEmail
        ? String(data.email || validated.value)
        : formatPhoneNumberDisplay(String(data.phoneE164 || validated.value))
      if (signingInWithEmail) setEmail(nextSentTo)
      else setPhone(nextSentTo)
      setSentTo(nextSentTo)
      setCode('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to send a sign-in code.')
    } finally {
      setBusy('')
    }
  }

  const verifyCode = async () => {
    const validated = signingInWithEmail ? validateSignInEmail(email) : validateSignInPhone(phone)
    if (!validated.ok) {
      setError(validated.message)
      return
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError(signingInWithEmail ? 'Enter the 6-digit code from the email.' : 'Enter the 6-digit code from the text message.')
      return
    }
    setBusy('verify')
    setError('')
    try {
      const response = await fetch(`${apiBase}/api/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          signingInWithEmail
            ? { email: validated.value, code: code.trim() }
            : { phone: validated.value, code: code.trim() },
        ),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.token) throw new Error(data.error || 'Unable to confirm that code.')
      finish(data, signingInWithEmail ? { email: validated.value } : { phone: validated.value })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to confirm that code.')
    } finally {
      setBusy('')
    }
  }

  return <form
    className="welcome-move-gate"
    onSubmit={(event) => {
      event.preventDefault()
      void (sentTo ? verifyCode() : requestCode())
    }}
  >
    {sentTo ? (
      <>
        <p>
          Enter the 6-digit code we {signingInWithEmail ? 'emailed' : 'texted'} to <strong>{sentTo}</strong>.
        </p>
        <label>
          {signingInWithEmail ? 'Email code' : 'Text code'}
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            placeholder="6-digit code"
          />
        </label>
        {error && <p className="welcome-quick-error" role="alert">{error}</p>}
        <button className="welcome-primary welcome-start" type="submit" disabled={Boolean(busy)} aria-busy={busy === 'verify'}>
          {busy === 'verify' ? 'Checking…' : 'Confirm code'}
        </button>
        <p className="welcome-move-gate-links">
          <button className="welcome-text-link" type="button" disabled={Boolean(busy)} onClick={() => void requestCode()}>
            {busy === 'send' ? 'Sending…' : 'Resend code'}
          </button>
          <button
            className="welcome-text-link"
            type="button"
            onClick={() => {
              setSentTo('')
              setCode('')
              setError('')
            }}
          >
            {signingInWithEmail ? 'Use a different email' : 'Use a different number'}
          </button>
        </p>
      </>
    ) : (
      <>
        <p>
          {signingInWithEmail
            ? 'We’ll email you a code.'
            : <>We’ll text a code to a US or Canadian <span className="welcome-move-nowrap">mobile number.</span><span className="welcome-reminder-next">If your number is from another country, <span className="welcome-move-nowrap">use email to register.</span></span></>}
        </p>
        {signingInWithEmail ? (
          <label>
            Email
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(event) => { setEmail(event.target.value); setError('') }}
              placeholder="you@example.com"
            />
          </label>
        ) : (
          <label>
            Mobile number
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => { setPhone(event.target.value); setError('') }}
              placeholder="(925) 555-1234"
            />
          </label>
        )}
        {error && <p className="welcome-quick-error" role="alert">{error}</p>}
        <button className="welcome-primary welcome-start" type="submit" disabled={Boolean(busy)} aria-busy={busy === 'send'}>
          {busy === 'send' ? 'Sending code…' : signingInWithEmail ? 'Email me a code' : 'Text me a code'}
        </button>
        <p className="welcome-move-gate-links">
          <button
            className="welcome-text-link"
            type="button"
            onClick={() => {
              setMethod(signingInWithEmail ? 'phone' : 'email')
              setError('')
              setSentTo('')
              setCode('')
            }}
          >
            {signingInWithEmail ? 'Use a mobile number instead' : 'Use email instead'}
          </button>
        </p>
      </>
    )}
  </form>
}
