import { useEffect, useMemo, useRef, useState } from 'react'
import { buildOccasionSuggestions } from './occasions'
import { trackBrem } from './partnerTraffic'
import { reminderPartnerFromPath, type ReminderPartnerId } from './reminderPartner'
import './Welcome.css'

const apiBase = (import.meta.env.VITE_API_BASE_URL || 'https://api.card-genie.com').replace(/\/$/, '')
const handoffStorageKey = 'cardGenieWelcomeHandoff'

type QuickField = 'from' | 'to' | 'occasion'

const reminderLede = 'You already have the person and the day. Card Genie makes a personalized card, with artwork and a message just for them.'
const reminderNext = 'Three answers to start. Add a photo on the next screen if you have one.'

const partners: Record<ReminderPartnerId, { source: string; hello: string; lede: string; next: string; documentTitle: string }> = {
  gcu: {
    source: 'gcu-rem',
    hello: 'GreetingCardUniverse.com user',
    lede: reminderLede,
    next: reminderNext,
    documentTitle: 'Send a personalized card | Card Genie',
  },
  brem: {
    source: 'brem-rem',
    hello: 'Birthday-Reminders.com user',
    lede: reminderLede,
    next: reminderNext,
    documentTitle: 'Send a personalized card | Card Genie',
  },
}

const occasionPicks = [
  { label: 'Birthday', image: '/birthday-cards/img/grandma-80th-watercolor.webp', alt: 'A watercolor birthday card of a grandmother in her garden' },
  { label: 'Anniversary', image: '/anniversary-cards/img/wife-10th-watercolor.webp', alt: 'A watercolor anniversary card of a couple reading together' },
  { label: 'Retirement', image: '/retirement-cards/img/teacher-retire-watercolor.webp', alt: 'A watercolor retirement card for a teacher' },
  { label: 'Thank you', image: '/thank-you-cards/img/teacher-thanks-storybook.webp', alt: 'A storybook thank-you card for a teacher' },
  { label: 'Get well', image: '/get-well-cards/img/mom-get-well-pencil.webp', alt: 'A pencil drawing get-well card' },
  { label: 'New baby', image: '/new-baby-cards/img/baby-girl-nursery.webp', alt: 'A nursery card welcoming a new baby' },
  { label: 'Wedding', image: '/wedding-cards/img/vineyard-wedding-watercolor.webp', alt: 'A watercolor vineyard wedding card' },
  { label: 'Christmas', image: '/christmas-cards/img/cabin-christmas-watercolor.webp', alt: 'A watercolor Christmas card of a cabin in the snow' },
  { label: 'Graduation', image: '/graduation-cards/img/college-grad-watercolor.webp', alt: 'A watercolor college graduation card' },
  { label: 'Mother’s Day', image: '/mothers-day-cards/img/mom-pottery-watercolor.webp', alt: 'A watercolor Mother’s Day card' },
  { label: 'Father’s Day', image: '/fathers-day-cards/img/dad-fishing-poster.webp', alt: 'A Father’s Day card of a dad fishing' },
  { label: 'Valentine’s Day', image: '/valentines-day-cards/img/wife-valentine-watercolor.webp', alt: 'A watercolor Valentine’s Day card' },
  { label: 'Sympathy', image: '/sympathy-cards/img/grandmother-loss-papercut.webp', alt: 'A papercut sympathy card' },
  { label: 'Engagement', image: '/congratulations-cards/img/engagement-watercolor.webp', alt: 'A watercolor engagement card' },
  { label: 'New job', image: '/congratulations-cards/img/new-job-editorial.webp', alt: 'An editorial card for a new job' },
  { label: 'Housewarming', image: '/congratulations-cards/img/new-home-claymation.webp', alt: 'A claymation card for a new home' },
] as const

export default function ReminderWelcome() {
  const partnerId = reminderPartnerFromPath(window.location.pathname) || 'gcu'
  const partner = partners[partnerId]
  const [quick, setQuick] = useState({ from: '', to: '', occasion: '' })
  const [quickError, setQuickError] = useState('')
  const [popularOccasions, setPopularOccasions] = useState<{ label: string; uses: number }[]>([])
  const [showOccasionList, setShowOccasionList] = useState(false)
  const [activeOccasion, setActiveOccasion] = useState(-1)
  const quickRefs = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null), occasion: useRef<HTMLInputElement>(null) }
  const occasionSuggestions = useMemo(() => buildOccasionSuggestions(quick.occasion, popularOccasions), [quick.occasion, popularOccasions])

  useEffect(() => { trackBrem('view') }, [])
  useEffect(() => {
    document.title = partner.documentTitle
    fetch(`${apiBase}/api/occasions`).then(response => response.ok ? response.json() : null)
      .then(data => { if (Array.isArray(data?.occasions)) setPopularOccasions(data.occasions) }).catch(() => {})
  }, [partner.documentTitle])
  useEffect(() => setActiveOccasion(-1), [quick.occasion])

  const updateQuick = (field: QuickField, value: string) => {
    setQuick(current => ({ ...current, [field]: value }))
    setQuickError('')
  }
  const focusQuick = (values = quick) => {
    const empty = (['from', 'to', 'occasion'] as QuickField[]).find(field => !values[field].trim())
    if (!empty) {
      document.getElementById('welcome-start')?.focus()
      return 'from'
    }
    quickRefs[empty].current?.focus()
    return empty
  }
  const creatorHref = () => {
    const params = new URLSearchParams(window.location.search)
    params.delete('welcome')
    params.set('utm_source', partner.source)
    params.set('create', '1')
    return `/?${params}`
  }
  const pickOccasion = (label: string) => {
    const next = { ...quick, occasion: label }
    setQuick(next)
    setQuickError('')
    setShowOccasionList(false)
    window.setTimeout(() => focusQuick(next), 50)
  }
  const submitQuick = (event: React.FormEvent) => {
    event.preventDefault()
    const from = quick.from.trim(), to = quick.to.trim(), occasion = quick.occasion.trim()
    if (!from || !to || !occasion) {
      setQuickError('Please fill in all three so Genie can get started.')
      focusQuick()
      return
    }
    try { localStorage.setItem(handoffStorageKey, JSON.stringify({ senderName: from, recipientName: to, occasion, at: Date.now() })) } catch { /* The creator still opens. */ }
    trackBrem('card_start')
    location.assign(creatorHref())
  }

  return <div className={`welcome welcome-c welcome-reminder welcome-reminder-${partnerId}`}>
    <a className="welcome-skip" href="#welcome-main">Skip to content</a>
    <header className="welcome-header">
      <a className="welcome-brand" href="/" aria-label="Card Genie home"><img src="/logo-mark.png" width="56" height="56" alt="" /><span>Card Genie</span></a>
      <nav aria-label="Welcome navigation"><button onClick={() => location.assign(`/?account=1&utm_source=${partner.source}`)}>Sign in</button></nav>
    </header>
    <main id="welcome-main">
      <section className="welcome-hero" aria-labelledby="welcome-heading">
        <div className="welcome-intro">
          <p className="welcome-reminder-hello">Welcome <span>{partner.hello}</span></p>
          <h1 id="welcome-heading">Send a personalized <em>card.</em></h1>
          <p className="welcome-lede">
            {partner.lede}
            <span className="welcome-reminder-next">{partner.next}</span>
          </p>
          <form className="welcome-quick" onSubmit={submitQuick} noValidate>
            <label>From<input ref={quickRefs.from} value={quick.from} onChange={event => updateQuick('from', event.target.value)} placeholder="Example: your name" autoComplete="given-name" maxLength={60} /></label>
            <label>To<input ref={quickRefs.to} value={quick.to} onChange={event => updateQuick('to', event.target.value)} placeholder="Example: Jamie" autoComplete="off" maxLength={60} /></label>
            <label className="welcome-quick-occasion">Occasion<input ref={quickRefs.occasion} value={quick.occasion}
              onChange={event => { updateQuick('occasion', event.target.value); setShowOccasionList(true) }}
              onFocus={() => setShowOccasionList(true)}
              onBlur={event => { const input = event.currentTarget; window.setTimeout(() => { if (document.activeElement !== input) setShowOccasionList(false) }, 150) }}
              onKeyDown={event => {
                const open = showOccasionList && occasionSuggestions.length > 0
                if (event.key === 'Escape') setShowOccasionList(false)
                else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault()
                  const step = event.key === 'ArrowDown' ? 1 : -1
                  setActiveOccasion(current => current < 0 && step < 0 ? occasionSuggestions.length - 1 : (current + step + occasionSuggestions.length) % occasionSuggestions.length)
                } else if (event.key === 'Enter' && open && occasionSuggestions[activeOccasion]) {
                  event.preventDefault()
                  pickOccasion(occasionSuggestions[activeOccasion])
                }
              }}
              placeholder="Start typing: birthday, thank you…" autoComplete="off" maxLength={60} role="combobox" aria-autocomplete="list"
              aria-controls="welcome-occasion-suggestions" aria-expanded={showOccasionList && occasionSuggestions.length > 0}
              aria-activedescendant={occasionSuggestions[activeOccasion] ? `welcome-occasion-${activeOccasion}` : undefined} />
              {showOccasionList && occasionSuggestions.length > 0 && <ul id="welcome-occasion-suggestions" role="listbox" aria-label="Occasions">
                {occasionSuggestions.map((label, index) => <li key={label} id={`welcome-occasion-${index}`} role="option" aria-selected={index === activeOccasion}>
                  <button type="button" tabIndex={-1} className={index === activeOccasion ? 'is-active' : undefined} onMouseDown={event => event.preventDefault()} onClick={() => pickOccasion(label)}>{label}</button>
                </li>)}
              </ul>}
            </label>
            {quickError && <p className="welcome-quick-error" role="alert">{quickError}</p>}
            <button className="welcome-primary welcome-start" id="welcome-start" type="submit">Start my card <span aria-hidden="true">→</span></button>
          </form>
          <p className="welcome-reassurance">Free to create and preview. No sign-up to get started.</p>
        </div>
      </section>

      <section className="welcome-occasions" aria-labelledby="occasion-picks-heading">
        <div className="welcome-section-heading">
          <div>
            <p className="welcome-eyebrow">OR START FROM THE DAY</p>
            <h2 id="occasion-picks-heading">Pick an occasion</h2>
          </div>
          <p>Birthdays and anniversaries come up most. Pick one, or type another occasion above.</p>
        </div>
        <div className="welcome-occasion-grid">
          {occasionPicks.map(pick => {
            const selected = quick.occasion.trim().toLowerCase() === pick.label.toLowerCase()
            return <button key={pick.label} type="button" className={selected ? 'is-selected' : undefined} aria-pressed={selected} onClick={() => pickOccasion(pick.label)}>
              <img src={pick.image} alt={pick.alt} width="528" height="736" loading="lazy" />
              <span>{pick.label}</span>
            </button>
          })}
        </div>
      </section>
    </main>
    <footer className="welcome-footer">
      <a className="welcome-brand" href="/" aria-label="Card Genie home"><img src="/logo-mark.png" width="38" height="38" alt="" /><span>Card Genie</span></a>
      <p>A little thought. A little magic. A lot of you.</p>
      <nav aria-label="Footer"><a href="/faq/">FAQ</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a></nav>
    </footer>
  </div>
}
