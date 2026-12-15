import { useEffect, useState } from 'react'
import { readReminderFile, type BremReminderPreview } from './bremReminders'
import { trackBrem } from './partnerTraffic'
import './Welcome.css'

const joinHref = '/reminders/?utm_source=brem-move'

export default function ReminderMove() {
  useEffect(() => { document.title = 'Bring your dates with you | Card Genie' }, [])
  useEffect(() => { trackBrem('view') }, [])
  const [preview, setPreview] = useState<BremReminderPreview | null>(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')

  const readFile = async (file: File | undefined) => {
    setError('')
    setPreview(null)
    setFileName('')
    if (!file) return
    const text = await file.text()
    const next = readReminderFile(text)
    if (!next || (next.dates === 0 && next.setAside === 0)) {
      setError('That file needs a name and a date on each row. Use a Birthday Reminders file, or a spreadsheet saved as .csv.')
      return
    }
    setFileName(file.name)
    setPreview(next)
    try { sessionStorage.setItem('cardGenieReminderImport', JSON.stringify(next.items)) } catch { /* The account page can still read a new file. */ }
  }

  return <div className="welcome welcome-c welcome-reminder welcome-move">
    <a className="welcome-skip" href="#welcome-main">Skip to content</a>
    <header className="welcome-header">
      <a className="welcome-brand" href="/" aria-label="Card Genie home"><img src="/logo-mark.png" width="56" height="56" alt="" /><span>Card Genie</span></a>
      <nav aria-label="Welcome navigation"><button onClick={() => location.assign(joinHref)}>Sign in</button></nav>
    </header>
    <main id="welcome-main">
      <section className="welcome-hero" aria-labelledby="welcome-heading">
        <div className="welcome-intro">
          <p className="welcome-reminder-hello">Welcome <span>Birthday-Reminders.com user</span></p>
          <h1 id="welcome-heading">Bring your dates <span className="welcome-move-title-rest">with you.</span></h1>
          <p className="welcome-lede">
            Birthday Reminders is moving to Card Genie. Join, then upload the reminder file you saved.
            <span className="welcome-reminder-next">The file ends in .bds.</span>
          </p>
          <div className="welcome-hero-actions">
            <a className="welcome-primary welcome-start" href={joinHref}>Join Card Genie <span aria-hidden="true">→</span></a>
          </div>
          <p className="welcome-reassurance">Already joined? Sign in, then upload the file below.</p>
        </div>
      </section>

      <section className="welcome-move-upload" aria-labelledby="upload-heading">
        <p className="welcome-eyebrow">STEP 2</p>
        <h2 id="upload-heading">Upload your reminders</h2>
        <p>Choose the .bds file you exported from Birthday Reminders.</p>
        <label className="welcome-bds-file">
          Choose your .bds file
          <input
            type="file"
            accept=".bds,.txt,.csv,text/plain,text/csv"
            onChange={event => { void readFile(event.target.files?.[0]) }}
          />
        </label>
        {error && <p className="welcome-quick-error" role="alert">{error}</p>}
        {preview && <div className="welcome-bds-result" role="status">
          <p><strong>{preview.dates} {preview.dates === 1 ? 'date' : 'dates'} ready.</strong> {fileName}</p>
          {preview.names.length > 0 && <p>{preview.names.join(', ')}{preview.dates > preview.names.length ? ', and more.' : '.'}</p>}
          {preview.setAside > 0 && <p>{preview.setAside} {preview.setAside === 1 ? 'row was' : 'rows were'} set aside. {preview.kind === 'sheet' ? 'Those were missing a name or a date.' : 'Those were test entries or one-time notes.'}</p>}
          <p>Join (or sign in) and review this list before it is saved.</p>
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
