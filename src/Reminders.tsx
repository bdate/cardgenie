import { useEffect, useMemo, useState } from 'react'
import { importErrorLines, importFileError, importSkipMessage, readReminderFile, readSavedImport, savedImportPayload, type BremReminderItem, type ImportSkipCounts } from './bremReminders'
import { cardFirstName, sortReminders, remindersPlanFromPath } from './reminderPartner'
import { readTrafficAttribution } from './trafficAttribution'
import './Reminders.css'

type Reminder = BremReminderItem & { id: string; paused: boolean; sending: boolean }
type Settings = {
  notifyEmail: string
  notifyPhone: string
  leadDayOf: boolean
  leadDayBefore: boolean
  leadWeekBefore: boolean
  textEnabled: boolean
  textHour: number
  textLead: number
  timeZone: string
  emailOptOut: boolean
}
type UpgradeQuote = {
  cents: number
  creditCents: number
  monthsUsed: number
  remainingMonths: number
  planUntil: string
}
type Renewal = {
  endsAt: string
  endsOn: string
  daysLeft: number
  expired: boolean
  showBanner: boolean
  canRenewEarly: boolean
  countLine?: string
  coverLine?: string
  paymentLine?: string
  paymentAmount?: string
  paymentOn?: string
  paymentAgo?: string
  planLimit?: number
  priceLabel?: string
  goodUntil?: string
}
type State = {
  settings: Settings
  planActive: boolean
  planUntil: string | null
  renewal?: Renewal | null
  limit: number
  reminders: Reminder[]
  accountEmail?: string
  settingsSaved?: boolean
  upgrade?: UpgradeQuote | null
  added?: number
  already?: number
  leftOut?: number
}

const money = (cents: number) => `$${(Math.max(0, cents) / 100).toFixed(2).replace(/\.00$/, '')}`

const upgradeCreditLine = (upgrade: UpgradeQuote) => {
  if (upgrade.remainingMonths >= 12) return 'the $10 is credited in full'
  if (upgrade.remainingMonths === 1) return 'credit for 1 month left'
  if (upgrade.remainingMonths === 0) return 'no months left to credit'
  return `credit for ${upgrade.remainingMonths} months left`
}

const zoneGroups = [
  ['United States and Canada', [
    ['America/Los_Angeles', 'Pacific'],
    ['America/Denver', 'Mountain'],
    ['America/Chicago', 'Central'],
    ['America/New_York', 'Eastern'],
    ['America/Halifax', 'Atlantic'],
    ['America/St_Johns', 'Newfoundland'],
  ]],
  ['United Kingdom and Ireland', [
    ['Europe/London', 'UK'],
    ['Europe/Dublin', 'Ireland'],
  ]],
  ['Europe', [
    ['Europe/Lisbon', 'Portugal'],
    ['Europe/Paris', 'France, Germany, Spain, Italy, and nearby'],
    ['Europe/Athens', 'Greece, Finland, Romania, and nearby'],
  ]],
  ['Australia', [
    ['Australia/Perth', 'Perth'],
    ['Australia/Darwin', 'Darwin'],
    ['Australia/Adelaide', 'Adelaide'],
    ['Australia/Brisbane', 'Brisbane'],
    ['Australia/Sydney', 'Sydney and Melbourne'],
    ['Australia/Hobart', 'Hobart'],
  ]],
] as const
const zoneAliases: Record<string, string> = {
  'America/Vancouver': 'America/Los_Angeles',
  'America/Edmonton': 'America/Denver',
  'America/Winnipeg': 'America/Chicago',
  'America/Toronto': 'America/New_York',
  'America/Moncton': 'America/Halifax',
  'Europe/Berlin': 'Europe/Paris',
  'Europe/Madrid': 'Europe/Paris',
  'Europe/Rome': 'Europe/Paris',
  'Europe/Amsterdam': 'Europe/Paris',
  'Europe/Brussels': 'Europe/Paris',
  'Europe/Vienna': 'Europe/Paris',
  'Europe/Zurich': 'Europe/Paris',
  'Europe/Stockholm': 'Europe/Paris',
  'Europe/Oslo': 'Europe/Paris',
  'Europe/Copenhagen': 'Europe/Paris',
  'Europe/Warsaw': 'Europe/Paris',
  'Europe/Prague': 'Europe/Paris',
  'Europe/Budapest': 'Europe/Paris',
  'Europe/Helsinki': 'Europe/Athens',
  'Europe/Bucharest': 'Europe/Athens',
  'Europe/Sofia': 'Europe/Athens',
  'Europe/Riga': 'Europe/Athens',
  'Europe/Tallinn': 'Europe/Athens',
  'Europe/Vilnius': 'Europe/Athens',
  'Australia/Melbourne': 'Australia/Sydney',
  'Australia/Canberra': 'Australia/Sydney',
}
const listedZones = new Set<string>(zoneGroups.flatMap(([, zones]) => zones.map((zone) => zone[0])))
const browserReminderZone = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  const mapped = zoneAliases[zone] || zone
  return listedZones.has(mapped) ? mapped : ''
}
const cellphoneCountryNote = <>
  Email reminders work in every country.
  <span className="reminders-plan-line">Cellphone reminders go to <span className="reminders-country-break">US and Canadian mobiles.</span></span>
</>
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const occasions = ['Birthday', 'Anniversary', 'Work anniversary', 'Sympathy', 'Graduation', 'Retirement', 'Thank you']
const emptyDraft = { name: '', occasion: 'Birthday', month: 1, day: 1, year: '', email: '', phone: '' }

const sameReminder = (
  left: { name: string; occasion: string; month: number; day: number },
  right: { name: string; occasion: string; month: number; day: number },
) =>
  left.name.trim().toLowerCase() === right.name.trim().toLowerCase() &&
  left.occasion.trim().toLowerCase() === right.occasion.trim().toLowerCase() &&
  left.month === right.month &&
  left.day === right.day

const withChecks = (current: State, items: BremReminderItem[]) => {
  const reserved = current.reminders.filter((row) => !row.paused && !items.some((item) => sameReminder(row, item))).length
  let room = Math.max(current.limit - reserved, 0)
  const keep = items.map((item) => {
    const existing = current.reminders.find((row) => sameReminder(row, item))
    return Boolean(existing && !existing.paused)
  })
  keep.forEach((on) => { if (on) room -= 1 })
  if (room < 0) {
    for (let index = keep.length - 1; index >= 0 && room < 0; index -= 1) {
      if (!keep[index]) continue
      keep[index] = false
      room += 1
    }
  }
  return items.map((item, index) => {
    if (keep[index]) return { ...item, keep: true }
    if (current.reminders.some((row) => sameReminder(row, item))) return { ...item, keep: false }
    if (room > 0) {
      room -= 1
      return { ...item, keep: true }
    }
    return { ...item, keep: false }
  })
}

const monthDayLabel = (month: number, day: number, year?: number | null) =>
  `${months[month - 1]} ${day}${year ? `, ${year}` : ''}`

const paidReminderLines = (current: State) => {
  const saved = current.reminders.length
  const on = current.reminders.filter((row) => !row.paused).length
  const off = saved - on
  const lines: string[] = []
  if (!saved) {
    lines.push('Add the dates you want remembered.')
    return lines
  }
  lines.push(saved === 1 ? 'You have 1 date saved.' : `You have ${saved} dates saved.`)
  if (!off) {
    lines.push(saved === 1 ? 'Your reminder is on.' : 'All of your reminders are on.')
    return lines
  }
  if (on >= current.limit) {
    lines.push(
      off === 1
        ? `1 saved date is off because this plan covers ${current.limit} dates.`
        : `${off} saved dates are off because this plan covers ${current.limit} dates.`,
    )
    if (current.limit === 100 && saved > 100) lines.push('A 500-date plan can cover the rest.')
    return lines
  }
  lines.push(
    off === 1
      ? '1 saved date is paused. You can turn it back on.'
      : `${off} saved dates are paused. You can turn those back on.`,
  )
  return lines
}

const daysInMonth = (month: number) => (month === 2 ? 29 : [4, 6, 9, 11].includes(month) ? 30 : 31)

const clampDay = (month: number, day: number) => Math.min(day, daysInMonth(month))

const phoneDisplay = (value: string) => {
  const digits = String(value || '').replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (ten.length !== 10) return String(value || '').trim()
  return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`
}

const phoneTen = (value: string) => {
  const digits = String(value || '').replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return ten.length === 10 ? ten : ''
}

const downloadSampleSheet = () => {
  const csv = [
    'Name,Occasion,Date,Email,Phone',
    'Mindy,Birthday,3/14/1967,mindy@example.com,9255550101',
    'Ed & Ellie,Anniversary,June 1,,',
  ].join('\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  link.download = 'reminder-sample.csv'
  link.click()
  URL.revokeObjectURL(link.href)
}

export default function RemindersPanel({
  apiUrl,
  token,
  phone,
}: {
  apiUrl: (path: string) => string
  token: string
  phone: string
}) {
  const [state, setState] = useState<State | null>(null)
  const [notice, setNotice] = useState('')
  const [paidCents, setPaidCents] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState(emptyDraft)
  const [editing, setEditing] = useState<string | null>(null)
  const [importItems, setImportItems] = useState<Array<BremReminderItem & { keep: boolean }> | null>(null)
  const [importSkipped, setImportSkipped] = useState<ImportSkipCounts | null>(null)
  const [importProblem, setImportProblem] = useState('')
  const [textConsent, setTextConsent] = useState(false)
  const [textDraft, setTextDraft] = useState<string | null>(null)

  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

  const load = async () => {
    const response = await fetch(apiUrl('/api/reminders'), { headers: { Authorization: `Bearer ${token}` } })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || 'Unable to load reminders.')
    setState(body)
    return body as State
  }

  useEffect(() => {
    if (!state || window.location.hash !== '#email-reminders') return
    document.getElementById('email-reminders')?.scrollIntoView({ block: 'start' })
  }, [state])

  useEffect(() => {
    let gone = false
    const params = new URLSearchParams(window.location.search)
    const paidReturn = params.get('reminders') === 'paid'
    const sessionId = String(params.get('session_id') || '').trim()
    if (paidReturn) {
      setNotice('checking')
    }
    if (params.get('reminders') === 'cancel') setNotice('Checkout was canceled. Your dates are unchanged.')

    const clearPaidReturnParams = () => {
      const live = new URLSearchParams(window.location.search)
      if (!live.has('reminders') && !live.has('session_id')) {
        return
      }
      live.delete('reminders')
      live.delete('session_id')
      const nextQuery = live.toString()
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    }

    const confirmPaidReturn = async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          const query = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''
          const response = await fetch(apiUrl(`/api/billing/return-check${query}`), {
            headers: { Authorization: `Bearer ${token}` },
          })
          const check = await response.json().catch(() => ({}))
          const body = await load()
          if (gone) return
          const wanted = sessionStorage.getItem('cardGenieReminderPlan')
          const planReady = wanted === '500' || wanted === 'upgrade'
            ? body.planActive && body.limit === 500
            : wanted === '100'
              ? body.planActive && body.limit >= 100
              : Boolean(check.planActive || body.planActive)
          if (check?.payment?.status === 'paid' && planReady) {
            const storedCents = Math.floor(Number(sessionStorage.getItem('cardGenieReminderPaidCents')) || 0)
            const checkedCents = Math.floor(Number(check?.payment?.amountCents) || 0)
            setPaidCents(checkedCents || storedCents || (body.limit === 500 ? 2400 : 1000))
            setNotice(wanted === 'upgrade' ? 'upgraded' : 'paid')
            sessionStorage.removeItem('cardGenieReminderPlan')
            sessionStorage.removeItem('cardGenieReminderPaidCents')
            clearPaidReturnParams()
            return
          }
        } catch {
          // Keep checking while the plan payment may still be settling.
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1200))
      }
      if (gone) return
      try {
        const body = await load()
        if (gone) return
        const wanted = sessionStorage.getItem('cardGenieReminderPlan')
        const planReady = wanted === '500' || wanted === 'upgrade' ? body.planActive && body.limit === 500 : body.planActive
        const storedCents = Math.floor(Number(sessionStorage.getItem('cardGenieReminderPaidCents')) || 0)
        sessionStorage.removeItem('cardGenieReminderPlan')
        sessionStorage.removeItem('cardGenieReminderPaidCents')
        if (planReady) setPaidCents(storedCents || (body.limit === 500 ? 2400 : 1000))
        setNotice(planReady ? (wanted === 'upgrade' ? 'upgraded' : 'paid') : 'paid-missing')
      } catch {
        if (!gone) setNotice('paid-missing')
      }
      if (!gone) clearPaidReturnParams()
    }

    load()
      .then((body) => {
        if (gone) return
        const browserZone = browserReminderZone()
        if (!body.settingsSaved && browserZone && browserZone !== body.settings.timeZone) {
          void post('/api/reminders/settings', { ...body.settings, timeZone: browserZone, textConsent }, 'Saving')
        }
        const saved = readSavedImport(sessionStorage.getItem('cardGenieReminderImport'))
        if (saved) {
          setImportItems(withChecks(body, sortReminders(saved.items)))
          setImportSkipped(saved.skipped)
        }
        if (paidReturn) void confirmPaidReturn()
      })
      .catch((caught) => { if (!gone) setError(caught instanceof Error ? caught.message : 'Unable to load reminders.') })
    return () => { gone = true }
  }, [token])

  const post = async (path: string, payload: unknown, busyLabel: string) => {
    setBusy(busyLabel)
    setError('')
    setNotice('')
    try {
      const response = await fetch(apiUrl(path), { method: 'POST', headers: auth, body: JSON.stringify(payload) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'Unable to save that.')
      setState(body)
      return body as State
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save that.')
      return null
    } finally {
      setBusy('')
    }
  }

  const saveSettings = (patch: Record<string, unknown>) => {
    if (!state) return
    void post('/api/reminders/settings', {
      ...state.settings,
      textConsent,
      ...patch,
    }, 'Saving')
  }

  const shown = useMemo(() => {
    const canFind = (state?.reminders.length || 0) >= 10
    const needle = canFind ? query.trim().toLowerCase() : ''
    const today = new Date()
    return sortReminders(
      (state?.reminders || []).filter((reminder) => !needle || `${reminder.name} ${reminder.occasion}`.toLowerCase().includes(needle)),
      today,
    )
  }, [state, query])

  const readFile = async (file: File | undefined) => {
    setError('')
    setImportProblem('')
    setImportSkipped(null)
    if (!file || !state) return
    let text = ''
    try {
      text = await file.text()
    } catch {
      setImportProblem('We could not open that file. Save it again, then choose it.')
      return
    }
    const parsed = readReminderFile(text)
    const problem = importFileError(parsed)
    if (problem || !parsed) {
      setImportProblem(problem)
      return
    }
    setImportItems(withChecks(state, sortReminders(parsed.items)))
    setImportSkipped(parsed.skipped || null)
    setNotice('')
    try { sessionStorage.setItem('cardGenieReminderImport', JSON.stringify(savedImportPayload(parsed))) } catch { /* The review list is already on this page. */ }
  }

  const saveImport = async () => {
    if (!importItems || !state) return
    const items = importItems.map((item) => ({ ...item, paused: !item.keep }))
    const body = await post('/api/reminders/import', { items }, 'Saving dates')
    if (!body) return
    sessionStorage.removeItem('cardGenieReminderImport')
    setImportItems(null)
    const reminding = body.reminders.filter((row) => !row.paused).length
    const parts = []
    if (body.added) parts.push(`${body.added} added`)
    if (body.already) parts.push(`${body.already} already on the list`)
    parts.push(`${reminding} will remind you`)
    setNotice(parts.join('. ') + '.')
  }

  const planDate = state?.planUntil ? new Date(state.planUntil).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : ''
  const savingDates = busy === 'Saving dates'
  const openPlan = () => {
    if (busy) return
    window.location.assign('/reminders/plan')
  }

  useEffect(() => {
    if (!savingDates) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [savingDates])

  if (remindersPlanFromPath(window.location.pathname)) {
    return <section className="reminders" aria-label="Yearly plan">
      {error && <p className="field-notice" role="alert">{error}</p>}
      {!state ? <p>Loading your plan…</p> : <div className={`reminders-plan-compare${state.planActive ? ' is-paid' : ''}`}>
        {!state.planActive && <article className="reminders-plan-column">
          <h3>Free</h3>
          <p className="reminders-plan-price">$0</p>
          <ul>
            <li><span aria-hidden="true">✓</span> Email reminders for 25 dates</li>
            <li className="is-missing"><span aria-hidden="true">—</span> No cellphone reminders</li>
            <li className="is-missing"><span aria-hidden="true">—</span> No credits included</li>
            <li><span aria-hidden="true">✓</span> Every date stays saved</li>
          </ul>
        </article>}
        <article className="reminders-plan-column is-yearly">
          <h3>100 dates</h3>
          <p className="reminders-plan-price">
            $10 per year
            <span className="reminders-plan-month">less than $1 a month</span>
          </p>
          <ul>
            <li><span aria-hidden="true">✓</span> Email reminders for 100 dates</li>
            <li><span aria-hidden="true">✓</span> Cellphone reminders, US and Canada</li>
            <li><span aria-hidden="true">✓</span> 5 credits to send a card</li>
            <li><span aria-hidden="true">✓</span> Every date stays saved</li>
          </ul>
          {state?.planActive && state.limit === 100 ? (
            <>
              <p className="reminders-plan-note">{planDate ? `This plan is on through ${planDate}.` : 'This plan is on.'}</p>
              <p className="reminders-plan-note">
                This is a one-time charge for one year.
                <span className="reminders-plan-line">It DOES NOT renew, and we will not charge you again unless you choose to renew.</span>
                <span className="reminders-plan-line">If you renew now, the unused days stay.</span>
                <span className="reminders-plan-line">The new year is added after the <span className="reminders-nowrap">current end date</span>.</span>
              </p>
              <button className="primary-button" type="button" disabled={Boolean(busy) || !state} onClick={() => void startPlan('100')}>{busy === 'Checkout' ? 'Opening checkout…' : 'Renew for another year'}</button>
            </>
          ) : state?.planActive && state.limit === 500 ? (
            <p className="reminders-plan-note">Your 500-date plan covers this.</p>
          ) : (
            <button className="primary-button" type="button" disabled={Boolean(busy) || !state} onClick={() => void startPlan('100')}>{busy === 'Checkout' ? 'Opening checkout…' : 'Get this plan'}</button>
          )}
        </article>
        <article className="reminders-plan-column is-yearly is-plus">
          <h3>500 dates</h3>
          {state?.upgrade ? (
            <p className="reminders-plan-price">
              {money(state.upgrade.cents)} to upgrade
              <span className="reminders-plan-month">{upgradeCreditLine(state.upgrade)}</span>
            </p>
          ) : (
            <p className="reminders-plan-price">
              $24 per year
              <span className="reminders-plan-month">$2 a month</span>
            </p>
          )}
          <ul>
            <li><span aria-hidden="true">✓</span> Email reminders for 500 dates</li>
            <li><span aria-hidden="true">✓</span> Cellphone reminders, US and Canada</li>
            <li><span aria-hidden="true">✓</span> {state?.upgrade ? 'This year’s 5 credits stay' : '5 credits to send a card'}</li>
            <li><span aria-hidden="true">✓</span> Every date stays saved</li>
          </ul>
          {state?.planActive && state.limit === 500 ? (
            <>
              <p className="reminders-plan-note">{planDate ? `This plan is on through ${planDate}.` : 'This plan is on.'}</p>
              <p className="reminders-plan-note">
                This is a one-time charge for one year.
                <span className="reminders-plan-line">It DOES NOT renew, and we will not charge you again unless you choose to renew.</span>
                <span className="reminders-plan-line">If you renew now, the unused days stay.</span>
                <span className="reminders-plan-line">The new year is added after the <span className="reminders-nowrap">current end date</span>.</span>
              </p>
              <button className="primary-button" type="button" disabled={Boolean(busy) || !state} onClick={() => void startPlan('500')}>{busy === 'Checkout' ? 'Opening checkout…' : 'Renew for another year'}</button>
            </>
          ) : state?.upgrade ? (
            <>
              <p className="reminders-plan-note">
                Your end date stays the same.
                <span className="reminders-plan-line">You can turn on more dates after this.</span>
              </p>
              <button className="primary-button" type="button" disabled={Boolean(busy) || !state} onClick={() => void startPlan('500')}>{busy === 'Checkout' ? 'Opening checkout…' : 'Upgrade to 500 dates'}</button>
            </>
          ) : (
            <button className="primary-button" type="button" disabled={Boolean(busy) || !state} onClick={() => void startPlan('500')}>{busy === 'Checkout' ? 'Opening checkout…' : 'Get this plan'}</button>
          )}
        </article>
      </div>}
      <p className="reminders-plan-note">
        A yearly plan is a one-time charge for one year.
        <span className="reminders-plan-line">It does not renew on its own.</span>
      </p>
      <p className="reminders-plan-note">{cellphoneCountryNote}</p>
    </section>
  }

  return <section className="reminders" aria-label="Your dates">
    <p>
        We’ll remind you before{' '}
        <span className="reminders-plan-rest">a birthday or anniversary.</span>
        {state && <span className="reminders-plan-line">{state.planActive ? `Your yearly plan covers ${state.limit} dates.` : <>Email for 25 dates is free.{' '}<span className="reminders-plan-rest">Upgrade for cellphone reminders.</span></>}</span>}
      </p>
    {error && <p className="field-notice" role="alert">{error}</p>}
    {notice === 'checking' ? (
      <p className="reminders-notice" role="status">Checking that your payment went through…</p>
    ) : notice === 'upgraded' ? (
      <p className="reminders-notice" role="status">
        Upgrade received.
        {state ? paidReminderLines(state).map((line) => <span className="reminders-plan-line" key={line}>{line}</span>) : <span className="reminders-plan-line">This year now covers 500 dates.</span>}
      </p>
    ) : notice === 'paid' ? (
      <div className="reminders-notice" role="status">
        {paidCents ? `${money(paidCents)} payment received.` : 'Payment received.'}
        {state && paidReminderLines(state).map((line) => <span className="reminders-plan-line" key={line}>{line}</span>)}
        <span className="reminders-plan-line">This is a one-time charge.</span>
        <span className="reminders-plan-line">It does not renew on its own.</span>
        {state && state.limit === 100 && state.reminders.length > 100 && state.upgrade && (
          <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={openPlan}>Upgrade to 500 dates</button>
        )}
      </div>
    ) : notice === 'paid-missing' ? (
      <p className="reminders-notice" role="status">
        We could not confirm the yearly plan yet.
        <span className="reminders-plan-line">Refresh this page in a minute. Your dates stay saved.</span>
      </p>
    ) : notice ? <p className="reminders-notice" role="status">{notice}</p> : null}
    {!importItems && importSkipMessage(importSkipped) ? <p className="reminders-import-note" role="status">{importSkipMessage(importSkipped)}</p> : null}
    {!state ? <p>Loading your dates…</p> : <>
      {state.renewal?.showBanner && (
        <div className={`reminders-renewal${state.renewal.expired || state.renewal.daysLeft <= 3 ? ' is-urgent' : state.renewal.daysLeft <= 13 ? ' is-soon' : ''}`} role="status">
          <p className="reminders-renewal-kicker">Yearly plan</p>
          {state.renewal.expired ? (
            <>
              <p className="reminders-renewal-title">Ended <span className="reminders-nowrap">{state.renewal.endsOn}</span></p>
              {state.renewal.paymentAmount && state.renewal.paymentOn && (
                <p className="reminders-renewal-pay">
                  You last paid {state.renewal.paymentAmount} on <span className="reminders-nowrap">{state.renewal.paymentOn}</span>.{' '}
                  <span className="reminders-renewal-break">That was {state.renewal.paymentAgo}.</span>
                </p>
              )}
              <p className="reminders-renewal-strong">It did not renew. Texts are off.</p>
            </>
          ) : (
            <>
              <p className="reminders-renewal-title">Ends <span className="reminders-nowrap">{state.renewal.endsOn}</span></p>
              {state.renewal.paymentAmount && state.renewal.paymentOn && (
                <p className="reminders-renewal-pay">
                  You last paid {state.renewal.paymentAmount} on <span className="reminders-nowrap">{state.renewal.paymentOn}</span>.{' '}
                  <span className="reminders-renewal-break">That was {state.renewal.paymentAgo}.</span>
                </p>
              )}
              <p className="reminders-renewal-strong">
                It does not renew on its own.{' '}
                <span className="reminders-renewal-break">We will not charge you unless you choose to renew.</span>
              </p>
              {state.renewal.goodUntil && (
                <p className="reminders-renewal-detail">
                  If you renew now,{' '}
                  <span className="reminders-renewal-break">the unused days stay.</span>{' '}
                  <span className="reminders-renewal-break">With payment, your plan is good until <span className="reminders-nowrap">{state.renewal.goodUntil}</span>.</span>
                </p>
              )}
            </>
          )}
          <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={openPlan}>{`${state.renewal.priceLabel || '$10'} to Renew for another year`}</button>
        </div>
      )}
      <div className="reminders-settings">
        <div className="reminders-group" id="email-reminders">
          <h3>Email reminders</h3>
          <fieldset>
            <legend>When should we email you?</legend>
            <label><input type="checkbox" checked={state.settings.leadWeekBefore} onChange={(event) => saveSettings({ leadWeekBefore: event.target.checked })} /> 7 days before</label>
            <label><input type="checkbox" checked={state.settings.leadDayBefore} onChange={(event) => saveSettings({ leadDayBefore: event.target.checked })} /> The day before</label>
            <label><input type="checkbox" checked={state.settings.leadDayOf} onChange={(event) => saveSettings({ leadDayOf: event.target.checked })} /> The day itself</label>
          </fieldset>
          <label>Your time zone
            <select value={state.settings.timeZone} onChange={(event) => saveSettings({ timeZone: event.target.value })}>
              {zoneGroups.map(([group, zones]) => (
                <optgroup key={group} label={group}>
                  {zones.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label>Email the reminder to
            <input type="email" value={state.settings.notifyEmail} placeholder="you@example.com" onChange={(event) => setState({ ...state, settings: { ...state.settings, notifyEmail: event.target.value } })} onBlur={(event) => saveSettings({ notifyEmail: event.target.value })} />
          </label>
          {!state.settings.notifyEmail && (hasReminderEmail(state) ? (
            <p>Reminders go to the email on your account. Add one here if you want them somewhere else.</p>
          ) : (
            <p>
              Add an email here.
              <span className="reminders-plan-line">Without one, these dates stay saved and no reminder goes out.</span>
            </p>
          ))}
          {state.settings.emailOptOut && <p>Reminder emails are off. <button className="text-action-link" type="button" onClick={() => saveSettings({ emailOptOut: false })}>Turn them back on</button></p>}
        </div>
        <div className="reminders-group">
          <h3>Text reminders</h3>
          <p className="reminders-plan-note">{cellphoneCountryNote}</p>
          {!state.planActive && <p className="reminders-plan-note">Only available with a yearly plan.</p>}
          <label className={state.planActive ? undefined : 'reminders-locked'}>
            Text the reminder to
            <input
              type="tel"
              inputMode="tel"
              value={textDraft ?? phoneDisplay(state.planActive && state.settings.notifyPhone ? state.settings.notifyPhone : phone)}
              disabled={!state.planActive}
              onChange={(event) => { if (state.planActive) setTextDraft(event.target.value) }}
              onBlur={(event) => {
                if (!state.planActive) return
                const raw = event.target.value.trim()
                setTextDraft(null)
                if (!raw) {
                  if (state.settings.notifyPhone) saveSettings({ notifyPhone: '' })
                  return
                }
                const entered = phoneTen(raw)
                if (!entered) {
                  setError('Cellphone reminders go to a US or Canadian mobile. Use 10 digits, like (925) 555-1234.')
                  return
                }
                const next = entered !== phoneTen(phone) ? entered : ''
                if (next !== (state.settings.notifyPhone || '')) saveSettings({ notifyPhone: next })
              }}
            />
          </label>
          <label className={state.planActive ? undefined : 'reminders-locked'}>Text time
            <select value={state.settings.textHour} disabled={!state.planActive} onChange={(event) => saveSettings({ textHour: Number(event.target.value) })}>
              <option value={9}>Morning, about 9</option>
              <option value={13}>Afternoon, about 1</option>
              <option value={17}>Early evening, about 5</option>
            </select>
          </label>
          <fieldset className={state.planActive ? undefined : 'reminders-locked'} disabled={!state.planActive}>
            <legend>When should we text you?</legend>
            <label><input type="radio" name="text-lead" checked={state.settings.textLead === 7} onChange={() => saveSettings({ textLead: 7 })} /> A week before</label>
            <label><input type="radio" name="text-lead" checked={state.settings.textLead === 1} onChange={() => saveSettings({ textLead: 1 })} /> The day before</label>
            <label><input type="radio" name="text-lead" checked={state.settings.textLead === 0} onChange={() => saveSettings({ textLead: 0 })} /> The day itself</label>
          </fieldset>
          <label className={state.planActive ? 'reminders-consent' : 'reminders-consent reminders-locked'}>
            <input type="checkbox" checked={textConsent || state.settings.textEnabled} disabled={!state.planActive} onChange={(event) => { setTextConsent(event.target.checked); if (!event.target.checked) saveSettings({ textEnabled: false, textConsent: false }) }} />
            <span>
              Text me these reminders.{' '}
              <span className="reminders-consent-rest">Message and data rates may apply.</span>{' '}
              <span className="reminders-consent-rest">Reply STOP to opt out.</span>
            </span>
          </label>
          {state.planActive && !state.settings.textEnabled && <button className="secondary-button" type="button" disabled={Boolean(busy) || !textConsent} onClick={() => saveSettings({ textEnabled: true, textConsent: true })}>{busy === 'Saving' ? 'Saving…' : 'Turn on text reminders'}</button>}
        </div>
        {!state.planActive && (
          <div className="reminders-group reminders-plan-offer">
            <h3>Yearly plan</h3>
            <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={openPlan}>See yearly plans</button>
            <p className="reminders-plan-note">
              $10 per year (less than $1 a month){' '}
              <span className="reminders-plan-rest">for 100 dates.</span>
              <span className="reminders-plan-line">$24 per year ($2 a month) for 500.</span>
              <span className="reminders-plan-line">Both include cellphone reminders for US and Canadian mobiles.</span>
              <span className="reminders-plan-line">A yearly plan is a one-time charge. It does not renew on its own.</span>
            </p>
          </div>
        )}
        {planDate && <p className="reminders-plan-status">
          The yearly plan is on through {planDate}. It does not renew on its own.
          <span className="reminders-plan-line">If the plan ends, every date stays saved, texts stop, and email continues for the first 25 that are still on.</span>
        </p>}
        {state.planActive && state.limit === 100 && state.upgrade && (
          <div className="reminders-group reminders-plan-offer">
            <h3>Need more dates?</h3>
            <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={openPlan}>Upgrade to 500 dates</button>
            <p className="reminders-plan-note">
              {money(state.upgrade.cents)} now.
              <span className="reminders-plan-line">{upgradeCreditLine(state.upgrade)}. The end date stays the same.</span>
            </p>
          </div>
        )}
      </div>

      <form className="reminders-add" onSubmit={(event) => {
        event.preventDefault()
        const added = { ...draft, year: draft.year ? Number(draft.year) : null }
        void post('/api/reminders/add', added, 'Adding').then((body) => {
          if (!body) return
          setDraft(emptyDraft)
          const saved = body.reminders.find((row) => sameReminder(row, added))
          const label = `${added.name.trim()}’s ${added.occasion.trim().toLowerCase()} on ${monthDayLabel(added.month, added.day, added.year)} is saved.`
          const waiting = saved?.paused
            ? state.planActive
              ? ' It stays off until you pause another date.'
              : ' It stays off until you pause another date, or get the yearly plan.'
            : ''
          setNotice(label + waiting)
        })
      }}>
        <h4>Add a date</h4>
        <label>Name<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Jamie" maxLength={80} required /></label>
        <label>Occasion<input value={draft.occasion} list="reminder-occasions" onChange={(event) => setDraft({ ...draft, occasion: event.target.value })} maxLength={60} required /></label>
        <datalist id="reminder-occasions">{occasions.map((occasion) => <option key={occasion} value={occasion} />)}</datalist>
        <div className="reminders-date-row">
          <label>Month<select value={draft.month} onChange={(event) => { const month = Number(event.target.value); setDraft({ ...draft, month, day: clampDay(month, draft.day) }) }}>{months.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label>
          <label>Day<select value={draft.day} onChange={(event) => setDraft({ ...draft, day: Number(event.target.value) })}>{Array.from({ length: daysInMonth(draft.month) }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>
          <label>Year<input value={draft.year} inputMode="numeric" onChange={(event) => setDraft({ ...draft, year: event.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="Optional" /></label>
        </div>
        <label>Their email<span className="reminders-field-note">to send card later</span><input value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} placeholder="Optional" /></label>
        <label>Their mobile<span className="reminders-field-note">to send card later</span><input value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} placeholder="Optional" /></label>
        <button className="primary-button" type="submit" disabled={Boolean(busy)}>{busy === 'Adding' ? 'Adding…' : 'Add this date'}</button>
      </form>

      <div className="reminders-import">
        <h4 className="reminders-import-title">Import your Reminders (bds, csv)</h4>
        <div className="reminders-file-row">
          <label className="secondary-button reminders-file">Choose your file
            <input type="file" onChange={(event) => { void readFile(event.target.files?.[0]); event.target.value = '' }} />
          </label>
          <button className="text-action-link reminders-sample" type="button" onClick={downloadSampleSheet}>sample spreadsheet</button>
        </div>
        {importProblem && <p className="reminders-import-note" role="alert">{importErrorLines(importProblem).map((line, index) => index ? <span className="reminders-plan-line" key={line}>{line}</span> : line)}</p>}
        {importItems && (() => {
          const checked = importItems.filter((item) => item.keep).length
          const reserved = state.reminders.filter((row) => !row.paused && !importItems.some((item) => sameReminder(row, item))).length
          const cap = Math.max(state.limit - reserved, 0)
          const blockExtra = () => setNotice(state.planActive
            ? `You can be reminded about ${state.limit} dates. Uncheck one to turn another on.`
            : `You can be reminded about ${state.limit} dates. Uncheck one, or get the yearly plan.`)
          return <>
            {savingDates && (
              <p className="reminders-saving" role="status">
                <span className="reminders-saving-spin" aria-hidden="true" />
                <span>
                  Saving {importItems.length} dates.
                  <span className="reminders-plan-line">Keep this page open until this finishes.</span>
                </span>
              </p>
            )}
            {importSkipMessage(importSkipped) && <p className="reminders-import-note" role="status">{importSkipMessage(importSkipped)}</p>}
            <p>
              {importItems.length} dates will be saved.
              <span className="reminders-plan-line">{cap > 0 ? `Check up to ${cap} to be reminded.` : `Your ${state.limit} reminders are already on.`}</span>
              <span className="reminders-plan-line">The others stay saved,{' '}<span className="reminders-plan-rest">reminders are turned off.</span></span>
            </p>
            {!state.planActive && (
              <div className="reminders-plan-offer">
            <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={openPlan}>See yearly plans</button>
            <p className="reminders-plan-note">
              $10 per year (less than $1 a month){' '}
              <span className="reminders-plan-rest">for 100 dates.</span>
              <span className="reminders-plan-line">$24 per year ($2 a month) for 500.</span>
              <span className="reminders-plan-line">Both include cellphone reminders for US and Canadian mobiles.</span>
              <span className="reminders-plan-line">A yearly plan is a one-time charge. It does not renew on its own.</span>
            </p>
              </div>
            )}
            <p>{checked} will remind you.</p>
            <div className="reminders-row-actions">
              {cap > 0 && <button className="text-action-link" type="button" onClick={() => setImportItems(withChecks(state, importItems))}>Check {cap}</button>}
              <button className="text-action-link" type="button" onClick={() => setImportItems(importItems.map((item) => ({ ...item, keep: false })))}>Uncheck all</button>
            </div>
            <ul className="reminders-review">
              {importItems.map((item, index) => <li key={`${item.name}-${item.month}-${item.day}-${index}`}>
                <label>
                  <input type="checkbox" checked={item.keep} onChange={(event) => {
                    if (event.target.checked && importItems.filter((row) => row.keep).length >= cap) {
                      blockExtra()
                      return
                    }
                    setNotice('')
                    setImportItems(importItems.map((row, rowIndex) => rowIndex === index ? { ...row, keep: event.target.checked } : row))
                  }} />
                  {item.name} · {item.occasion} · {monthDayLabel(item.month, item.day, item.year)}
                </label>
              </li>)}
            </ul>
            <button className="primary-button" type="button" aria-busy={savingDates || undefined} disabled={Boolean(busy)} onClick={() => void saveImport()}>{savingDates ? 'Saving…' : 'Save all these dates'}</button>
            <button className="text-action-link" type="button" disabled={Boolean(busy)} onClick={() => { setImportItems(null); setImportSkipped(null); setImportProblem(''); sessionStorage.removeItem('cardGenieReminderImport') }}>Cancel</button>
          </>
        })()}
      </div>

      <div className="reminders-list">
        {state.reminders.length >= 10 && <label>Find a date<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name" /></label>}
        <p>
          {state.reminders.length === 1 ? '1 date saved.' : `${state.reminders.length} dates saved.`}
          {hasReminderEmail(state) ? (
            <> {state.reminders.filter((row) => !row.paused).length} of {state.limit} will email you.{state.planActive ? ' Texts go out too, if that’s on.' : state.reminders.filter((row) => !row.paused).length >= state.limit && state.reminders.some((row) => row.paused) ? ' Pause one to let another through.' : ''}</>
          ) : (
            <span className="reminders-plan-line">
              Add an email here.
              <span className="reminders-plan-line">Without one, these dates stay saved and no reminder goes out.</span>
            </span>
          )}
        </p>
        {!state.planActive && state.reminders.length > state.reminders.filter((row) => !row.paused).length && (
          <div className="reminders-plan-offer">
            <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={openPlan}>See yearly plans</button>
            <p className="reminders-plan-note">
              $10 per year (less than $1 a month){' '}
              <span className="reminders-plan-rest">for 100 dates.</span>
              <span className="reminders-plan-line">$24 per year ($2 a month) for 500.</span>
              <span className="reminders-plan-line">Both include cellphone reminders for US and Canadian mobiles.</span>
              <span className="reminders-plan-line">A yearly plan is a one-time charge. It does not renew on its own.</span>
            </p>
          </div>
        )}
        {!shown.length && <p>{query.trim() ? 'No dates match that search.' : 'No dates yet. Add one above, or import a file.'}</p>}
        <ul>
          {shown.map((reminder) => <li key={reminder.id} className={reminder.paused ? 'is-paused' : ''}>
            {editing === reminder.id ? <ReminderEditor reminder={reminder} busy={busy} onCancel={() => setEditing(null)} onSave={(patch) => void post('/api/reminders/update', { id: reminder.id, ...patch }, 'Saving').then((body) => { if (body) setEditing(null) })} /> : <>
              <div>
                <strong>{reminder.name}</strong>
                <span>{reminder.occasion} · {monthDayLabel(reminder.month, reminder.day, reminder.year)}</span>
                <span>{reminderStatus(reminder, hasReminderEmail(state))}</span>
              </div>
              <div className="reminders-row-actions">
                <button className="text-action-link reminders-quiet-action" type="button" onClick={() => makeCard(reminder)}>Make a card</button>
                <button className="text-action-link reminders-quiet-action" type="button" onClick={() => setEditing(reminder.id)}>Edit</button>
                <button className="text-action-link reminders-quiet-action" type="button" onClick={() => void post('/api/reminders/update', { ...reminder, paused: !reminder.paused }, 'Saving')}>{reminder.paused ? 'Turn on' : 'Pause'}</button>
                <button className="text-action-link reminders-quiet-action" type="button" onClick={() => { if (window.confirm(`Remove ${reminder.name}'s ${reminder.occasion.toLowerCase()}?`)) void post('/api/reminders/delete', { id: reminder.id }, 'Removing') }}>Remove</button>
              </div>
            </>}
          </li>)}
        </ul>
      </div>
    </>}
  </section>

  async function startPlan(plan: '100' | '500') {
    setBusy('Checkout')
    setError('')
    try {
      const response = await fetch(apiUrl('/api/reminders/checkout'), {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          plan,
          ...(readTrafficAttribution()?.channel === 'reminder' ? { partner: 'reminder' } : {}),
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.url) throw new Error(body.error || 'Checkout is not available yet.')
      sessionStorage.setItem('cardGenieReminderPlan', plan)
      if (plan === '500' && state?.upgrade) sessionStorage.setItem('cardGenieReminderPlan', 'upgrade')
      sessionStorage.setItem(
        'cardGenieReminderPaidCents',
        String(plan === '100' ? 1000 : state?.upgrade?.cents || 2400),
      )
      window.location.assign(body.url)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Checkout is not available yet.')
      setBusy('')
    }
  }
}

function hasReminderEmail(current: State) {
  return Boolean(current.settings.notifyEmail.trim() || String(current.accountEmail || '').trim())
}

function reminderStatus(reminder: Reminder, canEmail: boolean) {
  if (reminder.paused) return 'Paused'
  if (reminder.year && reminder.year > new Date().getFullYear()) return `Starts in ${reminder.year}`
  if (!canEmail) return 'Saved, no email yet'
  return reminder.sending ? 'Will remind you' : 'Saved, not sending yet'
}

function makeCard(reminder: Reminder) {
  try {
    localStorage.setItem('cardGenieWelcomeHandoff', JSON.stringify({
      recipientName: cardFirstName(reminder.name),
      occasion: reminder.occasion,
      replace: true,
      at: Date.now(),
    }))
  } catch { /* The card page can still be opened. */ }
  window.location.assign(`/?create=1&r=${encodeURIComponent(reminder.id)}&utm_source=reminder`)
}

function ReminderEditor({
  reminder,
  busy,
  onCancel,
  onSave,
}: {
  reminder: Reminder
  busy: string
  onCancel: () => void
  onSave: (patch: BremReminderItem) => void
}) {
  const [draft, setDraft] = useState({ ...reminder, year: reminder.year ? String(reminder.year) : '' })
  return <form className="reminders-edit" onSubmit={(event) => { event.preventDefault(); onSave({ ...draft, year: draft.year ? Number(draft.year) : null, email: draft.email, phone: draft.phone }) }}>
    <label>Name<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required maxLength={80} /></label>
    <label>Occasion<input value={draft.occasion} list="reminder-occasions" onChange={(event) => setDraft({ ...draft, occasion: event.target.value })} required maxLength={60} /></label>
    <div className="reminders-date-row">
      <label>Month<select value={draft.month} onChange={(event) => { const month = Number(event.target.value); setDraft({ ...draft, month, day: clampDay(month, draft.day) }) }}>{months.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}</select></label>
      <label>Day<select value={draft.day} onChange={(event) => setDraft({ ...draft, day: Number(event.target.value) })}>{Array.from({ length: daysInMonth(draft.month) }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>
      <label>Year<input value={draft.year} inputMode="numeric" onChange={(event) => setDraft({ ...draft, year: event.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="Optional" /></label>
    </div>
    <label>Their email<span className="reminders-field-note">to send card later</span><input value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} placeholder="Optional" /></label>
    <label>Their mobile<span className="reminders-field-note">to send card later</span><input value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} placeholder="Optional" /></label>
    <button className="primary-button" type="submit" disabled={Boolean(busy)}>{busy === 'Saving' ? 'Saving…' : 'Save changes'}</button>
    <button className="text-action-link" type="button" onClick={onCancel}>Cancel</button>
  </form>
}
