import { useEffect, useState } from 'react'
import { clearAccountSession, readAccountSession, type AccountSession } from './accountAuth'
import { importErrorLines, importFileError, importSkipMessage, readReminderFile, readSavedImport, savedImportPayload, type BremReminderPreview } from './bremReminders'
import { trackBrem } from './partnerTraffic'
import ReminderAccountGate from './ReminderAccountGate'
import './Welcome.css'

const apiBase = (import.meta.env.VITE_API_BASE_URL || 'https://api.card-genie.com').replace(/\/$/, '')
const reviewHref = '/reminders/?utm_source=brem-move'
const importStorageKey = 'cardGenieReminderImport'

const savedImportItems = () => readSavedImport(sessionStorage.getItem(importStorageKey))?.items || null

export default function ReminderMove() {
  useEffect(() => { document.title = 'Bring your dates with you | Card Genie' }, [])
  useEffect(() => { trackBrem('view') }, [])
  const [preview, setPreview] = useState<BremReminderPreview | null>(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [session, setSession] = useState<AccountSession | null>(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [showJoin, setShowJoin] = useState(false)

  useEffect(() => {
    const saved = readAccountSession()
    if (!saved) {
      setCheckingSession(false)
      return
    }
    let gone = false
    fetch(`${apiBase}/api/account`, { headers: { Authorization: `Bearer ${saved.token}` } })
      .then((response) => {
        if (gone) return
        if (!response.ok) {
          clearAccountSession()
          setSession(null)
          return
        }
        setSession(saved)
      })
      .catch(() => { if (!gone) setSession(saved) })
      .finally(() => { if (!gone) setCheckingSession(false) })
    return () => { gone = true }
  }, [])

  const goReview = () => { location.assign(reviewHref) }
  const signedIn = Boolean(session)

  const afterSignIn = (next: AccountSession) => {
    setSession(next)
    if (savedImportItems()) goReview()
  }

  const readFile = async (file: File | undefined) => {
    setError('')
    setPreview(null)
    setFileName('')
    if (!file) return
    let text = ''
    try {
      text = await file.text()
    } catch {
      setError('We could not open that file. Save it again, then choose it.')
      return
    }
    const next = readReminderFile(text)
    const problem = importFileError(next)
    if (problem || !next) {
      setError(problem)
      return
    }
    setFileName(file.name)
    setPreview(next)
    try { sessionStorage.setItem(importStorageKey, JSON.stringify(savedImportPayload(next))) } catch { /* The reminders page can still read a new file. */ }
  }

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const openJoin = () => {
    setShowJoin(true)
    window.setTimeout(() => {
      document.getElementById('join-account')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      document.querySelector<HTMLInputElement>('#join-account input')?.focus()
    }, 50)
  }

  return <div className="welcome welcome-c welcome-reminder welcome-move">
    <a className="welcome-skip" href="#welcome-main">Skip to content</a>
    <header className="welcome-header">
      <a className="welcome-brand" href="/" aria-label="Card Genie home"><img src="/logo-mark.png" width="56" height="56" alt="" /><span>Card Genie</span></a>
      <nav aria-label="Welcome navigation">
        {signedIn
          ? <button onClick={goReview}>My reminders</button>
          : <button onClick={openJoin}>Sign in</button>}
      </nav>
    </header>
    <main id="welcome-main">
      <section className="welcome-hero" aria-labelledby="welcome-heading">
        <div className="welcome-intro">
          <p className="welcome-reminder-hello">Welcome <span>Birthday-Reminders.com user</span></p>
          <h1 id="welcome-heading">Bring your dates <span className="welcome-move-title-rest">with you.</span></h1>
          <p className="welcome-lede">
            Birthday Reminders is moving to Card Genie.
            <span className="welcome-reminder-next">Create your account on this page, then upload the reminder file you saved.</span>
          </p>
          <section className="welcome-move-join" id="join-account" aria-labelledby="join-heading">
            <p className="welcome-eyebrow">STEP 1</p>
            <h2 id="join-heading">{signedIn ? 'You’re signed in' : 'Create your account'}</h2>
            {checkingSession ? (
              <p>Checking whether you’re already signed in…</p>
            ) : signedIn ? (
              <p>Your account is ready. Upload the reminder file in the next step.</p>
            ) : showJoin ? (
              <>
                <p>Register or sign in here.</p>
                <ReminderAccountGate onSignedIn={afterSignIn} />
              </>
            ) : (
              <p>Register or sign in here.</p>
            )}
          </section>
          {(signedIn || !showJoin) && (
            <>
              <div className="welcome-hero-actions">
                {signedIn
                  ? <button className="welcome-primary welcome-start" type="button" onClick={() => scrollTo('upload-reminders')}>Upload your file <span aria-hidden="true">→</span></button>
                  : <button className="welcome-primary welcome-start" type="button" onClick={openJoin}>Create your account <span aria-hidden="true">→</span></button>}
              </div>
              <p className="welcome-reassurance">
                {signedIn
                  ? 'You’re signed in. Upload the file below, then review the dates before they are saved.'
                  : 'Already have an account? Click Create your account, then sign in.'}
              </p>
            </>
          )}
        </div>
      </section>

      <section className="welcome-move-upload" id="upload-reminders" aria-labelledby="upload-heading">
        <p className="welcome-eyebrow">STEP 2</p>
        <h2 id="upload-heading">Upload your reminders</h2>
        <p>Choose the .bds file you exported <span className="welcome-move-nowrap">from Birthday Reminders.</span></p>
        <label className="welcome-bds-file">
          Choose your file
          <input
            type="file"
            accept=".bds,.txt,.csv,text/plain,text/csv"
            onChange={event => { void readFile(event.target.files?.[0]) }}
          />
        </label>
        <p className="welcome-bds-note">Note: If you can't select your bds file, <span className="welcome-bds-note-rest">rename it to a txt file</span></p>
        {error && <p className="welcome-quick-error" role="alert">{importErrorLines(error).map((line, index) => index ? <span className="welcome-bds-error-next" key={line}>{line}</span> : line)}</p>}
        {preview && <div className="welcome-bds-result" role="status">
          <p><strong>{preview.dates} {preview.dates === 1 ? 'date' : 'dates'} ready.</strong> {fileName}</p>
          {preview.names.length > 0 && <p>{preview.names.join(', ')}{preview.dates > preview.names.length ? ', and more.' : '.'}</p>}
          {preview.setAside > 0 && <p className="welcome-bds-skip">{importSkipMessage(preview.skipped)}</p>}
          {signedIn ? (
            <>
              <p>Review this list before it is saved.</p>
              <button className="welcome-primary welcome-start" type="button" onClick={goReview}>Review these dates <span aria-hidden="true">→</span></button>
            </>
          ) : (
            <p>Create your account above, then review this list.</p>
          )}
        </div>}
      </section>
    </main>
    <footer className="welcome-footer">
      <a className="welcome-brand" href="/" aria-label="Card Genie home"><img src="/logo-mark.png" width="38" height="38" alt="" /><span>Card Genie</span></a>
      <p>A little thought. A little magic. A lot of you.</p>
      <nav aria-label="Footer"><a href="/faq/">FAQ</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a></nav>
    </footer>
  </div>
}
