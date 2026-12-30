import { DELIVERY_METHODS, SEND_PANEL_COPY } from '../shared/send-card-panel'
import { readLandingAssignment, trackLanding } from './landingExperiment'
import { trackBrem, trackReminder } from './partnerTraffic'
import { captureTrafficAttribution, channelLabel, isBremVisit, isReminderVisit, readTrafficAttribution } from './trafficAttribution'
import './Welcome.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode, TouchEvent as ReactTouchEvent } from 'react'
import { createPortal } from 'react-dom'
import { buildOccasionSuggestions, homeOccasionLinks } from './occasions'
import {
  clearConversionCheckPending,
  hasConversionCheckPending,
  markConversionCheckPending,
  reportCreditPurchaseConversions,
  trackFunnelConversion,
} from './adsConversions'
import {
  connectLampGenieRealtime,
  LAMP_GENIE_COMPLETE_LINE,
  type LampGenieRealtimeSession,
} from './lampGenieRealtime'
import './App.css'
import RemindersPanel from './Reminders'
import { accountPageFromPath, accountPages, accountSectionLinks } from './accountPages'
import { cardFirstName, remindersPageFromPath, remindersPlanFromPath } from './reminderPartner'
import {
  formatListPhone,
  holidaySpecialActive,
  insideLineFor,
  listSendProblem,
  parseHolidayList,
  readyHolidayRows,
  sendCreditCostForCount,
} from '../worker/holiday-list.js'
import { readHolidayListBytes } from '../worker/holiday-list-files.js'

type CardDetails = {
  recipientName: string
  recipientType: string
  senderName: string
  occasion: string
  tone: string
  length: string
  imageStyle: string
  keyDetails: string
}

type MessageLengthId = 'short' | 'medium' | 'long'

type MessageVariants = {
  short: string
  medium: string
  long: string
}

type GeneratedCard = {
  imageUrl: string
  message: string
  closing?: string
  messageVariants?: MessageVariants
  selectedLength?: MessageLengthId
  coverDetails?: Partial<CardDetails>
  messageDetails?: Partial<CardDetails>
}

const coverDetailFields: Array<[keyof CardDetails, string]> = [
  ['recipientName', 'Recipient'],
  ['recipientType', 'Who they are to you'],
  ['occasion', 'Occasion'],
  ['tone', 'Tone'],
  ['imageStyle', 'Image style'],
  ['keyDetails', 'What to say or show'],
]
const insideDetailFields: Array<[keyof CardDetails, string]> = [
  ['recipientName', 'Recipient'],
  ['recipientType', 'Who they are to you'],
  ['occasion', 'Occasion'],
  ['tone', 'Tone'],
  ['keyDetails', 'What to say or show'],
]
const relationFieldLabel = 'Who are they to you?'
const keyDetailsFieldLabel = 'What should the card say or show?'

type SharedCard = {
  id: string
  shareUrl: string
  details: Partial<CardDetails>
  card: GeneratedCard
  greeting?: string
  signature?: string
  coverVideoUrl?: string
}

const CARD_COVER_WIDTH = 1056
const CARD_COVER_HEIGHT = 1472
const PRINT_CARD_WIDTH = 1504
const PRINT_CARD_HEIGHT = 2096

type ExperienceStep = 'envelope' | 'envelopeFlip' | 'envelopeBack' | 'opening' | 'front' | 'cardOpening' | 'inside'
type EditorTab = 'front' | 'inside'
type CoverRefinementMode = 'revise' | 'new'
type DeliveryMethod = 'email' | 'text'
type ArtistPayoutReport = {
  quarter: string
  currentQuarter: string
  centsPerSend: number
  totalSends: number
  totalCents: number
  artists: {
    artistId: number | null
    storeId: number | null
    artist: string
    artistUrl: string | null
    sends: number
    cents: number
    cards: string[]
    cardSends?: { pid: string; sends: number }[]
  }[]
}

const artistCardSends = (row: ArtistPayoutReport['artists'][number]) =>
  row.cardSends ?? row.cards.map((pid) => ({ pid, sends: 0 }))

type DeliveryLog = {
  id: string
  method: DeliveryMethod
  destination: string
  status: 'Sent' | 'Failed'
  message: string
  createdAt: string
}

type ReferencePhoto = {
  id: string
  name: string
  dataUrl: string
}

type SavedRecipient = {
  id: string
  name: string
  relation: string
  email: string
  phoneE164: string
  mailingAddress: MailingAddress | null
  keyDetails: string
  tone: string
  imageStyle: string
  birthday: string
  anniversary: string
  notes: string
  photoCount: number
  cardsCount: number
  lastOccasion: string
  lastSentAt: string
}

type AutoFilledRecipient = {
  id: string
  name: string
  details: Partial<CardDetails>
  delivery: string
  shipLine1: string
}

type RecipientDraft = {
  name: string
  relation: string
  email: string
  phone: string
  mailing: MailingAddress
  keyDetails: string
  birthday: string
  anniversary: string
  notes: string
}

type InterviewMessage = {
  role: 'assistant' | 'user'
  content: string
}

type InterviewSpeechRecognition = {
  continuous: boolean
  interimResults: boolean
  lang: string
  maxAlternatives?: number
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((event: InterviewSpeechRecognitionEvent) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
}

type InterviewSpeechRecognitionEvent = {
  resultIndex: number
  results: ArrayLike<{
    isFinal: boolean
    0: { transcript: string }
  }>
}

const interviewQuickGreeting =
  'Tell me about the card you want to create — who it’s for, who it’s from, the occasion, and any details or memories.'

const interviewChatGreeting =
  'Hi! Tell me about the card you want — who it’s for, who it’s from, the occasion, and any details or memories to include.'

type InterviewMode = 'quick' | 'chat'
type LampGeniePhase = 'preparing' | 'speaking' | 'get-ready' | 'your-turn' | 'listening' | 'thinking'
const lampGeniePhaseCopy: Record<LampGeniePhase, { title: string; hint: string }> = {
  preparing: { title: 'Genie is getting ready…', hint: 'Please wait. Genie will say hello first.' },
  speaking: { title: 'Genie is talking…', hint: 'Listen. Your turn is next.' },
  'get-ready': { title: 'Get ready…', hint: 'Your turn in a moment.' },
  'your-turn': { title: 'Your turn — talk now', hint: 'Pause when you’re done and Genie will reply.' },
  listening: { title: 'Listening…', hint: 'Pause when you’re done.' },
  thinking: { title: 'Genie is thinking…', hint: 'Hang tight.' },
}
// Status lines the Lamp Genie banner already shows; errors and other notices still appear below.
const routineLampGenieNotices = new Set([
  'Connecting secure voice…',
  'Allow the microphone once — Genie will keep listening for this chat.',
  'Genie is about to say hello…',
  'Your turn — talk when you’re ready. Genie will wait.',
  'Got it — Genie is thinking…',
])

const greetingForInterviewMode = (mode: InterviewMode) =>
  mode === 'chat' ? interviewChatGreeting : interviewQuickGreeting

const interviewVoicePauseMs = 3200
/** After interim speech with no final result, treat the turn as finished. */
const interviewInterimFinalizeMs = 2800

let genieSpeechAudio: HTMLAudioElement | null = null
/** Kept across plays so iOS can reuse an unlocked audio element mid-conversation. */
let genieSpeechPlayer: HTMLAudioElement | null = null
/** ~10% faster than default Genie TTS playback. */
const genieSpeechPlaybackRate = 1.1
/** Session cache so we don’t re-call getUserMedia (Chrome’s “Microphone access allowed” toast). */
let microphoneAccessKnown: 'granted' | 'denied' | null = null
/** One long MediaStream for Chrome Lamp Genie — never stop/restart mid-chat. */
let interviewMicStream: MediaStream | null = null

const releaseInterviewMicStream = () => {
  if (!interviewMicStream) {
    return
  }
  for (const track of interviewMicStream.getTracks()) {
    try {
      track.stop()
    } catch {
      // Ignore.
    }
  }
  interviewMicStream = null
}

const interviewMicStreamIsLive = () =>
  Boolean(interviewMicStream?.getTracks().some((track) => track.readyState === 'live'))

const queryMicrophonePermission = async (): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> => {
  try {
    const permissions = navigator.permissions
    if (!permissions?.query) {
      return 'unknown'
    }
    const status = await permissions.query({ name: 'microphone' as PermissionName })
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state
    }
  } catch {
    // Safari and some browsers reject microphone permission queries.
  }
  return 'unknown'
}

/**
 * Chrome Lamp Genie uses holdStream:true (one MediaStream for the whole chat).
 * Safari SpeechRecognition path still grants then releases so SR can own the mic.
 */
const ensureMicrophoneAccess = async (
  options?: { holdStream?: boolean },
): Promise<'granted' | 'denied' | 'unsupported'> => {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported'
  }

  if (options?.holdStream && interviewMicStreamIsLive()) {
    microphoneAccessKnown = 'granted'
    return 'granted'
  }

  if (!options?.holdStream && microphoneAccessKnown === 'granted') {
    return 'granted'
  }
  if (microphoneAccessKnown === 'denied') {
    return 'denied'
  }

  const permission = await queryMicrophonePermission()
  if (permission === 'denied') {
    microphoneAccessKnown = 'denied'
    return 'denied'
  }

  if (!options?.holdStream && permission === 'granted') {
    microphoneAccessKnown = 'granted'
    return 'granted'
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
      },
    })
    if (options?.holdStream) {
      releaseInterviewMicStream()
      interviewMicStream = stream
    } else {
      for (const track of stream.getTracks()) {
        try {
          track.stop()
        } catch {
          // Ignore.
        }
      }
    }
    microphoneAccessKnown = 'granted'
    return 'granted'
  } catch {
    microphoneAccessKnown = 'denied'
    if (options?.holdStream) {
      releaseInterviewMicStream()
    }
    return 'denied'
  }
}

const pickInterviewRecorderMimeType = () => {
  if (typeof MediaRecorder === 'undefined') {
    return ''
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/aac',
    'audio/ogg;codecs=opus',
  ]
  return candidates.find((type) => {
    try {
      return MediaRecorder.isTypeSupported(type)
    } catch {
      return false
    }
  }) || ''
}

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error || new Error('Unable to read audio chunk.'))
    reader.readAsDataURL(blob)
  })

const isJunkInterviewTranscript = (text: string) => {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (trimmed.length < 2) {
    return true
  }
  const lower = trimmed.toLowerCase()
  return /^(thanks for watching[.!]?|thank you[.!]?|thanks[.!]?|please subscribe[.!]?|bye[.!]?|you|the end[.!]?|music|applause)$/i.test(
    lower,
  )
}

const transcribeInterviewAudioChunk = async (blob: Blob, prompt = '') => {
  if (blob.size < 1200) {
    return ''
  }
  const audioBase64 = await blobToBase64(blob)
  const response = await fetch(apiUrl('/api/card-interview-transcribe'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: blob.type || 'audio/webm',
      prompt: prompt.slice(0, 240),
    }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = String((data as { error?: string }).error || 'Unable to transcribe that audio.')
    // Incomplete MediaRecorder slices often trigger OpenAI “Invalid file format” — skip quietly.
    if (/invalid file format|unsupported|corrupt|empty/i.test(message)) {
      return ''
    }
    throw new Error(message)
  }
  return String((data as { text?: string }).text || '')
    .replace(/\s+/g, ' ')
    .trim()
}

const getInterviewSpeechRecognition = () => {
  const speechWindow = window as Window & {
    SpeechRecognition?: new () => InterviewSpeechRecognition
    webkitSpeechRecognition?: new () => InterviewSpeechRecognition
  }
  const SpeechRecognitionCtor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition
  return SpeechRecognitionCtor ? new SpeechRecognitionCtor() : null
}

const initialDetails: CardDetails = {
  recipientName: '',
  recipientType: '',
  senderName: '',
  occasion: '',
  tone: 'Heartfelt',
  length: 'Medium, 20-40 words',
  imageStyle: 'AI chooses the best style for this card',
  keyDetails: '',
}

const toneOptions = ['Heartfelt', 'Playful', 'Elegant', 'Funny', 'Romantic', 'Encouraging', 'Business']
const messageLengthChoices: Array<{ id: MessageLengthId; label: string }> = [
  { id: 'short', label: 'Short' },
  { id: 'medium', label: 'Medium' },
  { id: 'long', label: 'Long' },
]
const styleOptions = [
  'AI chooses the best style for this card',
  'Photorealistic warm portrait photography',
  'Premium editorial illustration',
  'Watercolor greeting card illustration',
  'Comic book art',
  'Whimsical storybook illustration',
  'Animated 3D family-film style',
  'Minimal modern flat vector art',
  'Elegant botanical paper-cut style',
  'Cozy hand-drawn colored pencil',
  'Retro travel poster style',
  'Claymation-inspired 3D scene',
  'Luxury foil and paper collage',
  'Soft pastel nursery-book illustration',
  'Bold graphic poster art',
  'Vintage greeting card illustration',
]
const styleSampleFiles: Record<string, string> = {
  'Photorealistic warm portrait photography': 'style-photorealistic.webp',
  'Premium editorial illustration': 'style-editorial.webp',
  'Watercolor greeting card illustration': 'style-watercolor.webp',
  'Comic book art': 'style-comic.webp',
  'Whimsical storybook illustration': 'style-storybook.webp',
  'Animated 3D family-film style': 'style-3d-film.webp',
  'Minimal modern flat vector art': 'style-vector.webp',
  'Elegant botanical paper-cut style': 'style-papercut.webp',
  'Cozy hand-drawn colored pencil': 'style-pencil.webp',
  'Retro travel poster style': 'style-poster.webp',
  'Claymation-inspired 3D scene': 'style-claymation.webp',
  'Luxury foil and paper collage': 'style-collage.webp',
  'Soft pastel nursery-book illustration': 'style-nursery.webp',
  'Bold graphic poster art': 'style-graphic.webp',
  'Vintage greeting card illustration': 'style-vintage.webp',
}
const initialCreditBalance = 0
const creditStorageKey = 'cardGenieCredits'
const formDraftStorageKey = 'cardGenieFormDraft'
const welcomeHandoffStorageKey = 'cardGenieWelcomeHandoff'

type AdminReview = {
  id: string
  createdAt: string
  name?: string
  rating?: number | null
  comment: string
  source?: string
  status?: string
  email?: string
  preferredName?: string
  thankedAt?: string
}

/** Default thank-you email for an approved review, tuned to its star rating; the admin edits it before sending. */
const reviewThanksDraft = (review: AdminReview) => {
  const firstName = String(review.preferredName || review.name || '').trim().split(/\s+/)[0] || 'there'
  const suggestionsLink = 'https://www.card-genie.com/?contact=suggestions'
  const supportLink = 'https://www.card-genie.com/?contact=general'
  const signOff = 'Victor\nCard Genie'
  const rating = Number(review.rating) || 0
  if (rating >= 5) {
    return {
      subject: 'Thank you for your 5-star review!',
      message: `Hi ${firstName},\n\nThank you so much for your 5-star review of Card Genie. It truly made our day.\n\nWe're still in the early launch phase, so your ideas mean a lot to us. If there are any improvements or features you'd love to see, we'd really appreciate your suggestions:\n${suggestionsLink}\n\nThanks again for being one of our first customers.\n\n${signOff}`,
    }
  }
  if (rating === 4) {
    return {
      subject: 'Thank you for your review!',
      message: `Hi ${firstName},\n\nThank you for your 4-star review of Card Genie. We're glad you enjoyed it.\n\nWe're still in the early launch phase, and we'd love to know what would have made it a 5. Any ideas or suggestions are welcome:\n${suggestionsLink}\n\nThanks again for trying Card Genie.\n\n${signOff}`,
    }
  }
  if (rating === 3) {
    return {
      subject: 'Thank you for your honest review',
      message: `Hi ${firstName},\n\nThank you for taking the time to review Card Genie. Honest feedback like yours is exactly what helps us improve.\n\nWe're still in the early launch phase, so we'd really like to hear what fell short and what we could do better:\n${suggestionsLink}\n\nThanks again,\n\n${signOff}`,
    }
  }
  if (rating >= 1) {
    return {
      subject: "We're sorry Card Genie fell short",
      message: `Hi ${firstName},\n\nThank you for your review, and I'm sorry Card Genie didn't live up to what you expected.\n\nWe're still in the early launch phase and want to get this right. Could you tell us what went wrong? If it involved a card, credits, or a charge, we'll make it right:\n${supportLink}\n\nThank you for giving us a chance,\n\n${signOff}`,
    }
  }
  return {
    subject: 'Thank you for your feedback',
    message: `Hi ${firstName},\n\nThank you for sharing your thoughts about Card Genie.\n\nWe're still in the early launch phase, so any ideas or suggestions are very welcome:\n${suggestionsLink}\n\nThanks again,\n\n${signOff}`,
  }
}
// Matches the server's photo rejection message prefix (photoRejectionMessage in worker/index.js).
const isPhotoRejection = (message: string) => /^(This photo|One of the photos) could not be used\./.test(message)
const formDraftMaxAgeMs = 7 * 24 * 60 * 60 * 1000
const finishedFormDraftMaxAgeMs = 12 * 60 * 60 * 1000
const formDraftVersion = 1 as const
const interviewSessionStorageKey = 'cardGenieInterviewSession'
const interviewSessionMaxAgeMs = 12 * 60 * 60 * 1000
const interviewSessionVersion = 1 as const
const sendCreditCostSingle = 3
const maxDeliveryRecipients = 10
const coverRevisionCost = 1
const coverAnimationCreditCost = 3
const aiCopyCost = 1
const printCardCreditCost = 10
const printCardPriceUsd = 5
const generationSteps = [
  { label: 'Writing your message', until: 30 },
  { label: 'Painting the cover', until: 85 },
  { label: 'Almost ready', until: Infinity },
]
const generationProgressCeiling = 95
const generationProgressTimeConstantMs = 22000
const usStateOptions = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY',
  'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH',
  'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const
const defaultPrintMailFrom = {
  name: 'Card Genie',
  line1: '154 East Prospect Ave',
  line2: '',
  city: 'Danville',
  state: 'CA',
  zip: '94526',
  country: 'US' as const,
}
type MailingAddress = {
  name: string
  line1: string
  line2: string
  city: string
  state: string
  zip: string
  country: 'US'
}
type PrintOrderStep = 'closed' | 'ship-to' | 'mail-from' | 'review'
type FeedbackSource = 'post_send' | 'account' | 'footer' | 'email_copy' | 'email_print' | 'email_followup'
const emailFeedbackSources: FeedbackSource[] = ['email_copy', 'email_print', 'email_followup']
type PublicReview = { id: string; name: string; rating: number | null; comment: string; createdAt: string }
type AdminCostSummary = {
  days: number
  startDay: string
  endDay: string
  cost: number
  revenue: number
  net: number
  cardsCreated: number
  costPerCard: number | null
  categories: Record<string, { cost: number; units: number }>
  detail: Record<string, number>
}
type AdminCosts = {
  today: string
  trackingStartedOn: string | null
  earliestDay: string
  unitPrices: Record<string, number>
  categoryInfo: Array<{ id: string; label: string; unitLabel: string }>
  summaries: Record<'today' | 'last7' | 'last30' | 'month', AdminCostSummary>
  daily: Array<{
    day: string
    tracked: boolean
    cost: number
    revenue: number
    net: number
    cardsCreated: number
    categories: Record<string, number>
  }>
}
const adminCostColumns = [
  { id: 'today', label: 'Today' },
  { id: 'last7', label: 'Last 7 days' },
  { id: 'last30', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
] as const
const adminCostDashboards = [
  { label: 'OpenAI', url: 'https://platform.openai.com/usage' },
  { label: 'Twilio', url: 'https://console.twilio.com' },
  { label: 'Cloudflare', url: 'https://dash.cloudflare.com' },
  { label: 'SendGrid', url: 'https://app.sendgrid.com' },
  { label: 'Stripe', url: 'https://dashboard.stripe.com' },
]

const emptyMailingAddress = (): MailingAddress => ({
  name: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  zip: '',
  country: 'US',
})

const isMailingAddressBlank = (address?: MailingAddress | null) => {
  if (!address) {
    return true
  }
  return ![address.name, address.line1, address.line2, address.city, address.state, address.zip]
    .map((part) => String(part || '').trim())
    .some(Boolean)
}

const isCompleteMailingAddress = (address?: MailingAddress | null): address is MailingAddress =>
  Boolean(
    address &&
      [address.name, address.line1, address.city, address.state, address.zip].every((part) =>
        String(part || '').trim(),
      ),
  )

const normalizeAddressCompareKey = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

const isDefaultPrintMailFromAddress = (address?: MailingAddress | null) => {
  if (!address || isMailingAddressBlank(address)) {
    return true
  }
  return (
    normalizeAddressCompareKey(address.name) === normalizeAddressCompareKey(defaultPrintMailFrom.name) &&
    normalizeAddressCompareKey(address.line1) === normalizeAddressCompareKey(defaultPrintMailFrom.line1) &&
    normalizeAddressCompareKey(address.line2) === normalizeAddressCompareKey(defaultPrintMailFrom.line2) &&
    normalizeAddressCompareKey(address.city) === normalizeAddressCompareKey(defaultPrintMailFrom.city) &&
    normalizeAddressCompareKey(address.state) === normalizeAddressCompareKey(defaultPrintMailFrom.state) &&
    String(address.zip || '').trim().replace(/\s+/g, '') === defaultPrintMailFrom.zip
  )
}

const formatMailingAddressLines = (address: MailingAddress) =>
  [
    address.name,
    address.line1,
    address.line2.trim() || null,
    `${address.city}, ${address.state} ${address.zip}`,
  ]
    .filter(Boolean)
    .join('\n')

const formatAccountMailingAddress = (address?: Record<string, unknown> | MailingAddress | null) => {
  if (!address || typeof address !== 'object') {
    return ''
  }
  const name = String(address.name || '').trim()
  const line1 = String(address.line1 || '').trim()
  const line2 = String(address.line2 || '').trim()
  const city = String(address.city || '').trim()
  const state = String(address.state || '').trim()
  const zip = String(address.zip || '').trim()
  const cityLine = [city, state].filter(Boolean).join(', ') + (zip ? ` ${zip}` : '')
  return [name, line1, line2 || null, cityLine.trim() || null].filter(Boolean).join('\n')
}

const validateMailingAddress = (address: MailingAddress, label: string) => {
  const name = address.name.trim()
  const line1 = address.line1.trim()
  const line2 = address.line2.trim()
  const city = address.city.trim()
  const state = address.state.trim().toUpperCase()
  const zip = address.zip.trim().replace(/\s+/g, '')

  if (!name) {
    return { ok: false as const, message: `Enter the ${label} name.` }
  }
  if (!line1) {
    return { ok: false as const, message: `Enter the ${label} street address.` }
  }
  if (!city) {
    return { ok: false as const, message: `Enter the ${label} city.` }
  }
  if (!(usStateOptions as readonly string[]).includes(state)) {
    return { ok: false as const, message: `Choose a valid ${label} US state.` }
  }
  if (!/^\d{5}(-\d{4})?$/.test(zip)) {
    return { ok: false as const, message: `Enter a valid ${label} ZIP code.` }
  }

  return {
    ok: true as const,
    value: {
      name,
      line1,
      line2,
      city,
      state,
      zip,
      country: 'US' as const,
    },
  }
}

const getSendCreditCost = (recipientCount: number) => sendCreditCostForCount(recipientCount)
const scheduleMinLeadMs = 15 * 60 * 1000
const scheduleMaxLeadMs = 365 * 24 * 60 * 60 * 1000
const padTwo = (value: number) => String(value).padStart(2, '0')
const toDateInputValue = (date: Date) => `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`
const toTimeInputValue = (date: Date) => `${padTwo(date.getHours())}:${padTwo(date.getMinutes())}`
const defaultScheduleDate = () => {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(9, 0, 0, 0)
  return date
}
const parseLocalSchedule = (dateValue: string, timeValue: string) => {
  const [year, month, day] = dateValue.split('-').map(Number)
  const [hours, minutes] = timeValue.split(':').map(Number)
  if (![year, month, day, hours, minutes].every(Number.isFinite)) {
    return null
  }
  const date = new Date(year, month - 1, day, hours, minutes, 0, 0)
  return Number.isNaN(date.getTime()) ? null : date
}
const scheduleTimeProblem = (date: Date | null) => {
  if (!date) {
    return 'Choose a date and time to send the card.'
  }
  const lead = date.getTime() - Date.now()
  if (lead < scheduleMinLeadMs) {
    return 'Choose a time at least 15 minutes from now.'
  }
  if (lead > scheduleMaxLeadMs) {
    return 'Choose a date within the next year.'
  }
  return ''
}
const formatScheduledAt = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  const day = date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}),
  })
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `${day} at ${time}`
}
const localTimeZoneLabel = () => {
  try {
    return (
      new Intl.DateTimeFormat([], { timeZoneName: 'short' })
        .formatToParts(new Date())
        .find((part) => part.type === 'timeZoneName')?.value || ''
    )
  } catch {
    return ''
  }
}

const adminPhoneNumbers = new Set(['+19259637453', '+19254511586'])
const creditPacks = [
  { id: '10', credits: 10, price: 5, priceId: 'price_1UFlLJ1GfvmAXQBhxxvROUc7' },
  { id: '21', credits: 21, price: 10, priceId: 'price_1UOrSv1GfvmAXQBhNrH4obMu' },
  { id: '53', credits: 53, price: 25, priceId: 'price_1UOrSv1GfvmAXQBhVEbCmhue' },
  { id: '108', credits: 108, price: 50, priceId: 'price_1UOk001GfvmAXQBhQujTCQ5s' },
  { id: '222', credits: 222, price: 100, priceId: 'price_1UOk001GfvmAXQBhmcR4DTMO' },
] as const

const parseCreditBalance = (value: unknown) => {
  if (value === null || value === undefined || value === '') {
    return null
  }

  const balance = Number(value)
  return Number.isFinite(balance) ? balance : null
}
const maxReferencePhotos = 3
const referencePhotoMaxEdge = 1280
const referencePhotoMinEdge = 240
const referencePhotoJpegQuality = 0.8
const maxReferencePhotoDataUrlLength = 480000

// Local .env leaves this blank so dev uses the Express server. A production build must still call the Worker.
const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? 'https://api.card-genie.com' : '')
).replace(/\/$/, '')
const loaderWishImageUrl = `${import.meta.env.BASE_URL}loader-wish.png`
if (typeof window !== 'undefined') {
  new Image().src = loaderWishImageUrl
}
const apiUrl = (path: string) => `${apiBaseUrl}${path}`

const galleryImageStyleLabel = (value?: string) =>
  String(value || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .join(' ')

const galleryLengthLabel = (value?: string) => {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
  if (/long/.test(raw)) return 'long'
  if (/short/.test(raw)) return 'short'
  if (/medium/.test(raw)) return 'medium'
  return ''
}

const stopGenieSpeech = () => {
  if (typeof window === 'undefined') {
    return
  }
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel()
  }
  if (genieSpeechAudio) {
    genieSpeechAudio.pause()
    try {
      genieSpeechAudio.currentTime = 0
    } catch {
      // Ignore.
    }
    // Never removeAttribute/load on the shared unlocked player — that re-locks autoplay
    // after a delayed mic Allow and forces the Hear Genie fallback.
    if (genieSpeechAudio !== genieSpeechPlayer) {
      try {
        genieSpeechAudio.removeAttribute('src')
        genieSpeechAudio.load()
      } catch {
        // Ignore.
      }
    }
    genieSpeechAudio = null
  }
}

const lampGenieVoiceStorageKey = 'cardGenieLampVoice'

/** OpenAI gpt-4o-mini-tts voices Lamp Genie can use. */
const lampGenieVoiceOptions = [
  { id: 'echo', label: 'Echo', blurb: 'Smooth mid-tone (default)' },
  { id: 'coral', label: 'Coral', blurb: 'Warm & friendly' },
  { id: 'nova', label: 'Nova', blurb: 'Bright & clear' },
  { id: 'shimmer', label: 'Shimmer', blurb: 'Soft & expressive' },
  { id: 'sage', label: 'Sage', blurb: 'Calm & steady' },
  { id: 'alloy', label: 'Alloy', blurb: 'Neutral & even' },
  { id: 'fable', label: 'Fable', blurb: 'Storyteller feel' },
  { id: 'onyx', label: 'Onyx', blurb: 'Deeper & grounded' },
  { id: 'ash', label: 'Ash', blurb: 'Soft-spoken' },
  { id: 'ballad', label: 'Ballad', blurb: 'Warm narrative' },
  { id: 'verse', label: 'Verse', blurb: 'Light & lively' },
] as const

type LampGenieVoiceId = (typeof lampGenieVoiceOptions)[number]['id']

const defaultLampGenieVoice: LampGenieVoiceId = 'echo'

const isLampGenieVoiceId = (value: unknown): value is LampGenieVoiceId =>
  typeof value === 'string' && lampGenieVoiceOptions.some((entry) => entry.id === value)

const readStoredLampGenieVoice = (): LampGenieVoiceId => {
  if (typeof window === 'undefined') {
    return defaultLampGenieVoice
  }
  try {
    const stored = window.localStorage.getItem(lampGenieVoiceStorageKey)
    if (isLampGenieVoiceId(stored)) {
      return stored
    }
  } catch {
    // Ignore storage failures.
  }
  return defaultLampGenieVoice
}

const persistLampGenieVoice = (voice: LampGenieVoiceId) => {
  if (typeof window === 'undefined') {
    return
  }
  try {
    window.localStorage.setItem(lampGenieVoiceStorageKey, voice)
  } catch {
    // Ignore storage failures.
  }
}

const lampGenieVoiceLabel = (voice: LampGenieVoiceId) =>
  lampGenieVoiceOptions.find((entry) => entry.id === voice)?.label || voice

const speakGenieBrowserFallback = (spoken: string, onSpeakingStart?: () => void) =>
  new Promise<boolean>((resolve) => {
    if (!window.speechSynthesis) {
      resolve(false)
      return
    }

    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(spoken)
    utterance.lang = 'en-US'
    utterance.rate = 1.02 * genieSpeechPlaybackRate
    utterance.pitch = 1.05
    const voices = window.speechSynthesis.getVoices()
    const voice =
      voices.find(
        (entry) =>
          entry.lang.toLowerCase().startsWith('en') &&
          /samantha|google us english|natural|premium|enhanced/i.test(entry.name),
      ) || voices.find((entry) => entry.lang.toLowerCase().startsWith('en'))
    if (voice) {
      utterance.voice = voice
    }

    let settled = false
    let started = false
    let keepAlive = 0
    let safety = 0
    const finish = () => {
      if (settled) {
        return
      }
      settled = true
      window.clearInterval(keepAlive)
      window.clearTimeout(safety)
      resolve(started)
    }
    utterance.onstart = () => {
      started = true
      onSpeakingStart?.()
    }
    utterance.onend = finish
    utterance.onerror = finish
    keepAlive = window.setInterval(() => {
      if (settled || !window.speechSynthesis.speaking) {
        window.clearInterval(keepAlive)
        return
      }
      window.speechSynthesis.resume()
    }, 4000)
    safety = window.setTimeout(finish, Math.min(30000, 2500 + spoken.length * 70))
    try {
      window.speechSynthesis.speak(utterance)
    } catch {
      finish()
    }
  })

const speakGenieAloud = async (
  text: string,
  voiceOverride?: LampGenieVoiceId,
  onSpeakingStart?: () => void,
  prefetchedBlob?: Blob | null,
): Promise<boolean> => {
  const spoken = text.replace(/\s+/g, ' ').trim()
  if (!spoken || typeof window === 'undefined') {
    return false
  }

  stopGenieSpeech()
  const voice = voiceOverride && isLampGenieVoiceId(voiceOverride) ? voiceOverride : readStoredLampGenieVoice()

  const playBlob = (blob: Blob) =>
    new Promise<boolean>((resolve) => {
      const objectUrl = URL.createObjectURL(blob)
      const audio = ensureGenieSpeechPlayer() || new Audio()
      genieSpeechAudio = audio
      let started = false
      let settled = false
      const markStarted = () => {
        if (started) {
          return
        }
        started = true
        onSpeakingStart?.()
      }
      const finish = (played: boolean) => {
        if (settled) {
          return
        }
        settled = true
        if (genieSpeechAudio === audio) {
          genieSpeechAudio = null
        }
        URL.revokeObjectURL(objectUrl)
        resolve(played)
      }
      audio.onplay = markStarted
      audio.onplaying = markStarted
      audio.onended = () => finish(true)
      audio.onerror = () => finish(started)
      try {
        audio.playbackRate = genieSpeechPlaybackRate
      } catch {
        // Ignore browsers that reject playbackRate before load.
      }
      audio.src = objectUrl
      void audio
        .play()
        .then(() => {
          try {
            audio.playbackRate = genieSpeechPlaybackRate
          } catch {
            // Ignore.
          }
          markStarted()
        })
        .catch(async () => {
          const fallbackPlayed = await speakGenieBrowserFallback(spoken, onSpeakingStart)
          finish(fallbackPlayed)
        })
    })

  if (prefetchedBlob && prefetchedBlob.size > 0) {
    return playBlob(prefetchedBlob)
  }

  try {
    const response = await fetch(apiUrl('/api/card-interview-speak'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: spoken, voice }),
    })
    if (response.ok) {
      const blob = await response.blob()
      const contentType = response.headers.get('content-type') || blob.type || ''
      if (blob.size > 0 && (/audio\//i.test(contentType) || !contentType.includes('json'))) {
        return playBlob(blob)
      }
    }
  } catch {
    // Fall back to browser speech below.
  }

  return speakGenieBrowserFallback(spoken, onSpeakingStart)
}

const isLocalApiDev = import.meta.env.DEV && !apiBaseUrl

const localShareUrl = (cardId: string) =>
  `${window.location.origin}/?card=${encodeURIComponent(cardId)}`
const hostedApiMessage =
  'This online demo needs a deployed API server before Card Genie can generate cards. Run it locally with the Express server, or connect VITE_API_BASE_URL to a hosted backend.'
const getSharedCardId = () => {
  const queryId = new URLSearchParams(window.location.search).get('card')

  if (queryId) {
    return queryId
  }

  const pathMatch = window.location.pathname.match(/^\/c\/([^/]+)\/?$/)
  return pathMatch ? decodeURIComponent(pathMatch[1]) : null
}
const staticPageRedirects: Record<string, string> = {
  '/privacy': '/privacy/index.html',
  '/privacy/': '/privacy/index.html',
  '/sms-opt-in': '/sms-opt-in/index.html',
  '/sms-opt-in/': '/sms-opt-in/index.html',
  '/styles': '/styles/index.html',
  '/styles/': '/styles/index.html',
  '/faq': '/faq/index.html',
  '/faq/': '/faq/index.html',
  '/terms': '/terms/index.html',
  '/terms/': '/terms/index.html',
}

const contactTopics = [
  {
    slug: 'general',
    label: 'General questions',
    hint: 'How can we help? If it’s about a card or printed order, include the recipient’s name and about when you sent it.',
  },
  {
    slug: 'billing',
    label: 'Credits and Billing',
    hint: 'What happened, about when, and the amount charged? Please don’t include full card numbers.',
  },
  {
    slug: 'privacy',
    label: 'Privacy',
    hint: 'Questions about your information, or want a copy of it or have it deleted? Include the phone number or email you use with Card Genie.',
  },
  {
    slug: 'suggestions',
    label: 'Suggestions',
    hint: 'We’d love to hear it — a new occasion, a style, a feature, or anything that would make Card Genie better.',
  },
  {
    slug: 'other',
    label: 'Other',
    hint: 'Tell us what’s on your mind.',
  },
]

const invitationOccasionPattern = /\binvit(?:e|es|ation|ations)\b|\bsave[\s-]+the[\s-]+date\b/i


const defaultKeyDetailsExample =
  'Example: Thank our neighbor Linda for watching our dog Biscuit all week. Show Biscuit napping on her porch swing.'

const keyDetailsExamples: { pattern: RegExp; example: string }[] = [
  {
    pattern: /\bpet\b.*\b(sympathy|loss|memorial)\b|\b(sympathy|loss)\b.*\bpet\b/i,
    example:
      'Example: Tell the Parkers we’re so sorry about Max, the happiest golden retriever on the block. Show him running through a sunny field.',
  },
  {
    pattern: /\bwork\s+anniversary\b|\bpromotion\b|\bnew\s+job\b|\bwelcome\s+to\s+the\s+team\b/i,
    example:
      'Example: Congratulate Priya on her new job at the children’s hospital. Show her walking in on day one with a coffee and a big smile.',
  },
  {
    pattern: /\bb(irth)?day\b|\bbday\b|\bturning\s+\d+/i,
    example:
      'Example: Happy 70th to my dad. Thank him for teaching me to fish, and show him on his old green boat at sunrise with a coffee in hand.',
  },
  {
    pattern: /\bthank/i,
    example: defaultKeyDetailsExample,
  },
  {
    pattern: /\banniversary\b/i,
    example:
      'Example: Celebrate 25 years with my wife. Mention our first date at the taco truck, and show us dancing in the kitchen.',
  },
  {
    pattern: /\bget\s+well\b|\bfeel\s+better\b|\brecover/i,
    example:
      'Example: Tell my coworker Sam we miss him and the office is too quiet. Show his desk plant waiting for him with a “get well soon” sign.',
  },
  {
    pattern: /\bsympathy\b|\bcondolence|\bloss\b|\bmemorial\b|\bpassing\b/i,
    example:
      'Example: Let Maria know we’re thinking of her and remember her mom’s lemon cake at every party. Show a quiet garden with lemon trees.',
  },
  {
    pattern: /\bgraduat/i,
    example:
      'Example: Congratulate my son on finishing nursing school. Tell him how proud we are, and show him in scrubs tossing his cap.',
  },
  {
    pattern: /\bwedding\b|\bengage/i,
    example:
      'Example: Congratulate Jess and Andre, who met in a rock-climbing class. Wish them a lifetime of adventures, and show them on a mountain top at sunset.',
  },
  {
    pattern: /\bbaby\b|\bbirth\b|\bnewborn\b/i,
    example:
      'Example: Welcome baby Theo to the Nguyen family. Show a tiny baby in a fox onesie with his big sister peeking in.',
  },
  {
    pattern: /\bretire/i,
    example:
      'Example: Congratulate Linda on 32 years of teaching third grade. Thank her for the students she inspired, and show her in a hammock with a stack of books.',
  },
  {
    pattern: /\bmother|\bmom\b|\bmum\b/i,
    example:
      'Example: Happy Mother’s Day to my mom. Thank her for the Sunday pancakes and the advice I still use, and show her in her garden with her roses.',
  },
  {
    pattern: /\bfather|\bdad\b/i,
    example:
      'Example: Happy Father’s Day to my dad. Thank him for every Saturday at the ballpark, and show him at the grill in his favorite Giants cap.',
  },
  {
    pattern: /\bvalentine|\blove\s+you\b/i,
    example:
      'Example: Tell my husband I’d still pick him every time. Show the two of us sharing spaghetti at the little Italian place where we met.',
  },
  {
    pattern: /\bchristmas\b|\bholiday|\bhanukkah\b|\bnew\s+year\b/i,
    example:
      'Example: Wish the Johnson family a cozy holiday season from all of us. Show our two kids and the dog in matching sweaters by the tree.',
  },
  {
    pattern: /\bteacher\b|\bnurse\b|\bappreciation\b/i,
    example:
      'Example: Thank Ms. Rivera for helping my daughter fall in love with reading this year. Show a classroom reading corner full of books and paper stars.',
  },
  {
    pattern: /\bcongrat/i,
    example:
      'Example: Congratulate my best friend Dana on finishing her first marathon. Show her crossing the finish line with her arms in the air.',
  },
  {
    pattern: /\bjust\s+because\b|\bthinking\s+of\s+you\b|\bmiss\s+you\b|\bfriendship\b/i,
    example:
      'Example: Tell my sister I miss our late-night talks. Show two mugs of cocoa on a cozy porch under the stars.',
  },
]

function keyDetailsExampleFor(occasion: string) {
  const trimmed = occasion.trim()
  if (!trimmed) return defaultKeyDetailsExample
  return keyDetailsExamples.find((entry) => entry.pattern.test(trimmed))?.example ?? defaultKeyDetailsExample
}

const invitationDetailsTemplate = [
  'Celebrating: ',
  'Hosted by: ',
  'Date and time: ',
  'Place and address: ',
  'RSVP to (and by when): ',
  'Other details (theme, dress code, what to bring): ',
].join('\n')


const companyAddressLines = ['Card-Genie.com', '154 East Prospect Avenue', 'Suite B', 'Danville, CA 94526']
const accountSessionStorageKey = 'cardGenieAccountSession'
// Private per-card keys from the server; this browser needs them to change, send or print cards it made.
const cardEditKeysStorageKey = 'cardGenieCardEditKeys'
const maxStoredCardEditKeys = 100

const readCardEditKeys = (): Record<string, string> => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(cardEditKeysStorageKey) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const cardEditKeyFor = (cardId?: string | null) => (cardId ? readCardEditKeys()[cardId] || '' : '')

const rememberCardEditKey = (cardId: string, editKey: string) => {
  try {
    const keys = readCardEditKeys()
    delete keys[cardId]
    keys[cardId] = editKey
    const recent = Object.entries(keys).slice(-maxStoredCardEditKeys)
    window.localStorage.setItem(cardEditKeysStorageKey, JSON.stringify(Object.fromEntries(recent)))
  } catch {
    // Private browsing can block storage; the signed-in owner can still edit.
  }
}
const preferredNamePromptStorageKey = (phoneE164: string) =>
  `cardGeniePreferredNamePrompt:${String(phoneE164 || '').trim()}`
const feedbackDismissStorageKey = 'cardGenieFeedbackDismissed'
const feedbackCommentMinLength = 40
const feedbackCommentMaxLength = 280
const thankYouPresets = [
  { id: 'thank_you', label: 'Thank you for the beautiful card!' },
  { id: 'made_my_day', label: 'This made my day.' },
  { id: 'custom', label: 'Write your own', allowsCustom: true },
] as const
const thankYouCustomMaxLength = 180

const getThankYouCardPrefill = () => {
  const params = new URLSearchParams(window.location.search)
  if (params.get('thankYou') !== '1') {
    return null
  }

  return {
    senderName: params.get('from')?.trim() || '',
    recipientName: params.get('to')?.trim() || '',
    occasion: params.get('occasion')?.trim() || 'thank you',
  }
}

const staticPageRedirect = staticPageRedirects[window.location.pathname]

if (staticPageRedirect) {
  window.location.replace(staticPageRedirect)
}

const getApiJson = async (response: Response, fallbackMessage: string) => {
  const contentType = response.headers.get('content-type') || ''
  const bodyText = await response.text()

  if (contentType.includes('application/json') || /^\s*[{[]/.test(bodyText)) {
    try {
      return bodyText ? JSON.parse(bodyText) : {}
    } catch {
      throw new Error(fallbackMessage)
    }
  }

  if (!response.ok) {
    if (isLocalApiDev && /Cannot (GET|POST) \/api\//i.test(bodyText)) {
      throw new Error(
        'Local API server is missing this route. Stop dev, then run npm run dev again (or restart node server/index.js on port 8787).',
      )
    }
    throw new Error(window.location.hostname.endsWith('github.io') && !apiBaseUrl ? hostedApiMessage : fallbackMessage)
  }

  throw new Error(fallbackMessage)
}

const getFriendlyErrorMessage = (error: unknown, fallbackMessage: string) => {
  const message = error instanceof Error ? error.message.trim() : ''
  const name = error instanceof Error ? error.name : ''

  if (name === 'AbortError') {
    return 'The request was interrupted. If you left Card Genie, come back to this page and we will check for your card.'
  }

  if (
    name === 'TypeError' ||
    /^(load failed|failed to fetch|networkerror when attempting to fetch resource|network request failed)$/i.test(
      message,
    )
  ) {
    return 'The card request did not go through. Check your connection and try again. If you added a photo, try a smaller picture or generate without it.'
  }

  if (/timeout|timed out|504|524/i.test(message)) {
    return 'That card took too long. Please try again in a moment. Your credits are still in your account.'
  }

  return message || fallbackMessage
}

const generationJobStorageKey = 'cardgenie.generationJob'
const checkoutResumeStorageKey = 'cardGenieCheckoutResume'
const generateJobPollMs = 2000
const generateJobClientTimeoutMs = 12 * 60 * 1000
const generateJobMaxPollFailures = 15
const generationLostConnectionMessage =
  'We lost the connection while checking on your card. Come back to this page — if it finished, it will appear. No credits are used until the card is ready.'

type CheckoutResumeState = {
  version: 1
  savedAt: number
  cardId?: string
  shareUrl?: string
  details: CardDetails
  card?: GeneratedCard
  greeting?: string | null
  signature?: string | null
  step: ExperienceStep
  hasViewedFront: boolean
  hasViewedInside: boolean
  hasSentCurrentCard: boolean
  deliveryMethod: DeliveryMethod
  deliveryDestinations: string[]
  showSenderCopyField: boolean
  senderCopyEmail: string
  smsConsentConfirmed: boolean
  finishSendAfterPurchase?: boolean
  printOrderStep?: PrintOrderStep
  printShipTo?: MailingAddress
  printMailFrom?: MailingAddress
  printShopperEmail?: string
}

const normalizeResumeMailingAddress = (
  value: unknown,
  fallback: MailingAddress,
): MailingAddress => {
  if (!value || typeof value !== 'object') {
    return { ...fallback }
  }

  const raw = value as Record<string, unknown>
  return {
    name: typeof raw.name === 'string' ? raw.name : fallback.name,
    line1: typeof raw.line1 === 'string' ? raw.line1 : fallback.line1,
    line2: typeof raw.line2 === 'string' ? raw.line2 : fallback.line2,
    city: typeof raw.city === 'string' ? raw.city : fallback.city,
    state: typeof raw.state === 'string' ? raw.state : fallback.state,
    zip: typeof raw.zip === 'string' ? raw.zip : fallback.zip,
    country: 'US',
  }
}

const normalizeResumeShipTo = (value: unknown): MailingAddress => {
  const address = normalizeResumeMailingAddress(value, emptyMailingAddress())
  const isRetiredSample =
    address.name.trim() === 'Alex Rivera' && address.line1.trim() === '482 Maple Street' && address.zip.trim() === '94610'
  return isRetiredSample ? emptyMailingAddress() : address
}

const isPrintOrderStep = (value: unknown): value is PrintOrderStep =>
  value === 'closed' || value === 'ship-to' || value === 'mail-from' || value === 'review'

const isCheckoutResumeCardId = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim())

/** Drop huge data-URL covers — they exceed storage quotas and are recoverable via cardId. */
const slimCheckoutResumeCard = (card?: GeneratedCard | null): GeneratedCard | undefined => {
  if (!card?.message) {
    return undefined
  }

  const imageUrl = card.imageUrl?.startsWith('data:') ? '' : card.imageUrl || ''
  return {
    imageUrl,
    message: card.message,
    closing: card.closing,
    messageVariants: card.messageVariants,
    selectedLength: card.selectedLength,
    coverDetails: card.coverDetails,
    messageDetails: card.messageDetails,
  }
}

const parseCheckoutResume = (raw: string | null): CheckoutResumeState | null => {
  if (!raw) {
    return null
  }

  try {
    const parsed = JSON.parse(raw) as CheckoutResumeState
    if (parsed?.version !== 1 || !parsed.details) {
      return null
    }

    // Ignore stale snapshots older than 6 hours.
    if (parsed.savedAt && Date.now() - parsed.savedAt > 6 * 60 * 60 * 1000) {
      return null
    }

    return parsed
  } catch {
    return null
  }
}

const readCheckoutResume = (): CheckoutResumeState | null => {
  try {
    // Prefer localStorage — Stripe redirects often wipe sessionStorage on mobile browsers.
    const localRaw = window.localStorage.getItem(checkoutResumeStorageKey)
    const localResume = parseCheckoutResume(localRaw)
    if (localRaw && !localResume) {
      window.localStorage.removeItem(checkoutResumeStorageKey)
    }
    if (localResume) {
      return localResume
    }

    const sessionRaw = window.sessionStorage.getItem(checkoutResumeStorageKey)
    const sessionResume = parseCheckoutResume(sessionRaw)
    if (sessionRaw && !sessionResume) {
      window.sessionStorage.removeItem(checkoutResumeStorageKey)
    }
    return sessionResume
  } catch {
    return null
  }
}

const writeCheckoutResume = (state: CheckoutResumeState) => {
  const slimCard = slimCheckoutResumeCard(state.card)
  const payload = JSON.stringify({
    ...state,
    ...(slimCard ? { card: slimCard } : { card: undefined }),
  })
  let wrote = false

  try {
    window.localStorage.setItem(checkoutResumeStorageKey, payload)
    wrote = true
  } catch {
    // Private browsing or full storage — try sessionStorage next.
  }

  try {
    window.sessionStorage.setItem(checkoutResumeStorageKey, payload)
    wrote = true
  } catch {
    // Ignore session storage failures; localStorage may still hold the resume.
  }

  if (!wrote) {
    throw new Error('Unable to stash checkout resume state.')
  }
}

const clearCheckoutResume = () => {
  try {
    window.localStorage.removeItem(checkoutResumeStorageKey)
  } catch {
    // Ignore storage failures.
  }

  try {
    window.sessionStorage.removeItem(checkoutResumeStorageKey)
  } catch {
    // Ignore storage failures.
  }
}

const clearCheckoutResumeQueryParam = () => {
  try {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('resume')) {
      return
    }
    params.delete('resume')
    const nextQuery = params.toString()
    const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
    window.history.replaceState(window.history.state, '', nextUrl)
  } catch {
    // Ignore history failures.
  }
}

type FormDraftState = {
  version: typeof formDraftVersion
  savedAt: number
  details: CardDetails
  referencePhotos: ReferencePhoto[]
  deliveryMethod: DeliveryMethod
  deliveryDestinations: string[]
  showSenderCopyField: boolean
  senderCopyEmail: string
  smsConsentConfirmed: boolean
  printOrderStep: PrintOrderStep
  printShipTo: MailingAddress
  printMailFrom: MailingAddress
  printShopperEmail: string
  cardId?: string
  shareUrl?: string
  card?: GeneratedCard
  cardGreeting?: string | null
  cardSignature?: string | null
  step?: ExperienceStep
  hasViewedFront?: boolean
  hasViewedInside?: boolean
  hasSentCurrentCard?: boolean
  hasPrintedCurrentCard?: boolean
}

const isCardDetailsShape = (value: unknown): value is CardDetails => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const raw = value as Record<string, unknown>
  return typeof raw.recipientName === 'string' && typeof raw.senderName === 'string'
}

const parseFormDraft = (raw: string | null): FormDraftState | null => {
  if (!raw) {
    return null
  }

  try {
    const parsed = JSON.parse(raw) as FormDraftState
    if (parsed?.version !== formDraftVersion || !isCardDetailsShape(parsed.details)) {
      return null
    }
    const maxAgeMs =
      parsed.hasSentCurrentCard || parsed.hasPrintedCurrentCard ? finishedFormDraftMaxAgeMs : formDraftMaxAgeMs
    if (parsed.savedAt && Date.now() - parsed.savedAt > maxAgeMs) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

const readFormDraft = (): FormDraftState | null => {
  try {
    const draft = parseFormDraft(window.localStorage.getItem(formDraftStorageKey))
    if (!draft) {
      const stale = window.localStorage.getItem(formDraftStorageKey)
      if (stale) {
        window.localStorage.removeItem(formDraftStorageKey)
      }
    }
    return draft
  } catch {
    return null
  }
}

const writeFormDraft = (draft: FormDraftState) => {
  const base = {
    ...draft,
    version: formDraftVersion,
    savedAt: Date.now(),
    card: slimCheckoutResumeCard(draft.card),
  }

  const tryWrite = (payload: string) => {
    window.localStorage.setItem(formDraftStorageKey, payload)
  }

  try {
    tryWrite(JSON.stringify(base))
    return
  } catch {
    // Quota — retry without reference photos.
  }

  try {
    tryWrite(
      JSON.stringify({
        ...base,
        referencePhotos: [],
      }),
    )
  } catch {
    // Ignore storage failures; in-session state still works.
  }
}

type InterviewSessionState = {
  version: typeof interviewSessionVersion
  savedAt: number
  showCardInterview: boolean
  interviewMode: InterviewMode
  interviewMessages: InterviewMessage[]
  interviewDraft: string
  interviewVoiceLoop: boolean
  interviewComplete: boolean
}

const isInterviewMessageShape = (value: unknown): value is InterviewMessage => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const raw = value as Record<string, unknown>
  return (
    (raw.role === 'assistant' || raw.role === 'user') &&
    typeof raw.content === 'string' &&
    raw.content.trim().length > 0
  )
}

const parseInterviewSession = (raw: string | null): InterviewSessionState | null => {
  if (!raw) {
    return null
  }
  try {
    const parsed = JSON.parse(raw) as InterviewSessionState
    if (parsed?.version !== interviewSessionVersion || !parsed.showCardInterview) {
      return null
    }
    if (parsed.savedAt && Date.now() - parsed.savedAt > interviewSessionMaxAgeMs) {
      return null
    }
    if (parsed.interviewMode !== 'chat' && parsed.interviewMode !== 'quick') {
      return null
    }
    if (!Array.isArray(parsed.interviewMessages) || !parsed.interviewMessages.every(isInterviewMessageShape)) {
      return null
    }
    return {
      version: interviewSessionVersion,
      savedAt: parsed.savedAt || Date.now(),
      showCardInterview: true,
      interviewMode: parsed.interviewMode,
      interviewMessages: parsed.interviewMessages.slice(-24),
      interviewDraft: String(parsed.interviewDraft || '').slice(0, 8000),
      interviewVoiceLoop: Boolean(parsed.interviewVoiceLoop),
      interviewComplete: Boolean(parsed.interviewComplete),
    }
  } catch {
    return null
  }
}

const readInterviewSession = (): InterviewSessionState | null => {
  try {
    const session = parseInterviewSession(window.localStorage.getItem(interviewSessionStorageKey))
    if (!session) {
      window.localStorage.removeItem(interviewSessionStorageKey)
    }
    return session
  } catch {
    return null
  }
}

const writeInterviewSession = (session: Omit<InterviewSessionState, 'version' | 'savedAt'>) => {
  if (!session.showCardInterview) {
    try {
      window.localStorage.removeItem(interviewSessionStorageKey)
    } catch {
      // Ignore storage failures.
    }
    return
  }

  const payload: InterviewSessionState = {
    version: interviewSessionVersion,
    savedAt: Date.now(),
    showCardInterview: true,
    interviewMode: session.interviewMode,
    interviewMessages: session.interviewMessages.slice(-24),
    interviewDraft: String(session.interviewDraft || '').slice(0, 8000),
    interviewVoiceLoop: Boolean(session.interviewVoiceLoop),
    interviewComplete: Boolean(session.interviewComplete),
  }

  try {
    window.localStorage.setItem(interviewSessionStorageKey, JSON.stringify(payload))
  } catch {
    // Ignore storage failures.
  }
}

const clearInterviewSession = () => {
  try {
    window.localStorage.removeItem(interviewSessionStorageKey)
  } catch {
    // Ignore storage failures.
  }
}

const readStoredGenerationJob = () => {
  try {
    const raw =
      window.localStorage.getItem(generationJobStorageKey) ||
      window.sessionStorage.getItem(generationJobStorageKey)
    const parsed = raw
      ? (JSON.parse(raw) as {
          jobId?: string
          startedAt?: number
          details?: CardDetails
          photoCount?: number
        })
      : null

    if (parsed?.jobId) {
      return {
        jobId: parsed.jobId,
        startedAt: parsed.startedAt || Date.now(),
        details: parsed.details,
        photoCount: Math.max(0, Number(parsed.photoCount) || 0),
      }
    }
  } catch {
    // Ignore unreadable storage.
  }

  return null
}

const writeStoredGenerationJob = (jobId: string, cardDetails?: CardDetails, photoCount = 0) => {
  const payload = JSON.stringify({
    jobId,
    startedAt: Date.now(),
    details: cardDetails || null,
    photoCount: Math.max(0, Number(photoCount) || 0),
  })

  try {
    window.localStorage.setItem(generationJobStorageKey, payload)
  } catch {
    // Private browsing or full storage should not stop this session's poll.
  }

  try {
    window.sessionStorage.setItem(generationJobStorageKey, payload)
  } catch {
    // Ignore session storage failures; localStorage or in-memory polling can still work.
  }
}

const clearStoredGenerationJob = () => {
  try {
    window.localStorage.removeItem(generationJobStorageKey)
  } catch {
    // Ignore storage failures while clearing a finished or failed job.
  }

  try {
    window.sessionStorage.removeItem(generationJobStorageKey)
  } catch {
    // Ignore storage failures while clearing a finished or failed job.
  }
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

type RetryableError = Error & { retryable?: boolean }

const waitForGenerationJob = async (jobId: string, isCurrent: () => boolean) => {
  const startedAt = Date.now()
  let failures = 0

  while (isCurrent()) {
    if (Date.now() - startedAt > generateJobClientTimeoutMs) {
      throw new Error(
        'That card took too long. Please try generating again. Your credits are still in your account.',
      )
    }

    try {
      const response = await fetch(apiUrl(`/api/generate-jobs/${encodeURIComponent(jobId)}`))
      const data = await getApiJson(response, 'Unable to check on your card.')

      if (!data || typeof data !== 'object') {
        const error = new Error('Unable to check on your card.') as RetryableError
        error.retryable = true
        throw error
      }

      if (response.status === 404) {
        throw new Error(
          data.error && data.error !== 'Not found'
            ? data.error
            : 'We could not find that card job. It may have expired. Please generate again.',
        )
      }

      if (!response.ok) {
        const error = new Error(data.error || 'Unable to check on your card.') as RetryableError
        error.retryable = true
        throw error
      }

      failures = 0

      if (data.status === 'failed') {
        throw new Error(data.error || 'Unable to generate the card. Please try again.')
      }

      if (data.status === 'complete') {
        if (!data.imageUrl || !data.message) {
          throw new Error(
            'The card finished, but the cover or inside message was missing. Please try generating again.',
          )
        }

        return data as {
          message: string
          closing?: string
          imageUrl: string
          selectedLength?: MessageLengthId
          messageVariants?: MessageVariants
        }
      }
    } catch (error) {
      const retryable =
        Boolean((error as RetryableError).retryable) ||
        error instanceof TypeError ||
        (error instanceof Error &&
          /^(load failed|failed to fetch|networkerror when attempting to fetch resource|network request failed|unable to check on your card)/i.test(
            error.message,
          ))

      if (!retryable) {
        throw error
      }

      failures += 1

      if (failures >= generateJobMaxPollFailures) {
        throw new Error(generationLostConnectionMessage)
      }
    }

    await sleep(generateJobPollMs)
  }

  throw new Error('The card request was interrupted. Please try generating the card again.')
}

const stripCodeFence = (value: string) =>
  value
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

const cleanGeneratedMessage = (message: string) => {
  const unfenced = stripCodeFence(message)
  const jsonStart = unfenced.indexOf('{')
  const jsonEnd = unfenced.lastIndexOf('}')

  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(unfenced.slice(jsonStart, jsonEnd + 1))

      if (typeof parsed.message === 'string') {
        return parsed.message.trim()
      }
    } catch {
      // Fall through to display-safe cleanup below.
    }
  }

  return unfenced.replace(/^["'`]+|["'`]+$/g, '').trim()
}

const getCreateCardValidationMessage = (field: Element | null) => {
  if (!(field instanceof HTMLElement)) {
    return 'Please complete the required fields, then try again.'
  }

  const label = field.closest('label')
  let labelText = ''
  if (label) {
    for (const node of Array.from(label.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent?.trim()
        if (text) {
          labelText = text
          break
        }
      }
    }
  }

  if (labelText === keyDetailsFieldLabel) {
    return 'Please tell Genie what the card should say or show.'
  }
  if (labelText === 'From') {
    return 'Please add who the card is from.'
  }
  if (labelText === 'Occasion') {
    return 'Please add an occasion for the card.'
  }
  if (labelText === relationFieldLabel) {
    return 'Please add who this person is to you (my daughter, my best friend, etc.).'
  }
  if (labelText) {
    return `Please fill in ${labelText}.`
  }

  return 'Please complete the required fields, then try again.'
}

const splitMessageParts = (message: string, senderName: string) => {
  const senderPattern = senderName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let cleanMessage = cleanGeneratedMessage(message)
    .replace(/\[your name\]/gi, '')
    .replace(/^\s*dear\s+[^,\n]+,?\s*/i, '')
    .trim()

  if (senderPattern) {
    cleanMessage = cleanMessage.replace(new RegExp(`\\s*,?\\s*${senderPattern}\\s*$`, 'i'), '').trim()
  }

  const closingMatch = cleanMessage.match(
    /\s*(with all my love|with love|love|sincerely|warmly|best|cheers|thinking of you),?\s*$/i,
  )

  if (!closingMatch) {
    return {
      body: cleanMessage,
      closing: 'With love,',
    }
  }

  return {
    body: cleanMessage.slice(0, closingMatch.index).trim(),
    closing: `${closingMatch[1]},`,
  }
}

const splitIntoParagraphs = (message: string) => {
  const explicitParagraphs = message
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)

  if (explicitParagraphs.length > 1) {
    return explicitParagraphs
  }

  const sentences = message
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)

  if (sentences.length <= 2) {
    return [message.trim()].filter(Boolean)
  }

  const paragraphs: string[] = []
  for (let index = 0; index < sentences.length; index += 2) {
    paragraphs.push(sentences.slice(index, index + 2).join(' '))
  }

  return paragraphs
}

const normalizeCardCopy = (message: string, closing: string | undefined, senderName: string) => {
  const parts = splitMessageParts(message, senderName)
  return {
    message: parts.body,
    closing: (closing || '').trim() || parts.closing,
  }
}

// The card saved on the server stays on the first suggestion until the card is sent.
// A revised inside lives in this browser's draft, so a reload has to keep that wording.
const cardCopyFromLocalOrServer = (
  serverMessage: string,
  serverClosing: string | undefined,
  localCard: { message?: string; closing?: string } | null | undefined,
  senderName: string,
) =>
  normalizeCardCopy(
    localCard?.message?.trim() ? localCard.message : serverMessage,
    localCard?.closing?.trim() ? localCard.closing : serverClosing,
    senderName,
  )

const sanitizeFilePart = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'card'

const getImageMimeType = (imageUrl: string) => {
  const match = imageUrl.match(/^data:(image\/[a-z0-9+.-]+);/i)
  return match?.[1] || 'image/png'
}

const imageUrlToFile = async (imageUrl: string, fileName: string) => {
  // Prefer blob decode so Safari can share/save large covers reliably.
  try {
    const response = await fetch(imageUrl, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
    })
    if (!response.ok) {
      throw new Error(`Unable to fetch image (${response.status}).`)
    }
    const blob = await response.blob()
    if (!blob || blob.size < 32) {
      throw new Error('Image response was empty.')
    }
    return new File([blob], fileName, { type: blob.type || getImageMimeType(imageUrl) })
  } catch {
    // Fall through for cases fetch cannot handle.
  }

  if (imageUrl.startsWith('data:')) {
    const response = await fetch(imageUrl)
    const blob = await response.blob()
    return new File([blob], fileName, { type: blob.type || getImageMimeType(imageUrl) })
  }

  throw new Error('Unable to prepare that image for saving.')
}

const assertUsableReferencePhoto = (width: number, height: number) => {
  if (width < referencePhotoMinEdge || height < referencePhotoMinEdge) {
    throw new Error('This photo is too small. Please use a closer, clearer photo of the person.')
  }
}

const bitmapToJpegDataUrl = (
  source: CanvasImageSource,
  width: number,
  height: number,
  maxEdge = referencePhotoMaxEdge,
  quality = referencePhotoJpegQuality,
) => {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('Unable to prepare that photo.')
  }

  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}

const compressReferencePhoto = (
  source: CanvasImageSource,
  width: number,
  height: number,
) => {
  let maxEdge = referencePhotoMaxEdge
  let quality = referencePhotoJpegQuality
  let dataUrl = bitmapToJpegDataUrl(source, width, height, maxEdge, quality)

  while (dataUrl.length > maxReferencePhotoDataUrlLength && (maxEdge > 640 || quality > 0.5)) {
    if (dataUrl.length > maxReferencePhotoDataUrlLength * 1.6 && maxEdge > 640) {
      maxEdge = Math.max(640, Math.round(maxEdge * 0.8))
    } else {
      quality = Math.max(0.5, quality - 0.08)
    }

    dataUrl = bitmapToJpegDataUrl(source, width, height, maxEdge, quality)
  }

  return dataUrl
}

const resizeReferencePhoto = async (file: File) => {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      assertUsableReferencePhoto(bitmap.width, bitmap.height)
      const dataUrl = compressReferencePhoto(bitmap, bitmap.width, bitmap.height)
      const prepared = { dataUrl, width: bitmap.width, height: bitmap.height }
      bitmap.close()
      return prepared
    } catch (error) {
      if (error instanceof Error && /too small|Unable to prepare/i.test(error.message)) {
        throw error
      }
    }
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Unable to read that photo.'))
    reader.readAsDataURL(file)
  })

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('Please choose a photo file, such as a JPG or PNG.'))
    element.src = dataUrl
  })

  assertUsableReferencePhoto(image.naturalWidth, image.naturalHeight)
  return {
    dataUrl: compressReferencePhoto(image, image.naturalWidth, image.naturalHeight),
    width: image.naturalWidth,
    height: image.naturalHeight,
  }
}

const downloadImageFallback = (imageUrl: string, fileName: string) => {
  const link = document.createElement('a')
  link.href = imageUrl
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
}

const coverVideoFileName = 'card-genie-card.mp4'

const getCoverVideoDownloadUrl = (videoUrl: string) => {
  try {
    const url = new URL(videoUrl)
    url.searchParams.set('download', '1')
    return url.toString()
  } catch {
    return videoUrl
  }
}

const fetchCoverVideoFile = async (videoUrl: string, onProgress: (fraction: number) => void) => {
  const response = await fetch(videoUrl, { mode: 'cors', credentials: 'omit' })
  if (!response.ok) {
    throw new Error(`Unable to fetch video (${response.status}).`)
  }
  const total = Number(response.headers.get('Content-Length')) || 0
  let blob: Blob
  if (response.body && total > 0) {
    const reader = response.body.getReader()
    const chunks: BlobPart[] = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      received += value.byteLength
      onProgress(Math.min(1, received / total))
    }
    blob = new Blob(chunks, { type: 'video/mp4' })
  } else {
    blob = await response.blob()
  }
  if (!blob.size) {
    throw new Error('Video response was empty.')
  }
  return new File([blob], coverVideoFileName, { type: 'video/mp4' })
}

const loadImageFromSrc = (imageUrl: string, useCors: boolean) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    if (useCors && !imageUrl.startsWith('data:') && !imageUrl.startsWith('blob:')) {
      image.crossOrigin = 'anonymous'
    }
    image.onload = () => {
      if (image.naturalWidth < 1 || image.naturalHeight < 1) {
        reject(new Error('Unable to load the cover image for print export.'))
        return
      }
      resolve(image)
    }
    image.onerror = () => reject(new Error('Unable to load the cover image for print export.'))
    image.src = imageUrl
  })

type PrintImageSource = {
  source: CanvasImageSource
  width: number
  height: number
  dispose?: () => void
}

const canExportImageSource = (source: CanvasImageSource) => {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 8
    canvas.height = 8
    const context = canvas.getContext('2d')
    if (!context) {
      return false
    }
    context.drawImage(source, 0, 0, 8, 8)
    context.getImageData(0, 0, 1, 1)
    return Boolean(canvas.toDataURL('image/jpeg', 0.5))
  } catch {
    return false
  }
}

const getShareCoverImageUrl = (cardId: string) => apiUrl(`/c/${encodeURIComponent(cardId)}/cover`)

type EnvelopeSettle = { play: () => () => void }

// Snapshot the end of the envelope-opening scene so the card can glide from where it left the
// envelope to the cover view while the envelope fades, instead of jumping between the two.
// Ghosts are fixed-position copies on <body>, so they don't depend on the app's layout or
// stacking while the real cover is hidden underneath.
const captureEnvelopeSettle = (): EnvelopeSettle | null => {
  const scene = document.querySelector<HTMLElement>('.opening-scene')
  const card = scene?.querySelector<HTMLElement>('.sleeve-card')
  if (!scene || !card) {
    return null
  }
  const sceneRect = scene.getBoundingClientRect()
  const cardRect = card.getBoundingClientRect()

  const sceneGhost = scene.cloneNode(true) as HTMLElement
  const sources = [scene, ...Array.from(scene.querySelectorAll<HTMLElement>('*'))]
  const copies = [sceneGhost, ...Array.from(sceneGhost.querySelectorAll<HTMLElement>('*'))]
  sources.forEach((source, index) => {
    const computed = getComputedStyle(source)
    Object.assign(copies[index].style, {
      animation: 'none',
      transform: computed.transform,
      opacity: computed.opacity,
      clipPath: computed.clipPath,
    })
  })
  sceneGhost.querySelector('.card-sleeve')?.remove()
  sceneGhost.setAttribute('aria-hidden', 'true')
  sceneGhost.removeAttribute('aria-live')
  Object.assign(sceneGhost.style, {
    position: 'fixed',
    left: `${sceneRect.left}px`,
    top: `${sceneRect.top}px`,
    width: `${sceneRect.width}px`,
    height: `${sceneRect.height}px`,
    margin: '0',
    boxSizing: 'border-box',
    zIndex: '20',
    pointerEvents: 'none',
  })

  const cardGhost = card.cloneNode(true) as HTMLElement
  cardGhost.setAttribute('aria-hidden', 'true')

  return {
    play: () => {
      const frame = document.querySelector<HTMLElement>('.front-reveal .card-cover-frame')
      if (!frame) {
        return () => undefined
      }
      const target = frame.getBoundingClientRect()
      Object.assign(cardGhost.style, {
        position: 'fixed',
        left: `${target.left}px`,
        top: `${target.top}px`,
        width: `${target.width}px`,
        height: `${target.height}px`,
        bottom: 'auto',
        margin: '0',
        animation: 'none',
        transform: 'none',
        transformOrigin: 'top left',
        zIndex: '21',
        pointerEvents: 'none',
      })
      frame.style.visibility = 'hidden'
      document.body.append(sceneGhost, cardGhost)

      const glide = cardGhost.animate(
        [
          {
            transform: `translate(${cardRect.left - target.left}px, ${cardRect.top - target.top}px) scale(${cardRect.width / target.width})`,
          },
          { transform: 'none' },
        ],
        { duration: 700, easing: 'cubic-bezier(0.33, 0.7, 0.3, 1)' },
      )
      const fade = sceneGhost.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 500,
        easing: 'ease',
        fill: 'forwards',
      })
      document
        .querySelector<HTMLElement>('.card-view-toggle')
        ?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: 700 })

      // The page can still shift while the card glides (panels appearing below), so keep the
      // glide's landing spot on the real cover or it snaps at the end.
      let follow = 0
      const track = () => {
        const now = frame.getBoundingClientRect()
        Object.assign(cardGhost.style, {
          left: `${now.left}px`,
          top: `${now.top}px`,
          width: `${now.width}px`,
          height: `${now.height}px`,
        })
        follow = requestAnimationFrame(track)
      }
      follow = requestAnimationFrame(track)

      const cleanup = () => {
        cancelAnimationFrame(follow)
        glide.cancel()
        fade.cancel()
        sceneGhost.remove()
        cardGhost.remove()
        frame.style.visibility = ''
      }
      glide.finished.then(cleanup, () => undefined)
      return cleanup
    },
  }
}

const findDisplayedCoverImage = (imageUrl?: string): HTMLImageElement | null => {
  const selectors = [
    '.card-cover-frame img',
    '.sleeve-card img',
    '.card-opening-cover img',
    '.editor-cover-frame img',
    '.editor-cover-thumb img',
    'img[alt*="Front of card"]',
    'img[alt*="Cover preview"]',
  ]

  for (const selector of selectors) {
    const image = document.querySelector<HTMLImageElement>(selector)
    if (
      image?.complete &&
      image.naturalWidth > 1 &&
      image.dataset.watermarked !== 'true' &&
      canExportImageSource(image)
    ) {
      return image
    }
  }

  if (!imageUrl) {
    return null
  }

  const matches = Array.from(document.querySelectorAll<HTMLImageElement>('img')).filter(
    (image) =>
      image.complete &&
      image.naturalWidth > 1 &&
      image.dataset.watermarked !== 'true' &&
      (image.currentSrc === imageUrl || image.src === imageUrl),
  )

  return matches.find((image) => canExportImageSource(image)) || null
}

const loadImageViaBlobFetch = async (imageUrl: string): Promise<PrintImageSource> => {
  const response = await fetch(imageUrl, {
    mode: 'cors',
    credentials: 'omit',
    cache: 'force-cache',
  })
  if (!response.ok) {
    throw new Error(`Unable to fetch cover image (${response.status}).`)
  }

  const blob = await response.blob()
  if (!blob || blob.size < 32) {
    throw new Error('Cover image response was empty.')
  }

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close(),
      }
    } catch {
      // Fall through to object-URL Image decode.
    }
  }

  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = await loadImageFromSrc(objectUrl, false)
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (error) {
    URL.revokeObjectURL(objectUrl)
    throw error
  }
}

const loadImageElement = async (imageUrl: string) => {
  if (!imageUrl) {
    throw new Error('Unable to load the cover image for print export.')
  }

  // Prefer fetch→blob→object URL. Safari is much more reliable with this than huge data: URLs.
  try {
    const response = await fetch(imageUrl, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache',
    })
    if (!response.ok) {
      throw new Error(`Unable to fetch image (${response.status}).`)
    }
    const blob = await response.blob()
    if (!blob || blob.size < 32) {
      throw new Error('Image response was empty.')
    }
    const objectUrl = URL.createObjectURL(blob)
    try {
      const image = await loadImageFromSrc(objectUrl, false)
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000)
      return image
    } catch (error) {
      URL.revokeObjectURL(objectUrl)
      throw error
    }
  } catch {
    // Fall through to direct Image decode.
  }

  try {
    return await loadImageFromSrc(imageUrl, true)
  } catch {
    return loadImageFromSrc(imageUrl, false)
  }
}

const watermarkCoverPreview = async (imageUrl: string) => {
  const image = await loadImageElement(imageUrl)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, image.naturalWidth)
  canvas.height = Math.max(1, image.naturalHeight)
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Unable to mark the cover preview.')
  }

  context.drawImage(image, 0, 0)
  context.fillStyle = 'rgba(22, 39, 43, 0.08)'
  context.fillRect(0, 0, canvas.width, canvas.height)

  const scale = Math.max(1, canvas.width / 420)
  const fontSize = Math.max(22, Math.round(26 * scale))
  const tileWidth = Math.round(520 * scale)
  const tileHeight = Math.round(190 * scale)
  context.font = `700 ${fontSize}px Arial, sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = 'rgba(255, 255, 255, 0.34)'
  context.strokeStyle = 'rgba(49, 95, 91, 0.34)'
  context.lineWidth = Math.max(1.4, 1.4 * scale)
  context.lineJoin = 'round'

  for (let y = 0; y < canvas.height + tileHeight; y += tileHeight) {
    for (let x = 0; x < canvas.width + tileWidth; x += tileWidth) {
      for (const [offsetX, offsetY] of [
        [140, 78],
        [380, 78],
      ] as const) {
        context.save()
        context.translate(x + offsetX * scale, y + offsetY * scale)
        context.rotate((-28 * Math.PI) / 180)
        context.strokeText('card-genie.com', 0, 0)
        context.fillText('card-genie.com', 0, 0)
        context.restore()
      }
    }
  }

  const marked = canvas.toDataURL('image/jpeg', 0.88)
  if (!marked || marked === 'data:,') {
    throw new Error('Unable to mark the cover preview.')
  }
  return marked
}

const ownerCardRequestHeaders = (cardId: string, token?: string) => {
  const headers: Record<string, string> = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  const editKey = cardEditKeyFor(cardId)
  if (editKey) {
    headers['X-Card-Edit-Key'] = editKey
  }
  return headers
}

const fetchCardForOwner = async (cardId: string, token?: string) => {
  const readCard = async (headers: Record<string, string>) => {
    const response = await fetch(apiUrl(`/api/cards/${encodeURIComponent(cardId)}`), { headers })
    const data = await getApiJson(response, 'Unable to restore your card.')
    if (response.ok && data?.card?.imageUrl) {
      return data as SharedCard
    }
    return null
  }

  const ownerHeaders = ownerCardRequestHeaders(cardId, token)
  try {
    const owned = await readCard(ownerHeaders)
    if (owned) {
      return owned
    }
  } catch {
    // A blocked owner key should not hide the card. The public card can still reload.
  }

  if (!ownerHeaders['X-Card-Edit-Key']) {
    return null
  }

  try {
    const fallbackHeaders: Record<string, string> = {}
    if (token) {
      fallbackHeaders.Authorization = `Bearer ${token}`
    }
    return await readCard(fallbackHeaders)
  } catch {
    return null
  }
}

const loadCoverImageForPrint = async ({
  imageUrl,
  cardId,
}: {
  imageUrl?: string
  cardId?: string
}): Promise<PrintImageSource> => {
  // Prefer the live in-memory cover (including revised data URLs) over /c/{id}/cover.
  // The share endpoint can lag behind revises and was previously preferred, which caused
  // print orders to ship an older cover while the UI still showed the revision.
  const candidates = [
    imageUrl || '',
    // Cache-bust share fallback in case a prior cover response is still cached.
    cardId ? `${getShareCoverImageUrl(cardId)}?v=${Date.now()}` : '',
  ].filter(Boolean)

  const tryCandidates = async () => {
    const displayed = findDisplayedCoverImage(imageUrl)
    if (displayed) {
      return {
        source: displayed,
        width: displayed.naturalWidth,
        height: displayed.naturalHeight,
      }
    }

    for (const candidate of candidates) {
      try {
        return await loadImageViaBlobFetch(candidate)
      } catch {
        // Try the next strategy.
      }

      for (const useCors of [true, false]) {
        try {
          const image = await loadImageFromSrc(candidate, useCors)
          if (!canExportImageSource(image)) {
            throw new Error('Cover image is not exportable (canvas security).')
          }
          return {
            source: image,
            width: image.naturalWidth,
            height: image.naturalHeight,
          }
        } catch {
          // Try the next strategy.
        }
      }
    }

    const anyDisplayed = findDisplayedCoverImage()
    if (anyDisplayed) {
      return {
        source: anyDisplayed,
        width: anyDisplayed.naturalWidth,
        height: anyDisplayed.naturalHeight,
      }
    }

    throw new Error(
      'Unable to prepare the cover for printing. Please keep this page open and try again.',
    )
  }

  try {
    return await tryCandidates()
  } catch (firstError) {
    // Brief pause then retry — helps right after save when the cover URL becomes available.
    await new Promise((resolve) => window.setTimeout(resolve, 450))
    try {
      return await tryCandidates()
    } catch {
      throw firstError instanceof Error
        ? firstError
        : new Error('Unable to prepare the cover for printing. Please keep this page open and try again.')
    }
  }
}

const upscaleImageToDataUrl = (
  image: CanvasImageSource,
  width: number,
  height: number,
  mimeType: 'image/png' | 'image/jpeg' = 'image/png',
  quality = 0.92,
) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) {
    return ''
  }

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  try {
    context.drawImage(image, 0, 0, width, height)
    return mimeType === 'image/jpeg' ? canvas.toDataURL('image/jpeg', quality) : canvas.toDataURL('image/png')
  } catch {
    return ''
  }
}

const COVER_THUMB_MAX_EDGE = 320

const createCoverThumbDataUrl = async (imageUrl: string, cardId?: string) => {
  const loaded = await loadCoverImageForPrint({ imageUrl, cardId })
  try {
    const scale = Math.min(1, COVER_THUMB_MAX_EDGE / Math.max(loaded.width, loaded.height))
    const width = Math.max(1, Math.round(loaded.width * scale))
    const height = Math.max(1, Math.round(loaded.height * scale))
    return upscaleImageToDataUrl(loaded.source, width, height, 'image/jpeg', 0.72)
  } finally {
    loaded.dispose?.()
  }
}

/** Compact JPEG cover for API revise/save — avoids shipping multi‑MB PNG data URLs on mobile. */
const COVER_API_MAX_EDGE = 1280

const prepareCoverJpegForApi = async (imageUrl?: string, cardId?: string) => {
  const loaded = await loadCoverImageForPrint({ imageUrl, cardId })
  try {
    const scale = Math.min(1, COVER_API_MAX_EDGE / Math.max(loaded.width, loaded.height))
    const width = Math.max(1, Math.round(loaded.width * scale))
    const height = Math.max(1, Math.round(loaded.height * scale))
    const jpeg = upscaleImageToDataUrl(loaded.source, width, height, 'image/jpeg', 0.88)
    if (!jpeg) {
      throw new Error('Unable to prepare the current cover for editing.')
    }
    return jpeg
  } finally {
    loaded.dispose?.()
  }
}

const isMobileDevice = () =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Safari (not Chrome/Firefox/Edge) on iPhone/iPad. */
const isMobileSafariBrowser = () => {
  const ua = navigator.userAgent
  if (!/iPhone|iPad|iPod/i.test(ua) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return false
  }
  return /WebKit/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/i.test(ua)
}

/**
 * Chrome iOS shows “Microphone access allowed” on every recognition.start().
 * Prefer one long continuous session there. Mobile Safari is happier with
 * continuous:false + quiet onend restarts.
 */
const preferContinuousInterviewListen = () => !isMobileDevice() || !isMobileSafariBrowser()

/** Chrome/Android: durable MediaRecorder+Whisper session. Safari keeps SpeechRecognition. */
/**
 * Chrome previously used MediaRecorder→Whisper for continuous Lamp Genie chat.
 * Lamp Genie chat now uses OpenAI Realtime WebRTC, so this stream path is off.
 * Ask Genie (quick) uses SpeechRecognition (+ type fallback) instead.
 */
const preferStreamInterviewListen = () => false

type ScreenWakeLock = {
  released: boolean
  release: () => Promise<void>
  addEventListener?: (type: 'release', listener: () => void, options?: { once?: boolean }) => void
}

const requestScreenWakeLock = async () => {
  const nav = navigator as Navigator & {
    wakeLock?: {
      request: (type: 'screen') => Promise<ScreenWakeLock>
    }
  }

  if (!nav.wakeLock) {
    return null
  }

  return nav.wakeLock.request('screen')
}

/** iOS Low Power Mode often blocks Wake Lock; a near-silent loop can help keep the page active. */
const silentStayAwakeAudioSrc =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

const startSilentStayAwakeAudio = async (audio: HTMLAudioElement | null, setAudio: (next: HTMLAudioElement) => void) => {
  try {
    let element = audio
    if (!element) {
      element = new Audio(silentStayAwakeAudioSrc)
      element.loop = true
      element.volume = 0.01
      element.setAttribute('playsinline', 'true')
      setAudio(element)
    }
    if (element.paused) {
      await element.play()
    }
    return true
  } catch {
    return false
  }
}

const stopSilentStayAwakeAudio = (audio: HTMLAudioElement | null) => {
  if (!audio) {
    return
  }
  audio.pause()
  audio.currentTime = 0
}

const ensureGenieSpeechPlayer = () => {
  if (typeof window === 'undefined') {
    return null
  }
  if (!genieSpeechPlayer) {
    genieSpeechPlayer = new Audio()
    genieSpeechPlayer.setAttribute('playsinline', 'true')
    genieSpeechPlayer.preload = 'auto'
  }
  return genieSpeechPlayer
}

/** Call from a user gesture so later Genie replies can play without another tap. */
const unlockGenieSpeechAudio = async () => {
  const player = ensureGenieSpeechPlayer()
  if (!player) {
    return false
  }
  try {
    player.muted = true
    player.src = silentStayAwakeAudioSrc
    await player.play()
    player.pause()
    player.currentTime = 0
    player.muted = false
    // Keep the silent clip loaded — clearing src/load() re-locks autoplay on iOS/Chrome.
    return true
  } catch {
    try {
      player.muted = false
    } catch {
      // Ignore.
    }
    return false
  }
}

const formatEmailAddress = (email: string) => email.trim().toLowerCase()

const validateEmailAddress = (email: string) => {
  const formatted = formatEmailAddress(email)

  if (!formatted) {
    return { ok: false as const, message: 'Enter the recipient email address.' }
  }

  if (/\s/.test(formatted)) {
    return { ok: false as const, message: 'Remove spaces from the email address.' }
  }

  if (!formatted.includes('@')) {
    return { ok: false as const, message: 'Email is missing the @ symbol. Example: jamie@example.com' }
  }

  const [localPart, domainPart, ...extraParts] = formatted.split('@')

  if (!localPart || !domainPart || extraParts.length > 0) {
    return { ok: false as const, message: 'Enter a complete email address. Example: jamie@example.com' }
  }

  if (!domainPart.includes('.')) {
    return {
      ok: false as const,
      message: 'Email domain is missing a period. Did you mean something like example.com?',
    }
  }

  if (domainPart.startsWith('.') || domainPart.endsWith('.') || domainPart.includes('..')) {
    return { ok: false as const, message: 'Check the email domain. Example: jamie@example.com' }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formatted)) {
    return { ok: false as const, message: 'Enter a valid email address. Example: jamie@example.com' }
  }

  const topLevelDomain = domainPart.split('.').at(-1) || ''

  if (topLevelDomain.length < 2) {
    return {
      ok: false as const,
      message: 'Email ending looks incomplete. Did you mean .com, .net, or .org?',
    }
  }

  return { ok: true as const, value: formatted }
}

const getPhoneDigits = (phoneNumber: string) => phoneNumber.replace(/\D/g, '')

const todayReminderNotes = (report: {
  aboutToday: number
  aboutTomorrow: number
  aboutLater: number
  withCardEmail: number
  cardAlreadySent: number
  texts: number
}) =>
  [
    report.aboutToday ? `${report.aboutToday} about today` : '',
    report.aboutTomorrow ? `${report.aboutTomorrow} about tomorrow` : '',
    report.aboutLater ? `${report.aboutLater} a week ahead` : '',
    report.withCardEmail ? `${report.withCardEmail} with an email saved for a card` : '',
    report.cardAlreadySent ? `${report.cardAlreadySent} already sent a card` : '',
    report.texts ? `${report.texts} text${report.texts === 1 ? '' : 's'} also went out` : '',
  ].filter(Boolean)

const formatPhoneNumberDisplay = (phoneNumber: string) => {
  const digits = getPhoneDigits(phoneNumber)
  const national =
    digits.length === 11 && digits.startsWith('1')
      ? digits.slice(1)
      : digits.length === 10
        ? digits
        : ''

  if (!national) {
    return phoneNumber.trim()
  }

  return `+1 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`
}

const formatPhoneNumberE164 = (phoneNumber: string) => {
  const digits = getPhoneDigits(phoneNumber)

  if (digits.length === 10) {
    return `+1${digits}`
  }

  if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`
  }

  if (/^\+[1-9]\d{7,14}$/.test(phoneNumber.trim())) {
    return phoneNumber.trim()
  }

  return ''
}

const validatePhoneNumber = (phoneNumber: string) => {
  const trimmed = phoneNumber.trim()

  if (!trimmed) {
    return { ok: false as const, message: 'Enter the recipient cellphone number.' }
  }

  const digits = getPhoneDigits(trimmed)

  if (digits.length < 10) {
    return {
      ok: false as const,
      message: 'Cellphone number looks incomplete. Use 10 digits, like (925) 555-1234.',
    }
  }

  if (digits.length === 11 && !digits.startsWith('1')) {
    return {
      ok: false as const,
      message: 'US cellphone numbers should start with 1 or use 10 digits. Example: (925) 555-1234.',
    }
  }

  if (digits.length > 11) {
    return {
      ok: false as const,
      message: 'Cellphone number has too many digits. Use a US number like (925) 555-1234.',
    }
  }

  const e164 = formatPhoneNumberE164(trimmed)

  if (!e164) {
    return {
      ok: false as const,
      message: 'Enter a valid US cellphone number. Example: (925) 555-1234.',
    }
  }

  return {
    ok: true as const,
    value: e164,
    display: formatPhoneNumberDisplay(e164),
  }
}

const wrapCanvasText = (context: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word

    if (context.measureText(candidate).width > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }

  if (line) {
    lines.push(line)
  }

  return lines
}

const drawCenteredLines = (
  context: CanvasRenderingContext2D,
  lines: string[],
  centerX: number,
  startY: number,
  lineHeight: number,
) => {
  lines.forEach((line, index) => {
    context.fillText(line, centerX, startY + index * lineHeight)
  })
}

type InsideMessageDensity = 'is-short' | 'is-medium' | 'is-long'

const rootRemSize = () => {
  if (typeof document === 'undefined') {
    return 16
  }
  const size = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize)
  return Number.isFinite(size) && size > 0 ? size : 16
}

const cssClampSize = (minRem: number, preferredCqi: number, maxRem: number, cqi: number) => {
  const rem = rootRemSize()
  return Math.min(maxRem * rem, Math.max(minRem * rem, preferredCqi * cqi))
}

const getVisibleInsideCardWidth = () => {
  if (typeof document === 'undefined') {
    return 450
  }

  const reference = document.querySelector(
    '.open-card, .card-open-stage, .card-cover-frame',
  ) as HTMLElement | null
  const measured = Math.round(reference?.getBoundingClientRect().width || 0)
  if (measured >= 200) {
    return measured
  }

  return Math.round(Math.min(450, Math.max(280, window.innerWidth - 48)))
}

/** Match on-screen `.open-card-message` layout (cqi + CSS clamp) so print wraps match the preview. */
const createInsideImageUrl = ({
  greeting,
  paragraphs,
  closing,
  signature,
  width = CARD_COVER_WIDTH,
  height = CARD_COVER_HEIGHT,
  showFrame = true,
  density = 'is-short',
  printSafe = false,
  /** When set, fonts/wraps use this width then the canvas is scaled up to `width` (sharp print). */
  layoutBasisWidth,
}: {
  greeting: string
  paragraphs: string[]
  closing: string
  signature: string
  width?: number
  height?: number
  showFrame?: boolean
  density?: InsideMessageDensity
  printSafe?: boolean
  layoutBasisWidth?: number
}) => {
  if (typeof document === 'undefined') {
    return ''
  }

  const basisWidth = Math.max(1, Math.round(layoutBasisWidth || width))
  const basisHeight = Math.round(basisWidth * (height / width))
  const scale = width / basisWidth

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')

  if (!context) {
    return ''
  }

  // Draw in basis-space coordinates, scaled to full print pixels so glyphs stay sharp.
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'

  const cqi = basisWidth / 100
  const padX = 16 * cqi
  const padY = 12 * cqi
  const maxTextWidth = Math.max(1, basisWidth - padX * 2)

  const bodyFontSize =
    density === 'is-long'
      ? cssClampSize(0.72, 3.03, 1.01, cqi)
      : density === 'is-medium'
        ? cssClampSize(0.79, 3.41, 1.14, cqi)
        : cssClampSize(0.86, 3.85, 1.3, cqi)
  const bodyLineHeightMult = density === 'is-long' ? 1.24 : density === 'is-medium' ? 1.3 : 1.35
  const bodyLineHeight = bodyFontSize * bodyLineHeightMult
  const greetingFontSize = cssClampSize(0.83, 3.74, 1.3, cqi)
  const greetingLineHeight = greetingFontSize * 1.35
  const closingFontSize = cssClampSize(0.83, 3.52, 1.23, cqi)
  const closingLineHeight = closingFontSize * 1.2
  const signatureFontSize = cssClampSize(1.32, 9.35, 3.08, cqi)
  const signatureLineHeight = signatureFontSize * 0.9
  const afterGreetingGap = 2.4 * cqi
  const afterParagraphGap = (density === 'is-long' ? 2.2 : 3.1) * cqi
  const beforeClosingGap = 7 * cqi
  const beforeSignatureGap = 6.5 * cqi

  const serifFont = '"Playfair Display", Georgia, serif'
  const scriptFont = '"Dancing Script", cursive'

  if (printSafe) {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, basisWidth, basisHeight)
  } else {
    context.fillStyle = '#fffdf6'
    context.fillRect(0, 0, basisWidth, basisHeight)
    const topGlow = context.createRadialGradient(
      basisWidth * 0.82,
      basisHeight * 0.08,
      0,
      basisWidth * 0.82,
      basisHeight * 0.08,
      basisWidth * 0.55,
    )
    topGlow.addColorStop(0, 'rgba(245, 158, 51, 0.14)')
    topGlow.addColorStop(1, 'rgba(245, 158, 51, 0)')
    context.fillStyle = topGlow
    context.fillRect(0, 0, basisWidth, basisHeight)
  }

  if (showFrame) {
    context.strokeStyle = 'rgba(63, 155, 145, 0.3)'
    context.lineWidth = Math.max(1, 0.35 * cqi)
    context.strokeRect(padX * 0.35, padY * 0.35, basisWidth - padX * 0.7, basisHeight - padY * 0.7)
  }

  context.textAlign = 'center'
  context.textBaseline = 'top'

  context.font = `700 ${greetingFontSize}px ${serifFont}`
  const greetingLines = greeting.trim() ? wrapCanvasText(context, greeting.trim(), maxTextWidth) : []
  context.font = `700 ${bodyFontSize}px ${serifFont}`
  const paragraphLineGroups = paragraphs.map((paragraph) => wrapCanvasText(context, paragraph, maxTextWidth))
  context.font = `700 ${closingFontSize}px ${serifFont}`
  const closingLines = closing.trim() ? wrapCanvasText(context, closing.trim(), maxTextWidth) : []
  context.font = `700 ${signatureFontSize}px ${scriptFont}`
  const signatureLines = signature.trim() ? wrapCanvasText(context, signature.trim(), maxTextWidth) : []

  let contentHeight = 0
  if (greetingLines.length) {
    contentHeight += greetingLines.length * greetingLineHeight + afterGreetingGap
  }
  paragraphLineGroups.forEach((lines, index) => {
    contentHeight += lines.length * bodyLineHeight
    if (index < paragraphLineGroups.length - 1) {
      contentHeight += afterParagraphGap
    }
  })
  if (closingLines.length) {
    contentHeight += beforeClosingGap + closingLines.length * closingLineHeight
  }
  if (signatureLines.length) {
    contentHeight += beforeSignatureGap + signatureLines.length * signatureLineHeight
  }

  const contentTop = padY
  const contentBottom = basisHeight - padY
  const available = Math.max(0, contentBottom - contentTop)
  let y = contentTop + Math.max(0, (available - contentHeight) / 2)
  const centerX = basisWidth / 2

  if (greetingLines.length) {
    context.fillStyle = '#315f5b'
    context.font = `700 ${greetingFontSize}px ${serifFont}`
    drawCenteredLines(context, greetingLines, centerX, y, greetingLineHeight)
    y += greetingLines.length * greetingLineHeight + afterGreetingGap
  }

  context.fillStyle = '#315f5b'
  context.font = `700 ${bodyFontSize}px ${serifFont}`
  paragraphLineGroups.forEach((lines, index) => {
    drawCenteredLines(context, lines, centerX, y, bodyLineHeight)
    y += lines.length * bodyLineHeight
    if (index < paragraphLineGroups.length - 1) {
      y += afterParagraphGap
    }
  })

  if (closingLines.length) {
    y += beforeClosingGap
    context.fillStyle = '#315f5b'
    context.font = `700 ${closingFontSize}px ${serifFont}`
    drawCenteredLines(context, closingLines, centerX, y, closingLineHeight)
    y += closingLines.length * closingLineHeight
  }

  if (signatureLines.length) {
    y += beforeSignatureGap
    context.save()
    context.fillStyle = '#d88a31'
    context.font = `700 ${signatureFontSize}px ${scriptFont}`
    context.translate(centerX, y + (signatureLines.length * signatureLineHeight) / 2)
    context.rotate((-2 * Math.PI) / 180)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    signatureLines.forEach((line, index) => {
      const lineY = (index - (signatureLines.length - 1) / 2) * signatureLineHeight
      context.fillText(line, 0, lineY)
    })
    context.restore()
  }

  return canvas.toDataURL('image/png')
}

/** Render the inside at full print pixels using on-screen wrap proportions (no soft bitmap upscale). */
const buildPrintInsideImageUrl = async ({
  greeting,
  paragraphs,
  closing,
  signature,
  density,
}: {
  greeting: string
  paragraphs: string[]
  closing: string
  signature: string
  density: InsideMessageDensity
}) => {
  if (typeof document === 'undefined') {
    return ''
  }

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      // Continue with fallback fonts if loading stalls.
    }
  }

  try {
    await Promise.all([
      document.fonts.load('700 64px "Playfair Display"'),
      document.fonts.load('700 96px "Dancing Script"'),
    ])
  } catch {
    // Fall through — system serif/script substitutes still print.
  }

  const layoutWidth = Math.max(getVisibleInsideCardWidth(), 320)

  return (
    createInsideImageUrl({
      greeting,
      paragraphs,
      closing,
      signature,
      width: PRINT_CARD_WIDTH,
      height: PRINT_CARD_HEIGHT,
      layoutBasisWidth: layoutWidth,
      showFrame: false,
      density,
      printSafe: true,
    }) || ''
  )
}

const recipientDateMonths = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** Parses "YYYY-MM-DD" or year-less "--MM-DD". */
const parseRecipientDate = (value: string) => {
  const match = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(String(value || '').trim())
  if (!match) {
    return { year: '', month: '', day: '' }
  }
  return { year: match[1] === '-' ? '' : match[1], month: match[2], day: match[3] }
}

const buildRecipientDate = ({ year, month, day }: { year: string; month: string; day: string }) =>
  month && day ? `${year || '-'}-${month}-${day}` : ''

const formatPacificSendTime = (iso: string) => {
  const date = new Date(iso)
  if (!iso || Number.isNaN(date.getTime())) {
    return 'the ship date'
  }
  return `${new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)} PT`
}

const formatRecipientDate = (value: string) => {
  const { year, month, day } = parseRecipientDate(value)
  if (!month || !day) {
    return value
  }
  const label = `${recipientDateMonths[Number(month) - 1]} ${Number(day)}`
  return year ? `${label}, ${year}` : label
}

function RecipientDateInput({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
  const parsed = parseRecipientDate(value)
  const [month, setMonth] = useState(parsed.month)
  const [day, setDay] = useState(parsed.day)
  const [year, setYear] = useState(parsed.year)
  const currentYear = new Date().getFullYear()
  const daysInMonth = month ? new Date(Number(year || 2000), Number(month), 0).getDate() : 31

  const update = (next: { year: string; month: string; day: string }) => {
    const clampedDay =
      next.day && next.month
        ? String(Math.min(Number(next.day), new Date(Number(next.year || 2000), Number(next.month), 0).getDate())).padStart(2, '0')
        : next.day
    setMonth(next.month)
    setDay(clampedDay)
    setYear(next.year)
    onChange(buildRecipientDate({ ...next, day: clampedDay }))
  }

  return (
    <fieldset className="recipient-date-input">
      <legend>{label}</legend>
      <select aria-label={`${label} month`} value={month} onChange={(event) => update({ year, month: event.target.value, day })}>
        <option value="">Month</option>
        {recipientDateMonths.map((name, index) => (
          <option key={name} value={String(index + 1).padStart(2, '0')}>
            {name}
          </option>
        ))}
      </select>
      <select aria-label={`${label} day`} value={day} onChange={(event) => update({ year, month, day: event.target.value })}>
        <option value="">Day</option>
        {Array.from({ length: daysInMonth }, (_, index) => String(index + 1).padStart(2, '0')).map((option) => (
          <option key={option} value={option}>
            {Number(option)}
          </option>
        ))}
      </select>
      <select aria-label={`${label} year (optional)`} title="Year (optional)" value={year} onChange={(event) => update({ year: event.target.value, month, day })}>
        <option value="">Unknown</option>
        {Array.from({ length: currentYear - 1899 }, (_, index) => String(currentYear - index)).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </fieldset>
  )
}

function CoverBrandMark() {
  return (
    <span className="cover-brand-mark" aria-hidden="true">
      card-genie.com
    </span>
  )
}

function App() {
  const sharedCardId = useMemo(() => getSharedCardId(), [])
  const isRecipientView = Boolean(sharedCardId)
  const recipientOpenRecordedRef = useRef(false)
  const initialFormDraft = useMemo(() => (isRecipientView ? null : readFormDraft()), [isRecipientView])
  const [details, setDetails] = useState<CardDetails>(() => initialFormDraft?.details || initialDetails)
  const [card, setCard] = useState<GeneratedCard | null>(null)
  const [step, setStep] = useState<ExperienceStep>('envelope')
  const pendingEnvelopeSettleRef = useRef<EnvelopeSettle | null>(null)
  const [openPrintFromLink, setOpenPrintFromLink] = useState(false)
  const [printOnlyFromLink, setPrintOnlyFromLink] = useState(false)
  useLayoutEffect(() => {
    const settle = pendingEnvelopeSettleRef.current
    pendingEnvelopeSettleRef.current = null
    if (step !== 'front' || !settle) {
      return undefined
    }
    return settle.play()
  }, [step])
  const [hasViewedFront, setHasViewedFront] = useState(false)
  const [hasViewedInside, setHasViewedInside] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [showCompletionNote, setShowCompletionNote] = useState(false)
  const [generationProgress, setGenerationProgress] = useState(0)
  const [imageRefinement, setImageRefinement] = useState('')
  const [coverRefinementMode, setCoverRefinementMode] = useState<CoverRefinementMode>('revise')
  const [copyRefinement, setCopyRefinement] = useState('')
  const [isRefiningImage, setIsRefiningImage] = useState(false)
  const [isRefiningCopy, setIsRefiningCopy] = useState(false)
  const [refinementNotice, setRefinementNotice] = useState('')
  const [showEditor, setShowEditor] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [editorHasChanges, setEditorHasChanges] = useState(false)
  const [hasAcceptedRevision, setHasAcceptedRevision] = useState(false)
  const [editorTab, setEditorTab] = useState<EditorTab>('front')
  const [showPolishDialog, setShowPolishDialog] = useState(false)
  const [cardGreeting, setCardGreeting] = useState<string | null>(() => initialFormDraft?.cardGreeting ?? null)
  const [cardSignature, setCardSignature] = useState<string | null>(() => initialFormDraft?.cardSignature ?? null)
  const [credits, setCredits] = useState(() => {
    const stored = window.localStorage.getItem(creditStorageKey)
    if (stored === null) {
      return initialCreditBalance
    }

    const parsed = Number(stored)
    return Number.isFinite(parsed) ? parsed : initialCreditBalance
  })
  const [showCreditMenu, setShowCreditMenu] = useState(false)
  const [showCreditDetails, setShowCreditDetails] = useState(false)
  const [showAccountPage, setShowAccountPage] = useState(false)
  const [adminView, setAdminView] = useState<
    'analytics' | 'reviews' | 'history' | 'gallery' | 'shoppers' | 'artists' | 'reminders' | null
  >(null)
  const [artistPayouts, setArtistPayouts] = useState<ArtistPayoutReport | null>(null)
  const [artistPayoutQuarter, setArtistPayoutQuarter] = useState('')
  const [isLoadingArtistPayouts, setIsLoadingArtistPayouts] = useState(false)
  const [artistPayoutNotice, setArtistPayoutNotice] = useState('')
  const [accountHistory, setAccountHistory] = useState<{
    phoneE164?: string
    account?: {
      phoneE164?: string
      creditBalance?: number
      creditsGranted?: number
      creditsPurchased?: number
      creditsSpent?: number
      createdAt?: string
      email?: string
      preferredName?: string
      mailingAddress?: MailingAddress | null
    } | null
    creditEvents?: Array<{
      createdAt: string
      label: string
      creditsDelta: number
      balanceAfter: number
      note?: string
    }>
    cards?: Array<{
      id: string
      createdAt: string
      recipientName: string
      occasion: string
      status: string
      coverThumbUrl?: string
    }>
    deliveries?: Array<{
      id: string
      cardId?: string
      createdAt: string
      method: string
      destination: string
      isSenderCopy: boolean
      status: string
      coverThumbUrl?: string
      openTracked?: boolean
      firstOpenedAt?: string | null
      openCount?: number
    }>
    thankYous?: Array<{
      id: string
      cardId: string
      createdAt: string
      message: string
      recipientName: string
      status: string
    }>
    printOrders?: Array<{
      orderNumber?: number
      orderCode: string
      cardId?: string
      createdAt: string
      shipToName?: string
      shipTo?: MailingAddress | Record<string, string>
      mailFrom?: MailingAddress | Record<string, string>
      shopperEmail?: string
      status: string
      creditCost?: number
      coverThumbUrl?: string
      shipDate?: string
      gcuOrderNumber?: string
      shipmentEmailSentAt?: string
      shipmentEmailScheduledFor?: string
    }>
    cardSummaries?: Record<string, { recipientName?: string; occasion?: string; groupKey?: string }>
    recipients?: SavedRecipient[]
    scheduledSends?: Array<{
      id: string
      cardId: string
      method: string
      destinations: string[]
      sendAt: string
      status: string
      creditsCharged: number
      recipientName: string
      occasion: string
    }>
  } | null>(null)
  type AccountHistoryData = NonNullable<typeof accountHistory>
  const [editingScheduledId, setEditingScheduledId] = useState('')
  const [editScheduleDate, setEditScheduleDate] = useState('')
  const [editScheduleTime, setEditScheduleTime] = useState('')
  const [scheduledActionId, setScheduledActionId] = useState('')
  const [scheduledNotice, setScheduledNotice] = useState('')
  const [adminShoppers, setAdminShoppers] = useState<
    Array<{
      id: string
      phoneE164: string
      email: string
      preferredName: string
      mailingAddress?: MailingAddress | null
      creditBalance: number
      createdAt?: string
      lastUsedAt?: string
      cardsCount: number
      printsCount: number
      printsPending: number
      lastPrintAt?: string
    }>
  >([])
  const [adminShopperQuery, setAdminShopperQuery] = useState('')
  const [isLoadingAdminShoppers, setIsLoadingAdminShoppers] = useState(false)
  const [adminShoppersNotice, setAdminShoppersNotice] = useState('')
  const [selectedShopperId, setSelectedShopperId] = useState('')
  const [shopperHistory, setShopperHistory] = useState<AccountHistoryData | null>(null)
  const [isLoadingShopperHistory, setIsLoadingShopperHistory] = useState(false)
  const [shipmentDrafts, setShipmentDrafts] = useState<Record<string, { shipDate: string; gcuOrderNumber: string }>>({})
  const [shipmentBusyOrder, setShipmentBusyOrder] = useState('')
  const [shipmentNotices, setShipmentNotices] = useState<Record<string, string>>({})
  const [isLoadingAccountHistory, setIsLoadingAccountHistory] = useState(false)
  const [accountHistoryError, setAccountHistoryError] = useState('')
  const [expandCardActivity, setExpandCardActivity] = useState(false)
  const pendingCreatedSaveRef = useRef(false)
  const replaceCreatedCardIdRef = useRef('')
  const [openingAccountCardId, setOpeningAccountCardId] = useState('')
  const [expandPrintOrders, setExpandPrintOrders] = useState(false)
  const [accountProfileEmail, setAccountProfileEmail] = useState('')
  const [accountPreferredName, setAccountPreferredName] = useState('')
  const [preferredNamePromptDraft, setPreferredNamePromptDraft] = useState('')
  const [showPreferredNamePrompt, setShowPreferredNamePrompt] = useState(false)
  const [isSavingPreferredNamePrompt, setIsSavingPreferredNamePrompt] = useState(false)
  const [accountProfileMailing, setAccountProfileMailing] = useState<MailingAddress>(() => emptyMailingAddress())
  const [isEditingAccountMailing, setIsEditingAccountMailing] = useState(false)
  const [accountProfileNotice, setAccountProfileNotice] = useState('')
  const [isSavingAccountProfile, setIsSavingAccountProfile] = useState(false)
  const [activeCoverThumbId, setActiveCoverThumbId] = useState<string | null>(null)
  const [thankYouAvailable, setThankYouAvailable] = useState(false)
  const [thankYouAlreadySent, setThankYouAlreadySent] = useState(false)
  const [thankYouPresetsState, setThankYouPresetsState] = useState<
    Array<{ id: string; label: string; allowsCustom?: boolean }>
  >([...thankYouPresets])
  const [selectedThankYouPreset, setSelectedThankYouPreset] = useState<string>(thankYouPresets[0].id)
  const [customThankYouMessage, setCustomThankYouMessage] = useState('')
  const [isSendingThankYou, setIsSendingThankYou] = useState(false)
  const [sentButtonLabel, setSentButtonLabel] = useState<{ key: 'deliver' | 'print'; label: string } | null>(null)
  const sentButtonTimerRef = useRef<number | null>(null)
  const [thankYouNotice, setThankYouNotice] = useState('')
  const [creditNotice, setCreditNotice] = useState('')
  const [adminPrintFiles, setAdminPrintFiles] = useState<{ coverUrl: string; insideUrl: string } | null>(null)
  const [isPreparingAdminPrintFiles, setIsPreparingAdminPrintFiles] = useState(false)
  const [adminPrintNotice, setAdminPrintNotice] = useState('')
  const [error, setError] = useState('')
  const [showCardInterview, setShowCardInterview] = useState(false)
  const [interviewMode, setInterviewMode] = useState<InterviewMode>('quick')
  const [interviewVoiceLoop, setInterviewVoiceLoop] = useState(false)
  const [isInterviewSpeaking, setIsInterviewSpeaking] = useState(false)
  const [isInterviewThinking, setIsInterviewThinking] = useState(false)
  const [isLampMicLive, setIsLampMicLive] = useState(false)
  const [interviewMessages, setInterviewMessages] = useState<InterviewMessage[]>([
    { role: 'assistant', content: interviewQuickGreeting },
  ])
  const [interviewDraft, setInterviewDraft] = useState('')
  const [interviewNotice, setInterviewNotice] = useState('')
  const [isInterviewing, setIsInterviewing] = useState(false)
  const [isInterviewListening, setIsInterviewListening] = useState(false)
  const [interviewComplete, setInterviewComplete] = useState(false)
  const [pendingHearGenieText, setPendingHearGenieText] = useState<string | null>(null)
  const [showLampVoicePicker, setShowLampVoicePicker] = useState(false)
  const [lampGenieVoice, setLampGenieVoice] = useState<LampGenieVoiceId>(() => readStoredLampGenieVoice())
  const [previewingLampVoice, setPreviewingLampVoice] = useState<LampGenieVoiceId | null>(null)
  const [interviewSpeechSupported] = useState(() => {
    if (typeof window === 'undefined') {
      return false
    }
    const speechWindow = window as Window & {
      SpeechRecognition?: unknown
      webkitSpeechRecognition?: unknown
    }
    return Boolean(speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition)
  })
  const [interviewStreamListenSupported] = useState(() => preferStreamInterviewListen())
  const interviewMicSupported = interviewSpeechSupported || interviewStreamListenSupported
  const interviewRecognitionRef = useRef<InterviewSpeechRecognition | null>(null)
  const interviewListenDesiredRef = useRef(false)
  const interviewBaseDraftRef = useRef('')
  const interviewLatestDraftRef = useRef('')
  const interviewThreadRef = useRef<HTMLDivElement | null>(null)
  const isInterviewingRef = useRef(false)
  const showCardInterviewRef = useRef(false)
  const interviewVoiceLoopRef = useRef(false)
  const interviewSpeakingRef = useRef(false)
  const interviewAutoSendTimerRef = useRef(0)
  const interviewInterimFinalizeTimerRef = useRef(0)
  const interviewListenWatchdogRef = useRef(0)
  const interviewLastSpeechResultAtRef = useRef(0)
  const interviewListenRestartCountRef = useRef(0)
  const interviewListenStartAtRef = useRef(0)
  const interviewListenRecoverAtRef = useRef(0)
  /** True only while SpeechRecognition is actually running (start succeeded, onend not yet fired). */
  const interviewListenActiveRef = useRef(false)
  /** Ignore mic transcripts while Genie speaks (and briefly after) so we can keep the session alive. */
  const interviewMicIgnoreUntilRef = useRef(0)
  const interviewStreamDesiredRef = useRef(false)
  const interviewStreamPausedRef = useRef(false)
  const interviewMediaRecorderRef = useRef<MediaRecorder | null>(null)
  const interviewStreamLoopIdRef = useRef(0)
  const interviewStreamChunkTimerRef = useRef(0)
  const interviewStreamTranscribingRef = useRef(false)
  const sendCardInterviewRef = useRef<() => Promise<void>>(async () => {})
  const lampGenieRealtimeRef = useRef<LampGenieRealtimeSession | null>(null)
  const lampGenieRealtimeGenerationRef = useRef(0)
  const askGenieLogSessionIdRef = useRef('')
  const askGenieLogTurnsRef = useRef<Array<{ role: string; text: string; at: string }>>([])

  const logAskGenieTurns = (
    turns: Array<{ role: string; text: string }>,
    ended = false,
    modeOverride?: InterviewMode,
  ) => {
    if ((modeOverride || interviewMode) !== 'quick') {
      return
    }
    if (!askGenieLogSessionIdRef.current) {
      askGenieLogSessionIdRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `ask-${crypto.randomUUID()}`
          : `ask-${Date.now()}`
      askGenieLogTurnsRef.current = []
    }
    const stamped = turns
      .map((turn) => ({
        role: turn.role,
        text: String(turn.text || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 2000),
        at: new Date().toISOString(),
      }))
      .filter((turn) => turn.text)
    askGenieLogTurnsRef.current = [...askGenieLogTurnsRef.current, ...stamped].slice(-120)
    void fetch(apiUrl('/api/realtime/session-log'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: askGenieLogSessionIdRef.current,
        mode: 'ask',
        ended,
        shopperFirstName: accountFirstName || undefined,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
        turns: askGenieLogTurnsRef.current,
      }),
      keepalive: ended,
    }).catch(() => {
      // Best-effort test logging.
    })
  }
  const [highlightInvalidFields, setHighlightInvalidFields] = useState(false)
  const [sharedCard, setSharedCard] = useState<SharedCard | null>(null)
  const [coverVideoFailed, setCoverVideoFailed] = useState(false)
  const [coverVideoStatus, setCoverVideoStatus] = useState<'loading' | 'playing' | 'needsTap'>('loading')
  const [coverVideoDone, setCoverVideoDone] = useState(false)
  const coverVideoRef = useRef<HTMLVideoElement | null>(null)
  const [coverAnimation, setCoverAnimation] = useState<{ status: 'idle' | 'starting' | 'pending' | 'removing'; notice: string }>({
    status: 'idle',
    notice: '',
  })
  const [animatedCoverImageUrl, setAnimatedCoverImageUrl] = useState<string | null>(null)
  const [isLoadingSharedCard, setIsLoadingSharedCard] = useState(false)
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>(
    () => (initialFormDraft?.deliveryMethod === 'text' ? 'text' : 'email'),
  )
  const [deliveryDestinations, setDeliveryDestinations] = useState<string[]>(() =>
    Array.isArray(initialFormDraft?.deliveryDestinations) && initialFormDraft.deliveryDestinations.length > 0
      ? initialFormDraft.deliveryDestinations
      : [''],
  )
  const [holidayListOpen, setHolidayListOpen] = useState(false)
  const [holidayListDraft, setHolidayListDraft] = useState('')
  const [holidayListRemoved, setHolidayListRemoved] = useState<string[]>([])
  const [holidayListFlipped, setHolidayListFlipped] = useState<string[]>([])
  const [holidayListPreviewId, setHolidayListPreviewId] = useState('')
  const [holidayListNotice, setHolidayListNotice] = useState('')
  const [holidayListConsent, setHolidayListConsent] = useState(false)
  const [holidayListSheetUrl, setHolidayListSheetUrl] = useState('')
  const [holidayListSheetBusy, setHolidayListSheetBusy] = useState(false)
  const [holidayListImportOpen, setHolidayListImportOpen] = useState(true)
  const [holidayListSheetOpen, setHolidayListSheetOpen] = useState(false)
  const [printOrderStep, setPrintOrderStep] = useState<PrintOrderStep>(() =>
    isPrintOrderStep(initialFormDraft?.printOrderStep) ? initialFormDraft.printOrderStep : 'closed',
  )
  const [printShipTo, setPrintShipTo] = useState<MailingAddress>(() =>
    normalizeResumeShipTo(initialFormDraft?.printShipTo),
  )
  const [printMailFrom, setPrintMailFrom] = useState<MailingAddress>(() =>
    normalizeResumeMailingAddress(initialFormDraft?.printMailFrom, { ...defaultPrintMailFrom }),
  )
  const [printShopperEmail, setPrintShopperEmail] = useState(() => initialFormDraft?.printShopperEmail || '')
  const [printOrderNotice, setPrintOrderNotice] = useState<ReactNode>('')
  const [isOrderingPrint, setIsOrderingPrint] = useState(false)
  const [showSenderCopyField, setShowSenderCopyField] = useState(
    () => Boolean(initialFormDraft?.showSenderCopyField),
  )
  const [senderCopyEmail, setSenderCopyEmail] = useState(() => initialFormDraft?.senderCopyEmail || '')
  const [sendTiming, setSendTiming] = useState<'now' | 'later'>('now')
  const [sendAuthOpen, setSendAuthOpen] = useState(false)
  const [showMoreSendOptions, setShowMoreSendOptions] = useState(false)
  const [showAnotherSend, setShowAnotherSend] = useState(false)
  const pendingSendAfterAuthRef = useRef(false)
  const pendingListSendAfterAuthRef = useRef(false)
  const finishSendAfterPurchaseRef = useRef(false)
  const pendingFinishSendAfterPurchaseRef = useRef(false)
  const checkoutRestoreSettledRef = useRef(true)
  const cardOnScreenRef = useRef(false)
  const sharedCardIdRef = useRef('')
  const hasSentCurrentCardRef = useRef(false)
  const isDeliveringRef = useRef(false)
  const deliveryDestinationsRef = useRef<string[]>([''])
  const focusedSendCardRef = useRef('')
  const creditSpendConfirmedRef = useRef(false)
  const [sendCreditOffer, setSendCreditOffer] = useState(false)
  const accountTokenRef = useRef('')
  const creditsRef = useRef(0)
  const deliveryFormRef = useRef<HTMLFormElement>(null)
  const [scheduleDate, setScheduleDate] = useState(() => toDateInputValue(defaultScheduleDate()))
  const [scheduleTime, setScheduleTime] = useState(() => toTimeInputValue(defaultScheduleDate()))
  const [smsConsentConfirmed, setSmsConsentConfirmed] = useState(
    () => Boolean(initialFormDraft?.smsConsentConfirmed),
  )
  const [isDelivering, setIsDelivering] = useState(false)
  const [deliveryNotice, setDeliveryNotice] = useState('')
  const [lastSentNotice, setLastSentNotice] = useState('')
  const [accountPhone, setAccountPhone] = useState('')
  const [accountEmail, setAccountEmail] = useState('')
  const [accountSignInMethod, setAccountSignInMethod] = useState<'phone' | 'email'>('phone')
  const [accountCode, setAccountCode] = useState('')
  const [accountCodeSentTo, setAccountCodeSentTo] = useState('')
  const [accountSession, setAccountSession] = useState<{
    token: string
    phoneE164: string
    copyEmail?: string
    preferredName?: string
    mailingAddress?: MailingAddress | null
  } | null>(null)
  const [deleteAccountCode, setDeleteAccountCode] = useState('')
  const [deleteAccountSentTo, setDeleteAccountSentTo] = useState('')
  const [deleteAccountChannel, setDeleteAccountChannel] = useState<'phone' | 'email' | ''>('')
  const [deleteAccountPlanUntil, setDeleteAccountPlanUntil] = useState('')
  const [deleteAccountBusy, setDeleteAccountBusy] = useState('')
  const [deleteAccountError, setDeleteAccountError] = useState('')
  const [accountDeletedNotice, setAccountDeletedNotice] = useState(false)
  const [isSendingAccountCode, setIsSendingAccountCode] = useState(false)
  const [isVerifyingAccountCode, setIsVerifyingAccountCode] = useState(false)
  const [deliveryLogs, setDeliveryLogs] = useState<DeliveryLog[]>([])
  const [hasSentCurrentCard, setHasSentCurrentCard] = useState(
    () => Boolean(initialFormDraft?.hasSentCurrentCard),
  )
  const [coverPreviewUrl, setCoverPreviewUrl] = useState('')
  const [hasPrintedCurrentCard, setHasPrintedCurrentCard] = useState(
    () => Boolean(initialFormDraft?.hasPrintedCurrentCard),
  )
  const [feedbackDismissed, setFeedbackDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(feedbackDismissStorageKey) === '1'
    } catch {
      return false
    }
  })
  const [showFeedbackForm, setShowFeedbackForm] = useState(false)
  const [feedbackSource, setFeedbackSource] = useState<FeedbackSource>('post_send')
  const [feedbackName, setFeedbackName] = useState('')
  const [feedbackRating, setFeedbackRating] = useState<number | null>(null)
  const [feedbackComment, setFeedbackComment] = useState('')
  const [feedbackNotice, setFeedbackNotice] = useState('')
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false)
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false)
  const [adminMetrics, setAdminMetrics] = useState<{
    welcomeExperiment?: Array<{ experiment?: string; variant: string; source: string; visitors: number; samples: number; starts: number; forms: number; completed: number; errors: number; revealed?: number; sendForms?: number; confirmOpened?: number; codes?: number; confirmed?: number; sendAttempts?: number; accounts?: number; sends?: number; checkouts: number; buyers: number; revenueCents: number }>
    today?: string
    period?: string
    rangeStart?: string
    rangeEnd?: string
    days?: number
    timezone?: string
    totals?: Record<string, number>
    todayStats?: Record<string, number>
    periodStats?: Record<string, number>
    daily?: Record<string, Array<{ day: string; count: number }>>
  } | null>(null)
  const [adminCosts, setAdminCosts] = useState<AdminCosts | null>(null)
  const [isLoadingAdminCosts, setIsLoadingAdminCosts] = useState(false)
  const [adminCostsError, setAdminCostsError] = useState('')
  const [adminMetricsPeriod, setAdminMetricsPeriod] = useState<'today' | '7d' | '30d' | 'ytd'>('7d')
  const [isLoadingAdminMetrics, setIsLoadingAdminMetrics] = useState(false)
  const [adminMetricsError, setAdminMetricsError] = useState('')
  const [todayReminders, setTodayReminders] = useState<{
    day: string
    emails: number
    texts: number
    accounts: number
    aboutToday: number
    aboutTomorrow: number
    aboutLater: number
    withCardEmail: number
    cardAlreadySent: number
    items: Array<{
      id: string
      sentLabel: string
      to: string
      accountName: string
      phone: string
      subject: string
      preview: string
      images?: Array<{ src: string; alt: string }>
      facts: string[]
    }>
  } | null>(null)
  const [isLoadingTodayReminders, setIsLoadingTodayReminders] = useState(false)
  const [todayRemindersError, setTodayRemindersError] = useState('')
  const [isBackfillingThumbs, setIsBackfillingThumbs] = useState(false)
  const [thumbBackfillNotice, setThumbBackfillNotice] = useState('')
  const [pendingReviews, setPendingReviews] = useState<AdminReview[]>([])
  const [reviewThanks, setReviewThanks] = useState<{ review: AdminReview; subject: string; message: string } | null>(
    null,
  )
  const [isSendingReviewThanks, setIsSendingReviewThanks] = useState(false)
  const [adminReviewStatus, setAdminReviewStatus] = useState<'pending' | 'approved' | 'rejected'>('pending')
  const [isLoadingPendingReviews, setIsLoadingPendingReviews] = useState(false)
  const [pendingReviewNotice, setPendingReviewNotice] = useState('')
  const [updatingReviewId, setUpdatingReviewId] = useState('')
  const [cardHistoryEntries, setCardHistoryEntries] = useState<
    Array<{
      id: string
      at: string
      kind: 'generate' | 'refine-image' | 'refine-copy' | 'save'
      status: string
      phone?: string
      cardId?: string
      details: Partial<Record<keyof CardDetails, string>>
      refinement?: string
      imageMode?: string
      photoCount?: number
      peopleOnCover?: string
      message?: string
      error?: string
      hasImage?: boolean
      opens?: Array<{ destination: string; firstOpenedAt: string | null; tracked: boolean }>
    }>
  >([])
  const [cardHistoryKind, setCardHistoryKind] = useState<'' | 'generate' | 'refine-image' | 'refine-copy' | 'save'>('')
  const [cardHistoryQuery, setCardHistoryQuery] = useState('')
  const [isLoadingCardHistory, setIsLoadingCardHistory] = useState(false)
  const [cardHistoryNotice, setCardHistoryNotice] = useState('')
  const [expandedCardHistoryId, setExpandedCardHistoryId] = useState('')
  const [cardHistoryImageUrls, setCardHistoryImageUrls] = useState<Record<string, string>>({})
  const [cardGalleryEntries, setCardGalleryEntries] = useState<
    Array<{
      id: string
      createdAt: string
      status: string
      recipientName: string
      occasion: string
      senderName: string
      coverThumbUrl?: string
    }>
  >([])
  const [cardGalleryTotal, setCardGalleryTotal] = useState(0)
  const [isLoadingCardGallery, setIsLoadingCardGallery] = useState(false)
  const [cardGalleryNotice, setCardGalleryNotice] = useState('')
  const [selectedGalleryCardId, setSelectedGalleryCardId] = useState('')
  const [galleryDetail, setGalleryDetail] = useState<{
    id: string
    createdAt: string
    status: string
    recipientName: string
    occasion: string
    senderName: string
    sent?: boolean
    sentVia?: Array<'text' | 'email' | string>
    photoUsed?: boolean | null
    photoCount?: number
    tone?: string
    length?: string
    imageStyle?: string
    keyDetails?: string
    trafficChannel?: string
    trafficSource?: string
    trafficMedium?: string
    trafficCampaign?: string
    trafficTerm?: string
    trafficContent?: string
    referrerHost?: string
    landingPath?: string
    hadGclid?: boolean
    creditsUsed?: number
    creditsPurchased?: number
    coverThumbUrl?: string
    coverUrl?: string
    hasFullCover?: boolean
    recordAvailable?: boolean
    greeting?: string
    message?: string
    closing?: string
    signature?: string
    eventDetails?: string
  } | null>(null)
  const [isLoadingGalleryDetail, setIsLoadingGalleryDetail] = useState(false)
  const [isDeletingGalleryCard, setIsDeletingGalleryCard] = useState(false)
  const [galleryCoverFailed, setGalleryCoverFailed] = useState(false)
  const gallerySwipeStartRef = useRef<{ x: number; y: number } | null>(null)
  const lastGeneratePhotoCountRef = useRef(0)
  const [adminGrantPhone, setAdminGrantPhone] = useState('')
  const [adminGrantCredits, setAdminGrantCredits] = useState('20')
  const [adminGrantNotice, setAdminGrantNotice] = useState('')
  const [isGrantingCredits, setIsGrantingCredits] = useState(false)
  const [showAdminGrantCredits, setShowAdminGrantCredits] = useState(false)
  const [saveNotice, setSaveNotice] = useState('')
  const [referencePhotos, setReferencePhotos] = useState<ReferencePhoto[]>(() => {
    const photos = initialFormDraft?.referencePhotos
    if (!Array.isArray(photos)) {
      return []
    }
    return photos
      .filter(
        (photo): photo is ReferencePhoto =>
          Boolean(photo) &&
          typeof photo.id === 'string' &&
          typeof photo.name === 'string' &&
          typeof photo.dataUrl === 'string' &&
          photo.dataUrl.startsWith('data:image/'),
      )
      .slice(0, maxReferencePhotos)
  })
  const [referencePhotoNotice, setReferencePhotoNotice] = useState('')
  const [savedRecipients, setSavedRecipients] = useState<SavedRecipient[]>([])
  const [showRecipientSuggestions, setShowRecipientSuggestions] = useState(false)
  const [selectedRecipientId, setSelectedRecipientId] = useState('')
  const [destinationSuggestField, setDestinationSuggestField] = useState(-1)
  const [activeDestinationSuggestion, setActiveDestinationSuggestion] = useState(-1)
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1)
  const recipientFieldRef = useRef<HTMLLabelElement | null>(null)
  const [popularOccasions, setPopularOccasions] = useState<{ label: string; uses: number }[]>([])
  const [showOccasionSuggestions, setShowOccasionSuggestions] = useState(false)
  const [activeOccasionIndex, setActiveOccasionIndex] = useState(-1)
  const recipientApplyTokenRef = useRef(0)
  const autoFilledRecipientRef = useRef<AutoFilledRecipient | null>(null)
  const [saveRecipientPhotosOptIn, setSaveRecipientPhotosOptIn] = useState(false)
  const [editingRecipientId, setEditingRecipientId] = useState('')
  const [recipientDraft, setRecipientDraft] = useState<RecipientDraft | null>(null)
  const [recipientDraftOriginal, setRecipientDraftOriginal] = useState('')
  const recipientDraftChanged = Boolean(recipientDraft) && JSON.stringify(recipientDraft) !== recipientDraftOriginal
  const [recipientNotice, setRecipientNotice] = useState('')
  const [isSavingRecipient, setIsSavingRecipient] = useState(false)
  const [recipientPhotoUrls, setRecipientPhotoUrls] = useState<Record<string, string>>({})
  const [showKeepsakeForm, setShowKeepsakeForm] = useState(false)
  const [keepsakeShipTo, setKeepsakeShipTo] = useState<MailingAddress>(() => emptyMailingAddress())
  const [keepsakeEmail, setKeepsakeEmail] = useState('')
  const [isStartingKeepsake, setIsStartingKeepsake] = useState(false)
  const [keepsakeNotice, setKeepsakeNotice] = useState('')
  const [keepsakeResult, setKeepsakeResult] = useState<'' | 'success' | 'cancel'>(() => {
    const value = new URLSearchParams(window.location.search).get('keepsake')
    return value === 'success' || value === 'cancel' ? value : ''
  })
  const [isAddingPhotos, setIsAddingPhotos] = useState(false)
  const [photoAddElapsed, setPhotoAddElapsed] = useState(0)
  const [actionFeedback, setActionFeedback] = useState('')
  const [isOpeningCheckout, setIsOpeningCheckout] = useState(false)
  const [, setIsSavingImage] = useState(false)
  const [coverVideoSaveState, setCoverVideoSaveState] = useState<'idle' | 'downloading' | 'ready'>('idle')
  const [coverVideoSaveProgress, setCoverVideoSaveProgress] = useState(0)
  const [coverVideoSaveNotice, setCoverVideoSaveNotice] = useState('')
  const coverVideoFileRef = useRef<{ url: string; file: File } | null>(null)
  const [startingInterviewMode, setStartingInterviewMode] = useState<InterviewMode | null>(null)
  const actionFeedbackClearRef = useRef<number | null>(null)
  const screenWakeLockRef = useRef<ScreenWakeLock | null>(null)
  const screenStayAwakeAudioRef = useRef<HTMLAudioElement | null>(null)
  const keepScreenAwakeRef = useRef(false)
  const generationPollIdRef = useRef(0)
  const draftCardRestoreAttemptedRef = useRef(false)
  const previewPanelRef = useRef<HTMLElement | null>(null)
  const createFormRef = useRef<HTMLFormElement | null>(null)
  const restoreSentAfterFailedGenerateRef = useRef(false)
  const followGenerationJobRef = useRef<(jobId: string, signatureName: string) => Promise<void>>(
    async () => undefined,
  )

  const clearActionFeedback = () => {
    if (actionFeedbackClearRef.current !== null) {
      window.clearTimeout(actionFeedbackClearRef.current)
      actionFeedbackClearRef.current = null
    }
    setActionFeedback('')
  }

  const flashSentButton = (key: 'deliver' | 'print', label: string) => {
    if (sentButtonTimerRef.current) {
      window.clearTimeout(sentButtonTimerRef.current)
    }
    setSentButtonLabel({ key, label })
    sentButtonTimerRef.current = window.setTimeout(() => {
      setSentButtonLabel(null)
      sentButtonTimerRef.current = null
    }, 5000)
  }

  const showActionFeedback = (message: string, autoClearMs?: number) => {
    setActionFeedback(message)
    if (actionFeedbackClearRef.current !== null) {
      window.clearTimeout(actionFeedbackClearRef.current)
      actionFeedbackClearRef.current = null
    }
    if (typeof autoClearMs === 'number' && autoClearMs > 0) {
      actionFeedbackClearRef.current = window.setTimeout(() => {
        setActionFeedback('')
        actionFeedbackClearRef.current = null
      }, autoClearMs)
    }
  }

  const recipientLabel = useMemo(
    () => details.recipientName.trim() || details.recipientType.trim() || 'Someone special',
    [details.recipientName, details.recipientType],
  )
  const holidayListRows = useMemo(() => {
    const flipped = new Set(holidayListFlipped)
    return parseHolidayList(holidayListDraft)
      .filter((row) => !holidayListRemoved.includes(row.id))
      .map((row) => {
        if (!row.ok || !row.alternateDestination || !flipped.has(row.id)) return row
        return {
          ...row,
          method: row.alternateMethod,
          destination: row.alternateDestination,
          alternateMethod: row.method,
          alternateDestination: row.destination,
        }
      })
  }, [holidayListDraft, holidayListFlipped, holidayListRemoved])
  const holidayPreviewRow = holidayListRows.find((row) => row.id === holidayListPreviewId && row.ok) || null
  const sharedListName = useMemo(() => {
    if (!isRecipientView) return ''
    return new URLSearchParams(window.location.search).get('to')?.trim().slice(0, 80) || ''
  }, [isRecipientView])
  const envelopeLabel = useMemo(
    () =>
      holidayPreviewRow?.name ||
      sharedListName ||
      details.recipientName.trim() ||
      details.recipientType.trim() ||
      'Someone special',
    [details.recipientName, details.recipientType, holidayPreviewRow, sharedListName],
  )
  const senderLabel = useMemo(() => details.senderName.trim() || 'Your Name', [details.senderName])
  const thankYouCardHref = useMemo(() => {
    const params = new URLSearchParams({
      thankYou: '1',
      from: recipientLabel,
      to: senderLabel,
      occasion: 'thank you',
    })
    return `/?${params.toString()}`
  }, [recipientLabel, senderLabel])
  const envelopeAddress = `To ${envelopeLabel}`
  const envelopeAddressSize =
    envelopeAddress.length > 34 ? 'is-long' : envelopeAddress.length > 22 ? 'is-medium' : ''
  const isInvitationCard = invitationOccasionPattern.test(details.occasion)
  const recipientHeadline = `You received ${isInvitationCard ? 'an invitation' : 'a card'} from ${senderLabel}`
  const recipientHeadlineSize =
    recipientHeadline.length > 42 ? 'is-long' : recipientHeadline.length > 32 ? 'is-medium' : ''
  const stampSrc = `${import.meta.env.BASE_URL}stamp.webp`
  const defaultGreeting = ''
  const insideGreeting =
    holidayPreviewRow?.insideLine ||
    (sharedListName ? insideLineFor(sharedListName) : '') ||
    cardGreeting ||
    defaultGreeting
  const cardSignatureLabel = cardSignature ?? senderLabel
  const textSenderName = /^your name$/i.test(cardSignatureLabel.trim()) ? '' : cardSignatureLabel
  const holidayListReadyCount = readyHolidayRows(holidayListRows).length
  const holidayListSendsText = holidayListRows.some((row) => row.ok && row.method === 'text')
  const holidayListSendCost = getSendCreditCost(holidayListReadyCount)
  const holidayListBlocker = (() => {
    if (!holidayListReadyCount && !holidayListDraft.trim()) return null
    const sizeProblem = listSendProblem(holidayListRows)
    if (sizeProblem) return { kind: 'list' as const, message: sizeProblem }
    if (holidayListSendsText && !textSenderName.trim()) {
      return { kind: 'name' as const, message: 'Add your name so they know who sent the card.' }
    }
    if (holidayListSendsText && !holidayListConsent) {
      return { kind: 'consent' as const, message: 'Check the box to text the mobile numbers on this list.' }
    }
    if (!accountSession?.token) {
      return { kind: 'signin' as const, message: 'Confirm your mobile number, then send the list.' }
    }
    if (credits < holidayListSendCost) {
      return {
        kind: 'credits' as const,
        message: `You need ${holidayListSendCost} credits to send this list. You have ${credits}.`,
      }
    }
    if (!hasViewedInside && step !== 'inside') {
      return { kind: 'inside' as const, message: 'Take a quick look inside first, then send the list.' }
    }
    return null
  })()
  const holidayListCanSend = holidayListBlocker === null && holidayListReadyCount > 0
  // Mirrors buildDeliveryCopy + formatSmsBody in worker/index.js.
  const smsPreviewText = `Card Genie: ${(() => {
    const firstName = details.recipientName.trim().split(/\s+/).filter(Boolean)[0] || ''
    return firstName ? `${firstName}, open` : 'Open'
  })()} your personalized card from ${textSenderName.trim() || '[your name]'}. https://api.card-genie.com/c/… Msg & data rates may apply. Msg frequency varies. Questions? support@card-genie.com. Reply HELP for help, STOP to opt out.`
  const cardMessage = card?.message ?? ''
  const cardClosing = card?.closing ?? 'With love,'
  const messageParagraphs = useMemo(() => splitIntoParagraphs(cardMessage), [cardMessage])
  const messageDensity = cardMessage.length > 620 ? 'is-long' : cardMessage.length > 420 ? 'is-medium' : 'is-short'
  const selectedMessageLengthId = (card?.selectedLength || 'medium') as MessageLengthId
  const selectedMessageLengthLabel =
    messageLengthChoices.find((choice) => choice.id === selectedMessageLengthId)?.label || 'Medium'
  const isPrintOrderOpen = printOrderStep !== 'closed'
  const fileNameBase = useMemo(
    () => sanitizeFilePart(`${recipientLabel}-${details.occasion || 'card'}`),
    [details.occasion, recipientLabel],
  )
  const printCoverDownloadName = `${fileNameBase}-print-cover.png`
  const printInsideDownloadName = `${fileNameBase}-print-inside.png`
  const prefersPhotoSave = useMemo(() => isMobileDevice(), [])
  const printCoverSaveLabel = 'Save print cover'
  const printInsideSaveLabel = 'Save print inside'
  const generationStepIndex = generationSteps.findIndex((entry) => generationProgress < entry.until)
  const activeGenerationStep = generationStepIndex === -1 ? generationSteps.length - 1 : generationStepIndex
  const filledDeliveryDestinations = deliveryDestinations.map((entry) => entry.trim()).filter(Boolean)
  const plannedRecipientCount = Math.max(1, filledDeliveryDestinations.length)
  const currentSendCreditCost = getSendCreditCost(plannedRecipientCount)
  const hasEnoughCreditsForCover = credits >= coverRevisionCost
  const hasEnoughCreditsForAiCopy = credits >= aiCopyCost
  const isAdmin = Boolean(accountSession?.phoneE164 && adminPhoneNumbers.has(accountSession.phoneE164))
  const isSignedIn = Boolean(accountSession?.token)
  const isCoverStillAnimated = Boolean(animatedCoverImageUrl && card?.imageUrl === animatedCoverImageUrl)
  const coverVideoSrc = isRecipientView
    ? sharedCard?.coverVideoUrl
    : isAdmin && isCoverStillAnimated
      ? sharedCard?.coverVideoUrl
      : undefined
  const hasCoverVideo = Boolean(coverVideoSrc && !coverVideoFailed)
  const coverLocked = isRecipientView && hasCoverVideo && !coverVideoDone

  const startCoverVideo = () => {
    const video = coverVideoRef.current
    if (!video) return
    // iOS only autoplays when muted is set on the element itself, which React's prop does not do.
    video.muted = true
    video.defaultMuted = true
    video.setAttribute('muted', '')
    video.setAttribute('playsinline', '')
    video.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setCoverVideoStatus('needsTap')
      }
    })
  }

  useEffect(() => {
    setCoverVideoFailed(false)
  }, [coverVideoSrc])

  useEffect(() => {
    if (!hasCoverVideo || step !== 'front') return
    setCoverVideoStatus('loading')
    startCoverVideo()
    const giveUp = window.setTimeout(() => {
      const video = coverVideoRef.current
      if (!video || (video.paused && video.currentTime === 0)) setCoverVideoFailed(true)
    }, 25000)
    return () => window.clearTimeout(giveUp)
  }, [hasCoverVideo, step, coverVideoSrc])
  const accountFirstName = (
    accountPreferredName.trim() ||
    accountSession?.preferredName?.trim() ||
    accountProfileMailing.name.trim() ||
    accountSession?.mailingAddress?.name?.trim() ||
    details.senderName.trim() ||
    ''
  )
    .split(/\s+/)
    .find(Boolean) || ''
  const accountSenderName =
    accountPreferredName.trim() ||
    accountSession?.preferredName?.trim() ||
    (accountProfileMailing.name.trim() || accountSession?.mailingAddress?.name?.trim() || '').split(/\s+/)[0] ||
    ''
  const senderNameClearedByShopperRef = useRef(false)
  const signatureEditedByShopperRef = useRef(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [contactFromLink, setContactFromLink] = useState<string | null>(null)
  const [contactForm, setContactForm] = useState({ name: '', email: '', topic: '', message: '', website: '' })
  const [contactStartedAt, setContactStartedAt] = useState(0)
  const [contactStatus, setContactStatus] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [contactError, setContactError] = useState('')

  // Focus is applied in a layout effect so it still counts as part of the user's tap on iPhone
  // (which is what lets Safari raise the keyboard). Only call this from a user action.
  const pendingFieldFocusRef = useRef<{ find: () => HTMLElement | null | undefined; until: number } | null>(null)
  const focusFieldAfterRender = (target: string | (() => HTMLElement | null | undefined)) => {
    const find =
      typeof target === 'string' ? () => document.querySelector<HTMLElement>(target) : target
    pendingFieldFocusRef.current = { find, until: Date.now() + 1500 }
    window.setTimeout(applyPendingFieldFocus, 80)
  }
  const applyPendingFieldFocus = () => {
    const pending = pendingFieldFocusRef.current
    if (!pending) {
      return
    }
    if (Date.now() > pending.until) {
      pendingFieldFocusRef.current = null
      return
    }
    const element = pending.find()
    if (!element || element.hasAttribute('disabled') || element.getClientRects().length === 0) {
      return
    }
    pendingFieldFocusRef.current = null
    if (document.activeElement !== element) {
      element.focus({ preventScroll: true })
    }
    const rect = element.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }
  useLayoutEffect(applyPendingFieldFocus)
  const firstEmptyField = (scope: string) => () => {
    const fields = Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        `${scope} input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]), ${scope} textarea`,
      ),
    ).filter((field) => !field.disabled && field.getClientRects().length > 0)
    return fields.find((field) => !field.value.trim()) || fields[0]
  }

  const openContact = (topic = '') => {
    setContactForm((current) => ({
      ...current,
      ...(topic ? { topic } : {}),
      name: current.name || accountPreferredName.trim() || accountSession?.preferredName?.trim() || accountSession?.mailingAddress?.name?.trim() || '',
      email: current.email || accountSession?.copyEmail || '',
    }))
    setContactStartedAt(Date.now())
    setContactStatus('idle')
    setContactError('')
    setContactOpen(true)
  }

  const closeContact = () => {
    setContactOpen(false)
    if (contactStatus === 'sent') {
      setContactForm((current) => ({ ...current, topic: '', message: '' }))
      setContactStatus('idle')
    }
  }

  const submitContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (contactStatus === 'sending') return
    setContactError('')
    if (!contactForm.topic) {
      setContactError('Please pick a topic.')
      return
    }
    setContactStatus('sending')
    try {
      const response = await fetch(apiUrl('/api/contact'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accountSession?.token ? { Authorization: `Bearer ${accountSession.token}` } : {}),
        },
        body: JSON.stringify({
          ...contactForm,
          startedAt: contactStartedAt,
          cardId: sharedCard?.id || sharedCardId || '',
          page: window.location.href,
        }),
      })
      const data = await getApiJson(response, 'We couldn’t send that just now.')
      if (!response.ok) {
        throw new Error(data.error || 'We couldn’t send that just now.')
      }
      setContactStatus('sent')
    } catch (caughtError) {
      setContactStatus('idle')
      setContactError(caughtError instanceof Error ? caughtError.message : 'We couldn’t send that just now.')
    }
  }

  useEffect(() => {
    captureTrafficAttribution()
    const params = new URLSearchParams(window.location.search)
    if (isBremVisit()) {
      trackBrem('view')
      if (params.get('create') === '1') trackBrem('card_start')
    }
    if (isReminderVisit()) {
      trackReminder('view')
      if (params.get('create') === '1') trackReminder('card_start')
    }
  }, [])

  useEffect(() => {
    if (!contactOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeContact()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const contactParam = params.get('contact')
    if (!contactParam) return
    params.delete('contact')
    const nextQuery = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    setContactFromLink(contactTopics.find((topic) => topic.slug === contactParam)?.label || '')
  }, [])

  useEffect(() => {
    if (contactFromLink === null) return
    setContactFromLink(null)
    openContact(contactFromLink)
  }, [contactFromLink])

  const [reviewsOpen, setReviewsOpen] = useState(false)
  const [publicReviews, setPublicReviews] = useState<PublicReview[] | null>(null)
  const [reviewsError, setReviewsError] = useState('')
  const [reviewsPanelSource, setReviewsPanelSource] = useState<FeedbackSource>('footer')

  const openReviews = async () => {
    setReviewsOpen(true)
    setReviewsError('')
    try {
      const response = await fetch(apiUrl('/api/testimonials'))
      const data = await getApiJson(response, 'We couldn’t load reviews just now.')
      if (!response.ok) {
        throw new Error(data.error || 'We couldn’t load reviews just now.')
      }
      setPublicReviews(Array.isArray(data.reviews) ? data.reviews : [])
    } catch (caughtError) {
      setReviewsError(caughtError instanceof Error ? caughtError.message : 'We couldn’t load reviews just now.')
    }
  }

  const closeReviews = () => {
    setReviewsOpen(false)
    if (feedbackSource === reviewsPanelSource) {
      setShowFeedbackForm(false)
      if (feedbackSubmitted) setFeedbackSubmitted(false)
    }
    setReviewsPanelSource('footer')
  }

  useEffect(() => {
    if (!reviewsOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeReviews()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('reviews')) return
    const wantsForm = params.get('reviews') === 'write'
    const linkSource = emailFeedbackSources.find((source) => source === params.get('src')) ?? 'footer'
    params.delete('reviews')
    params.delete('src')
    const nextQuery = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    void openReviews()
    if (wantsForm) {
      setReviewsPanelSource(linkSource)
      openFeedbackForm(linkSource, false)
    }
  }, [])

  useEffect(() => {
    if (!isSignedIn || isRecipientView || !accountSenderName || senderNameClearedByShopperRef.current) {
      return
    }
    setDetails((current) => (current.senderName.trim() ? current : { ...current, senderName: accountSenderName }))
  }, [isSignedIn, isRecipientView, accountSenderName, details.senderName])

  const creditsSummary = isSignedIn
    ? accountFirstName
      ? `Hi ${accountFirstName}. ${credits} credits in your account`
      : `${credits} credits in your account`
    : `${credits} credits on this device`
  const accountButtonLabel = isSignedIn ? 'My account' : 'Register or sign in'
  const adminMetricsPeriodLabel =
    adminMetricsPeriod === 'today'
      ? 'today'
      : adminMetricsPeriod === '7d'
        ? '7 days'
        : adminMetricsPeriod === '30d'
          ? '30 days'
          : 'YTD'
  const adminPeriodStats = adminMetrics?.periodStats || adminMetrics?.todayStats || {}
  const formatAdminDollars = (value: unknown) => {
    const amount = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(amount)) {
      return '$0.00'
    }
    return `$${amount.toFixed(2)}`
  }
  const formatAdminCost = (value: unknown) => {
    const amount = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(amount) || amount === 0) {
      return '$0.00'
    }
    return Math.abs(amount) < 1 ? `$${amount.toFixed(3)}` : `$${amount.toFixed(2)}`
  }
  const formatAdminSignedDollars = (value: unknown) => {
    const amount = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(amount)) {
      return '$0.00'
    }
    return `${amount < 0 ? '−' : ''}$${Math.abs(amount).toFixed(2)}`
  }
  const showProofPanel = isRecipientView || isGenerating || isLoadingSharedCard || Boolean(card)
  const lampGeniePhase: LampGeniePhase | null =
    interviewMode !== 'chat' || !showCardInterview || !interviewVoiceLoop || interviewComplete
      ? null
      : isInterviewSpeaking
        ? 'speaking'
        : interviewMessages.length === 0
          ? 'preparing'
          : isInterviewThinking
            ? 'thinking'
            : isLampMicLive
              ? isInterviewListening
                ? 'listening'
                : 'your-turn'
              : 'get-ready'
  const showSendActions = step === 'front' || step === 'inside' || (step === 'envelope' && (Boolean(holidayListPreviewId) || hasViewedInside))
  const sendFormVisible = showSendActions && Boolean(card) && !isRecipientView
  accountTokenRef.current = accountSession?.token || ''
  creditsRef.current = credits
  cardOnScreenRef.current = Boolean(card)
  sharedCardIdRef.current = sharedCard?.id || ''
  hasSentCurrentCardRef.current = hasSentCurrentCard
  isDeliveringRef.current = isDelivering
  deliveryDestinationsRef.current = deliveryDestinations
  const firstSendLayout = Boolean(card) && !hasSentCurrentCard && !isRecipientView
  const compactFirstSend = firstSendLayout && !showMoreSendOptions
  const afterSendChoice =
    Boolean(card) && hasSentCurrentCard && !showAnotherSend && printOrderStep === 'closed' && !isRecipientView
  const postSendPrintOpen =
    Boolean(card) && hasSentCurrentCard && !isRecipientView && printOrderStep !== 'closed'
  const sendDestinationEntries = (compactFirstSend ? deliveryDestinations.slice(0, 1) : deliveryDestinations)
    .map((entry) => entry.trim())
    .filter(Boolean)
  const sendDestinationsReady =
    sendDestinationEntries.length > 0 &&
    sendDestinationEntries.every((entry) =>
      deliveryMethod === 'email' ? validateEmailAddress(entry).ok : validatePhoneNumber(entry).ok,
    )
  const sendCopyReady =
    !showSenderCopyField || !senderCopyEmail.trim() || validateEmailAddress(senderCopyEmail).ok
  const sendScheduleReady =
    sendTiming !== 'later' || !scheduleTimeProblem(parseLocalSchedule(scheduleDate, scheduleTime))
  const sendTextReady = deliveryMethod !== 'text' || (Boolean(textSenderName.trim()) && smsConsentConfirmed)
  const sendReady = sendDestinationsReady && sendCopyReady && sendScheduleReady && sendTextReady
  const accountPhoneReady = validatePhoneNumber(accountPhone).ok
  const accountEmailReady = validateEmailAddress(accountEmail).ok
  const accountCodeReady = /^\d{6}$/.test(accountCode.trim())
  const signingInWithEmail = accountSignInMethod === 'email'
  // Counts the send form as seen only once it's actually scrolled into view.
  useEffect(() => {
    if (!sendFormVisible || typeof IntersectionObserver === 'undefined') return
    let observer: IntersectionObserver | null = null
    const timer = window.setTimeout(() => {
      const panel = document.querySelector('.delivery-panel')
      if (!panel) return
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          trackLanding('send_form_seen')
          observer?.disconnect()
        }
      }, { threshold: 0.3 })
      observer.observe(panel)
    }, 300)
    return () => {
      window.clearTimeout(timer)
      observer?.disconnect()
    }
  }, [sendFormVisible])
  useEffect(() => {
    if (!sendFormVisible || !card || hasSentCurrentCard || isRecipientView) return
    const cardKey = sharedCard?.id || card.imageUrl
    if (!cardKey || focusedSendCardRef.current === cardKey) return
    focusedSendCardRef.current = cardKey
    window.setTimeout(() => {
      document.querySelector('.delivery-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      document.querySelector<HTMLInputElement>('.delivery-recipient-field input')?.focus()
    }, 350)
  }, [sendFormVisible, card, hasSentCurrentCard, isRecipientView, sharedCard?.id])
  const showReviseButton = showSendActions
  const coverDetailChanges = card?.coverDetails
    ? coverDetailFields
        .filter(([field]) => (card.coverDetails?.[field] || '').trim() !== (details[field] || '').trim())
        .map(([, label]) => label)
    : []
  const messageBaseline = card?.messageDetails || card?.coverDetails
  const insideDetailChanges = messageBaseline
    ? insideDetailFields
        .filter(([field]) => (messageBaseline[field] || '').trim() !== (details[field] || '').trim())
        .map(([, label]) => label)
    : []
  const insideUpdateRequest = insideDetailChanges.length
    ? `Rewrite the inside so it matches these updated details: ${insideDetailChanges.join(', ')}. Keep the current warmth and length, and change only what those updates require.`
    : ''
  const showCoverWatermark = !isRecipientView && Boolean(card) && !hasSentCurrentCard
  const coverPreviewBaked = Boolean(showCoverWatermark && coverPreviewUrl)
  const previewCoverSrc = coverPreviewBaked ? coverPreviewUrl : card?.imageUrl || ''
  const coverPreviewClass = (baseClass = '') =>
    [baseClass, 'cover-preview', showCoverWatermark && !coverPreviewBaked ? 'is-watermarked' : '']
      .filter(Boolean)
      .join(' ')
  const keepScreenAwake =
    isGenerating ||
    isRefiningImage ||
    isRefiningCopy ||
    isDelivering ||
    (showCardInterview &&
      (isInterviewListening || isInterviewSpeaking || isInterviewing || interviewVoiceLoop))

  keepScreenAwakeRef.current = keepScreenAwake

  useEffect(() => {
    if (!showCoverWatermark || !card?.imageUrl) {
      setCoverPreviewUrl('')
      return
    }

    let cancelled = false
    setCoverPreviewUrl('')
    watermarkCoverPreview(card.imageUrl)
      .then((marked) => {
        if (!cancelled) {
          setCoverPreviewUrl(marked)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCoverPreviewUrl('')
        }
      })

    return () => {
      cancelled = true
    }
  }, [showCoverWatermark, card?.imageUrl])

  const acquireScreenStayAwake = async () => {
    if (document.visibilityState !== 'visible') {
      return
    }

    try {
      if (!screenWakeLockRef.current || screenWakeLockRef.current.released) {
        const wakeLock = await requestScreenWakeLock()
        if (wakeLock) {
          screenWakeLockRef.current = wakeLock
          wakeLock.addEventListener?.(
            'release',
            () => {
              if (keepScreenAwakeRef.current) {
                void acquireScreenStayAwake()
              }
            },
            { once: true },
          )
        }
      }
    } catch {
      // Unsupported, denied, or battery saver.
    }

    if (isMobileDevice()) {
      await startSilentStayAwakeAudio(screenStayAwakeAudioRef.current, (next) => {
        screenStayAwakeAudioRef.current = next
      })
    }
  }

  const releaseScreenStayAwake = async () => {
    try {
      await screenWakeLockRef.current?.release()
    } catch {
      // Already released by the browser.
    }
    screenWakeLockRef.current = null
    stopSilentStayAwakeAudio(screenStayAwakeAudioRef.current)
  }

  useEffect(() => {
    const restoreAccount = async () => {
      try {
        const raw = window.localStorage.getItem(accountSessionStorageKey)
        if (!raw) {
          return
        }

        const parsed = JSON.parse(raw) as { token?: string; phoneE164?: string; copyEmail?: string }
        const phoneE164 = String(parsed.phoneE164 || '')
        const copyEmail = String(parsed.copyEmail || '')
        // A cellphone sign-in has a number. An email sign-in has the email and no number.
        if (!parsed.token || (!phoneE164 && !copyEmail)) {
          return
        }

        setAccountSession({ token: parsed.token, phoneE164, copyEmail })
        if (phoneE164) setAccountPhone(formatPhoneNumberDisplay(phoneE164))
        if (copyEmail) {
          setSenderCopyEmail(copyEmail)
          setPrintShopperEmail(copyEmail)
        }

        const response = await fetch(apiUrl('/api/account'), {
          headers: { Authorization: `Bearer ${parsed.token}` },
        })
        if (!response.ok) {
          // Server session expired/missing — don't keep a fake "Signed in" state.
          window.localStorage.removeItem(accountSessionStorageKey)
          setAccountSession(null)
          setAccountHistory(null)
          if (phoneE164) {
            setAccountPhone(formatPhoneNumberDisplay(phoneE164))
          }
          return
        }

        const data = await getApiJson(response, 'Unable to load the saved account.')
        const nextEmail = String(data.email || copyEmail || '')
        const preferredName = String(data.preferredName || '').trim()
        const mailingAddress = normalizeResumeMailingAddress(
          data.mailingAddress,
          emptyMailingAddress(),
        )
        const hasMailing = !isMailingAddressBlank(mailingAddress)
        const session = {
          token: parsed.token,
          phoneE164: String(data.phoneE164 || phoneE164),
          copyEmail: nextEmail,
          preferredName,
          mailingAddress: hasMailing ? mailingAddress : null,
        }
        setAccountSession(session)
        window.localStorage.setItem(
          accountSessionStorageKey,
          JSON.stringify({
            token: session.token,
            phoneE164: session.phoneE164,
            copyEmail: session.copyEmail,
          }),
        )
        if (nextEmail) {
          setSenderCopyEmail(nextEmail)
          setPrintShopperEmail(nextEmail)
        }
        if (isCompleteMailingAddress(mailingAddress)) {
          setPrintMailFrom((current) =>
            isDefaultPrintMailFromAddress(current) || !isCompleteMailingAddress(current) ? mailingAddress : current,
          )
        }
        setAccountProfileEmail(nextEmail)
        setAccountPreferredName(preferredName)
        setAccountProfileMailing(hasMailing ? mailingAddress : emptyMailingAddress())
        if (!preferredName) {
          try {
            const dismissed =
              window.localStorage.getItem(preferredNamePromptStorageKey(session.phoneE164 || nextEmail)) === '1'
            if (!dismissed) {
              setPreferredNamePromptDraft('')
              setShowPreferredNamePrompt(true)
            }
          } catch {
            setShowPreferredNamePrompt(true)
          }
        } else {
          setShowPreferredNamePrompt(false)
        }
        if (parseCreditBalance(data.creditBalance) !== null) {
          const accountCredits = parseCreditBalance(data.creditBalance) as number
          setCredits(accountCredits)
          window.localStorage.setItem(creditStorageKey, String(accountCredits))
        }
      } catch {
        // Keep the saved phone session if the account lookup cannot be reached.
      }
    }

    void restoreAccount()
  }, [])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const timer = window.setTimeout(() => {
      writeFormDraft({
        version: formDraftVersion,
        savedAt: Date.now(),
        details,
        referencePhotos,
        deliveryMethod,
        deliveryDestinations,
        showSenderCopyField,
        senderCopyEmail,
        smsConsentConfirmed,
        printOrderStep,
        printShipTo,
        printMailFrom,
        printShopperEmail,
        cardId: sharedCard?.id,
        shareUrl: sharedCard?.shareUrl,
        card: slimCheckoutResumeCard(card),
        cardGreeting,
        cardSignature,
        step: hasViewedInside ? 'inside' : hasViewedFront ? 'front' : step,
        hasViewedFront: hasViewedFront || Boolean(card),
        hasViewedInside: hasViewedInside || Boolean(card),
        hasSentCurrentCard,
        hasPrintedCurrentCard,
      })
    }, 300)

    return () => window.clearTimeout(timer)
  }, [
    isRecipientView,
    details,
    referencePhotos,
    deliveryMethod,
    deliveryDestinations,
    showSenderCopyField,
    senderCopyEmail,
    smsConsentConfirmed,
    printOrderStep,
    printShipTo,
    printMailFrom,
    printShopperEmail,
    sharedCard?.id,
    sharedCard?.shareUrl,
    card,
    cardGreeting,
    cardSignature,
    step,
    hasViewedFront,
    hasViewedInside,
    hasSentCurrentCard,
    hasPrintedCurrentCard,
  ])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const timer = window.setTimeout(() => {
      writeInterviewSession({
        showCardInterview,
        interviewMode,
        interviewMessages,
        interviewDraft,
        interviewVoiceLoop,
        interviewComplete,
      })
    }, 200)

    return () => window.clearTimeout(timer)
  }, [
    isRecipientView,
    showCardInterview,
    interviewMode,
    interviewMessages,
    interviewDraft,
    interviewVoiceLoop,
    interviewComplete,
  ])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const flushInterviewSession = () => {
      if (!showCardInterviewRef.current) {
        clearInterviewSession()
        return
      }
      writeInterviewSession({
        showCardInterview: true,
        interviewMode,
        interviewMessages,
        interviewDraft: interviewLatestDraftRef.current || interviewDraft,
        interviewVoiceLoop: interviewVoiceLoopRef.current,
        interviewComplete,
      })
    }

    const resumeListeningIfNeeded = () => {
      if (document.visibilityState !== 'visible') {
        return
      }
      if (!showCardInterviewRef.current || !interviewVoiceLoopRef.current) {
        return
      }
      if (isInterviewingRef.current || interviewSpeakingRef.current || !interviewMicSupported) {
        return
      }
      const savedDraft = (interviewLatestDraftRef.current || interviewBaseDraftRef.current || '').trim()
      setInterviewNotice(
        savedDraft
          ? 'Welcome back — your notes are still here. Listening again…'
          : 'Welcome back — listening again. Pause when you’re finished.',
      )
      interviewListenDesiredRef.current = true
      startInterviewListening({ announce: false })
    }

    const resumeAfterLock = () => {
      if (document.visibilityState !== 'visible') {
        flushInterviewSession()
        return
      }
      resumeListeningIfNeeded()
    }

    /**
     * Chrome’s “Microphone access allowed” toast steals focus, kills SpeechRecognition,
     * then leaves Listening UI on with a dead session. After the toast dismisses, focus
     * returns — quietly revive once (no getUserMedia, no notice spam).
     */
    const recoverAfterMicToast = () => {
      if (document.visibilityState !== 'visible') {
        return
      }
      if (!showCardInterviewRef.current || !interviewListenDesiredRef.current) {
        return
      }
      if (isInterviewingRef.current || interviewSpeakingRef.current || !interviewMicSupported) {
        return
      }
      // Stream mic path keeps one MediaStream — just resume chunking, never restart getUserMedia.
      if (preferStreamInterviewListen()) {
        if (interviewMicStreamIsLive()) {
          resumeInterviewStreamListening({ announce: false })
        }
        return
      }
      const quietForMs = Date.now() - interviewLastSpeechResultAtRef.current
      // Still getting transcripts — don’t touch a healthy session.
      if (quietForMs < 2000) {
        return
      }
      // Session started moments ago — give it time before declaring zombie.
      if (Date.now() - interviewListenStartAtRef.current < 2500) {
        return
      }
      if (Date.now() - interviewListenRecoverAtRef.current < 9000) {
        return
      }
      interviewListenRecoverAtRef.current = Date.now()
      startInterviewListening({ announce: false })
    }

    document.addEventListener('visibilitychange', resumeAfterLock)
    window.addEventListener('focus', recoverAfterMicToast)
    window.addEventListener('pagehide', flushInterviewSession)

    return () => {
      document.removeEventListener('visibilitychange', resumeAfterLock)
      window.removeEventListener('focus', recoverAfterMicToast)
      window.removeEventListener('pagehide', flushInterviewSession)
    }
  }, [
    isRecipientView,
    interviewMode,
    interviewMessages,
    interviewDraft,
    interviewComplete,
    interviewSpeechSupported,
    interviewMicSupported,
  ])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const session = readInterviewSession()
    if (!session) {
      return
    }

    showCardInterviewRef.current = true
    setShowCardInterview(true)
    setInterviewMode(session.interviewMode)
    setInterviewMessages(session.interviewMessages)
    setInterviewDraft(session.interviewDraft)
    interviewBaseDraftRef.current = session.interviewDraft
    interviewLatestDraftRef.current = session.interviewDraft
    interviewVoiceLoopRef.current = session.interviewVoiceLoop
    setInterviewVoiceLoop(session.interviewVoiceLoop)
    setInterviewComplete(session.interviewComplete)
    setInterviewNotice(
      session.interviewDraft.trim() || session.interviewMessages.some((entry) => entry.role === 'user')
        ? 'Welcome back — your notes are still here. Tap Talk to continue.'
        : 'Welcome back — tap Talk when you’re ready.',
    )
  }, [isRecipientView])

  useEffect(() => {
    if (isRecipientView || card || draftCardRestoreAttemptedRef.current) {
      return
    }

    draftCardRestoreAttemptedRef.current = true

    const params = new URLSearchParams(window.location.search)
    if (params.get('resume') || readCheckoutResume()) {
      return
    }

    // Read live storage — not the mount snapshot — so "Start a new card" can clear it.
    const draft = readFormDraft()
    const draftCardId =
      (isCheckoutResumeCardId(draft?.cardId) && draft?.cardId?.trim()) || ''
    if (!draftCardId && !draft?.card?.message) {
      return
    }

    let cancelled = false

    const restoreDraftCard = async () => {
      let restoredCard: GeneratedCard | null =
        draft?.card?.imageUrl && !draft.card.imageUrl.startsWith('data:') ? draft.card : null
      let restoredShared: SharedCard | null = null

      if (draftCardId) {
        try {
          const data = await fetchCardForOwner(draftCardId, accountSession?.token)
          if (data?.card?.imageUrl) {
            const shared = data
            restoredShared = isLocalApiDev
              ? { ...shared, shareUrl: localShareUrl(shared.id) }
              : shared
            const copy = cardCopyFromLocalOrServer(
              shared.card.message,
              shared.card.closing,
              draft?.card,
              shared.details.senderName || draft?.details.senderName || 'Your Name',
            )
            restoredCard = {
              ...shared.card,
              message: copy.message,
              closing: copy.closing,
              messageVariants: draft?.card?.messageVariants,
              selectedLength: draft?.card?.selectedLength,
            }
            if (shared.greeting) {
              setCardGreeting(shared.greeting)
            }
            if (shared.signature) {
              setCardSignature(shared.signature)
            }
          }
        } catch {
          // Keep any slim draft card below.
        }
      }

      if (cancelled || !restoredCard?.imageUrl) {
        return
      }

      setCard(restoredCard)
      if (restoredShared) {
        setSharedCard(restoredShared)
      } else if (draftCardId) {
        setSharedCard({
          id: draftCardId,
          shareUrl: draft?.shareUrl || localShareUrl(draftCardId),
          details: draft?.details || initialDetails,
          card: restoredCard,
          greeting: draft?.cardGreeting || undefined,
          signature: draft?.cardSignature || undefined,
        })
      }

      if (typeof draft?.cardGreeting === 'string') {
        setCardGreeting(draft.cardGreeting)
      }
      if (typeof draft?.cardSignature === 'string') {
        setCardSignature(draft.cardSignature)
      }
      setHasViewedFront(Boolean(draft?.hasViewedFront))
      setHasViewedInside(Boolean(draft?.hasViewedInside))
      setHasSentCurrentCard(Boolean(draft?.hasSentCurrentCard))
      setHasPrintedCurrentCard(Boolean(draft?.hasPrintedCurrentCard))
      setStep(
        draft?.hasViewedInside || draft?.step === 'inside'
          ? 'inside'
          : draft?.hasViewedFront || draft?.step === 'front'
            ? 'front'
            : 'envelope',
      )
    }

    void restoreDraftCard()
    return () => {
      cancelled = true
    }
  }, [isRecipientView, card])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const params = new URLSearchParams(window.location.search)
    const urlResumeCardId = params.get('resume')
    // "Mail a printed copy" in the sender's copy email links to ?resume=<card>&print=1.
    const wantsPrintFromEmail = params.get('print') === '1'
    if (params.has('print')) {
      params.delete('print')
      const nextQuery = params.toString()
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    }
    const storedResume = readCheckoutResume()
    const resumeCardId =
      (isCheckoutResumeCardId(urlResumeCardId) && urlResumeCardId.trim()) ||
      (isCheckoutResumeCardId(storedResume?.cardId) && storedResume?.cardId) ||
      ''

    const resume: CheckoutResumeState | null = storedResume
      ? {
          ...storedResume,
          cardId: resumeCardId || storedResume.cardId,
        }
      : resumeCardId
        ? {
            version: 1,
            savedAt: Date.now(),
            cardId: resumeCardId,
            details: initialDetails,
            step: 'inside',
            hasViewedFront: true,
            hasViewedInside: true,
            hasSentCurrentCard: false,
            deliveryMethod: 'email',
            deliveryDestinations: [''],
            showSenderCopyField: false,
            senderCopyEmail: '',
            smsConsentConfirmed: false,
          }
        : null

    if (!resume || (!resume.cardId && !resume.card?.message)) {
      return
    }

    let cancelled = false
    checkoutRestoreSettledRef.current = false

    const restoreAfterCheckout = async () => {
      const hasStoredDetails = Boolean(
        storedResume &&
          (storedResume.details.recipientName ||
            storedResume.details.senderName ||
            storedResume.details.occasion ||
            storedResume.details.keyDetails),
      )
      if (hasStoredDetails && storedResume) {
        setDetails(storedResume.details)
        setCardGreeting(storedResume.greeting ?? null)
        setCardSignature(storedResume.signature ?? null)
        setHasSentCurrentCard(Boolean(storedResume.hasSentCurrentCard))
        setDeliveryMethod(storedResume.deliveryMethod === 'text' ? 'text' : 'email')
        setDeliveryDestinations(
          Array.isArray(storedResume.deliveryDestinations) && storedResume.deliveryDestinations.length > 0
            ? storedResume.deliveryDestinations
            : [''],
        )
        setShowSenderCopyField(Boolean(storedResume.showSenderCopyField))
        setSenderCopyEmail(storedResume.senderCopyEmail || '')
        setSmsConsentConfirmed(Boolean(storedResume.smsConsentConfirmed))
        if (storedResume.finishSendAfterPurchase) finishSendAfterPurchaseRef.current = true
      }
      if (storedResume) {
        if (isPrintOrderStep(storedResume.printOrderStep)) {
          setPrintOrderStep(storedResume.printOrderStep)
        }
        if (storedResume.printShipTo) {
          setPrintShipTo(normalizeResumeShipTo(storedResume.printShipTo))
        }
        if (storedResume.printMailFrom) {
          setPrintMailFrom(
            normalizeResumeMailingAddress(storedResume.printMailFrom, { ...defaultPrintMailFrom }),
          )
        }
        if (typeof storedResume.printShopperEmail === 'string') {
          setPrintShopperEmail(storedResume.printShopperEmail)
        }
        if (storedResume.printOrderStep && storedResume.printOrderStep !== 'closed') {
          setPrintOrderNotice('')
        }
      }
      setHasViewedFront(true)
      setHasViewedInside(true)
      setShowEditor(false)
      setShowAccountPage(false)

      let restoredCard: GeneratedCard | null =
        resume.card?.imageUrl && !resume.card.imageUrl.startsWith('data:') ? resume.card : null
      let restoredShared: SharedCard | null = null

      if (resume.cardId) {
        try {
          const data = await fetchCardForOwner(resume.cardId, accountSession?.token)
          if (data?.card?.imageUrl) {
            const shared = data
            restoredShared = isLocalApiDev
              ? { ...shared, shareUrl: localShareUrl(shared.id) }
              : shared
            const copy = cardCopyFromLocalOrServer(
              shared.card.message,
              shared.card.closing,
              resume.card,
              shared.details.senderName || resume.details.senderName || 'Your Name',
            )
            restoredCard = {
              ...shared.card,
              message: copy.message,
              closing: copy.closing,
              messageVariants: resume.card?.messageVariants,
              selectedLength: resume.card?.selectedLength,
            }
            if (!hasStoredDetails) {
              setDetails((current) => ({
                ...current,
                recipientName: shared.details.recipientName || current.recipientName,
                recipientType: shared.details.recipientType || current.recipientType,
                senderName: shared.details.senderName || current.senderName,
                occasion: shared.details.occasion || current.occasion,
              }))
            }
            if (shared.greeting) {
              setCardGreeting(shared.greeting)
            }
            if (shared.signature) {
              setCardSignature(shared.signature)
            }
          }
        } catch {
          // Fall back to the snapshot card below.
        }
      }

      if (cancelled) {
        return
      }

      if (!restoredCard?.imageUrl) {
        if (hasStoredDetails) {
          const billingReturn = new URLSearchParams(window.location.search).get('billing') === 'success'
          if (!billingReturn) {
            clearCheckoutResume()
            clearCheckoutResumeQueryParam()
          }
          setDeliveryNotice(
            'Welcome back — your recipients were restored, but we could not reload the card cover. Open the card link from your account or generate again.',
          )
        }
        return
      }

      setCard(restoredCard)
      if (restoredShared) {
        setSharedCard(restoredShared)
        if (restoredShared.coverVideoUrl) setAnimatedCoverImageUrl(restoredCard.imageUrl)
      } else if (resume.cardId) {
        setSharedCard({
          id: resume.cardId,
          shareUrl: resume.shareUrl || localShareUrl(resume.cardId),
          details: resume.details,
          card: restoredCard,
          greeting: resume.greeting || undefined,
          signature: resume.signature || undefined,
        })
      }

      setStep(resume.hasViewedInside || resume.step === 'inside' ? 'inside' : 'front')
      clearCheckoutResume()
      clearCheckoutResumeQueryParam()
      const restoredPrintStep =
        storedResume && isPrintOrderStep(storedResume.printOrderStep) ? storedResume.printOrderStep : 'closed'
      const restoredPrintOrder = restoredPrintStep !== 'closed'
      if (wantsPrintFromEmail && !restoredPrintOrder) {
        setOpenPrintFromLink(true)
        return
      }
      setDeliveryNotice(
        restoredPrintOrder
          ? 'Welcome back — your credits are updated and your print order details are ready.'
          : 'Welcome back — your card and recipients are ready to send.',
      )
      window.setTimeout(() => {
        document
          .querySelector(restoredPrintOrder ? '.print-order-panel' : '.delivery-panel')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 250)
    }

    void restoreAfterCheckout().finally(() => {
      if (!cancelled) {
        checkoutRestoreSettledRef.current = true
      }
    })

    return () => {
      cancelled = true
    }
  }, [isRecipientView])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('keepsake')) {
      return
    }
    params.delete('keepsake')
    const nextQuery = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const billing = params.get('billing')
    if (!billing) {
      return
    }

    const sessionId = String(params.get('session_id') || '').trim()
    const storedResume = readCheckoutResume()
    const resumeCardId =
      (isCheckoutResumeCardId(params.get('resume')) && String(params.get('resume') || '').trim()) ||
      (isCheckoutResumeCardId(storedResume?.cardId) && storedResume?.cardId) ||
      ''
    const expectedDestinations = Array.isArray(storedResume?.deliveryDestinations)
      ? storedResume.deliveryDestinations.map((entry) => String(entry || '').trim()).filter(Boolean)
      : []
    const finishSend = Boolean(storedResume?.finishSendAfterPurchase || finishSendAfterPurchaseRef.current)
    const printOrder = Boolean(storedResume?.printOrderStep && storedResume.printOrderStep !== 'closed')

    const clearBillingParam = () => {
      const live = new URLSearchParams(window.location.search)
      live.delete('billing')
      live.delete('session_id')
      const nextQuery = live.toString()
      const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
      window.history.replaceState(window.history.state, '', nextUrl)
    }

    if (billing === 'cancel') {
      setCreditNotice('Checkout canceled. No payment was taken.')
      setShowCreditMenu(false)
      clearBillingParam()
      clearConversionCheckPending()
      return
    }

    if (billing !== 'success') {
      clearBillingParam()
      return
    }

    const returnKey = `cardGenieBillingReturn:${sessionId || 'latest'}:${resumeCardId || 'none'}`
    try {
      if (window.sessionStorage.getItem(returnKey) === '1') {
        clearBillingParam()
        return
      }
      window.sessionStorage.setItem(returnKey, '1')
    } catch {
      // Continue with the check if session storage is unavailable.
    }

    setCreditNotice('Checking that your payment went through…')
    setShowCreditMenu(false)
    clearBillingParam()

    const readAccountToken = () => {
      const raw = window.localStorage.getItem(accountSessionStorageKey)
      try {
        return raw ? String(JSON.parse(raw)?.token || '') : ''
      } catch {
        return ''
      }
    }

    const checkPaymentReturn = async (token: string, cardId: string) => {
      const query = new URLSearchParams()
      if (sessionId) {
        query.set('session_id', sessionId)
      }
      if (cardId) {
        query.set('cardId', cardId)
      }
      const response = await fetch(apiUrl(`/api/billing/return-check?${query.toString()}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to check this payment.')
      if (!response.ok) {
        throw new Error(String(data.error || 'Unable to check this payment.'))
      }
      return data
    }

    const bringCheckoutCardBack = async (cardId: string, token: string) => {
      const data = await fetchCardForOwner(cardId, token)
      if (!data?.card?.imageUrl) {
        return false
      }
      const shared = isLocalApiDev ? { ...data, shareUrl: localShareUrl(data.id) } : data
      setCard(shared.card)
      setSharedCard(shared)
      setHasViewedFront(true)
      setHasViewedInside(true)
      setShowEditor(false)
      setShowAccountPage(false)
      setStep('inside')
      return true
    }

    const refreshAfterPurchase = async () => {
      const token = readAccountToken()
      if (!token) {
        setCreditNotice('Payment received. Confirm your mobile number to see your updated credits.')
        return
      }

      void reportCreditPurchaseConversions({ token, apiUrl, attempts: 8 })

      let paymentPaid = false
      let accountCredits: number | null = null
      let serverCardSent = false
      let serverCardAvailable = false
      let serverDestinations: string[] = []

      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          const data = await checkPaymentReturn(token, resumeCardId)
          const nextCredits = parseCreditBalance(data.creditBalance)
          if (nextCredits !== null) {
            accountCredits = nextCredits
            setCredits(nextCredits)
            window.localStorage.setItem(creditStorageKey, String(nextCredits))
          }
          if (data?.payment?.status === 'paid') {
            paymentPaid = true
          }
          if (data?.card?.available) {
            serverCardAvailable = true
          }
          if (data?.card?.sent) {
            serverCardSent = true
            serverDestinations = Array.isArray(data.card.destinations)
              ? data.card.destinations.map((entry: unknown) => String(entry || '').trim()).filter(Boolean)
              : []
          }
          if (paymentPaid && nextCredits !== null) {
            break
          }
        } catch {
          // Keep checking while Stripe or the card restore may still be settling.
        }
        await sleep(1200)
      }

      for (let attempt = 0; attempt < 20 && !checkoutRestoreSettledRef.current; attempt += 1) {
        await sleep(250)
      }

      let cardIsBack = !resumeCardId || cardOnScreenRef.current || sharedCardIdRef.current === resumeCardId
      if (resumeCardId && !cardIsBack) {
        try {
          cardIsBack = await bringCheckoutCardBack(resumeCardId, token)
        } catch {
          cardIsBack = false
        }
      }

      let destinationsBack =
        expectedDestinations.length === 0 ||
        expectedDestinations.every((destination) =>
          deliveryDestinationsRef.current.some((entry) => entry.trim().toLowerCase() === destination.toLowerCase()),
        ) ||
        serverCardSent
      if (!destinationsBack && expectedDestinations.length > 0) {
        setDeliveryDestinations(expectedDestinations)
        destinationsBack = true
      }

      if (finishSend && paymentPaid && cardIsBack && (accountCredits ?? creditsRef.current) >= sendCreditCostSingle) {
        finishSendAfterPurchaseRef.current = false
        pendingFinishSendAfterPurchaseRef.current = true
        setSendCreditOffer(false)
      }

      if (finishSend && pendingFinishSendAfterPurchaseRef.current) {
        for (let attempt = 0; attempt < 16; attempt += 1) {
          if (hasSentCurrentCardRef.current || isDeliveringRef.current) {
            break
          }
          if (cardOnScreenRef.current && deliveryFormRef.current) {
            pendingFinishSendAfterPurchaseRef.current = false
            deliveryFormRef.current.requestSubmit()
            break
          }
          await sleep(250)
        }
        for (let attempt = 0; attempt < 20 && isDeliveringRef.current; attempt += 1) {
          await sleep(300)
        }
      }

      if (resumeCardId && (finishSend || serverCardSent)) {
        try {
          const data = await checkPaymentReturn(token, resumeCardId)
          if (data?.card?.sent) {
            serverCardSent = true
            serverDestinations = Array.isArray(data.card.destinations)
              ? data.card.destinations.map((entry: unknown) => String(entry || '').trim()).filter(Boolean)
              : serverDestinations
          }
          const nextCredits = parseCreditBalance(data.creditBalance)
          if (nextCredits !== null) {
            accountCredits = nextCredits
            setCredits(nextCredits)
            window.localStorage.setItem(creditStorageKey, String(nextCredits))
          }
        } catch {
          // The on-screen send result is still used below.
        }
      }

      if (serverCardSent) {
        setHasSentCurrentCard(true)
      }

      clearCheckoutResume()
      clearCheckoutResumeQueryParam()

      const creditText =
        accountCredits === null
          ? 'your credits'
          : `${accountCredits} ${accountCredits === 1 ? 'credit' : 'credits'}`
      const sentTo = (serverDestinations[0] || expectedDestinations[0] || '').trim()

      if (!paymentPaid) {
        setCreditNotice('We could not confirm the payment yet. Refresh this page in a minute.')
        if (resumeCardId && !cardIsBack) {
          setDeliveryNotice('Your card is not back on this screen yet. Open it from My account if it stays missing.')
        }
        return
      }

      if (resumeCardId && !cardIsBack && !serverCardAvailable) {
        setCreditNotice(`Payment received. You now have ${creditText}.`)
        setDeliveryNotice('The card did not come back after payment. Open it from My account, then send it.')
        return
      }

      if (resumeCardId && !cardIsBack) {
        try {
          cardIsBack = await bringCheckoutCardBack(resumeCardId, token)
        } catch {
          cardIsBack = false
        }
      }

      if (resumeCardId && !cardIsBack) {
        setCreditNotice(`Payment received. You now have ${creditText}.`)
        setDeliveryNotice('The card did not come back after payment. Open it from My account, then send it.')
        return
      }

      if (finishSend && !serverCardSent && !hasSentCurrentCardRef.current) {
        setCreditNotice(`Payment received. You now have ${creditText}.`)
        setDeliveryNotice(
          destinationsBack
            ? 'Your card is back, but it was not sent. Tap Send this card to finish.'
            : 'Your card is back. Add the recipient again, then tap Send this card.',
        )
        return
      }

      if (serverCardSent || (finishSend && hasSentCurrentCardRef.current)) {
        setCreditNotice(`Payment received. You now have ${creditText}.`)
        setDeliveryNotice(sentTo ? `Your card was sent to ${sentTo}.` : 'Your card was sent.')
        return
      }

      if (printOrder) {
        setCreditNotice(`Thanks! Your credits are updated. You now have ${creditText}.`)
        setDeliveryNotice('Your print order details are ready.')
        return
      }

      if (resumeCardId) {
        setCreditNotice(`Thanks! Your credits are updated. You now have ${creditText}.`)
        setDeliveryNotice('Your card and recipients are ready to send.')
        return
      }

      setCreditNotice(`Thanks! Your credits are updated. You now have ${creditText}.`)
    }

    void refreshAfterPurchase()
  }, [])

  useEffect(() => {
    if (!pendingFinishSendAfterPurchaseRef.current || !card || hasSentCurrentCard || isDelivering) {
      return
    }
    if (credits < sendCreditCostSingle) {
      return
    }
    const form = deliveryFormRef.current
    if (!form) {
      return
    }
    pendingFinishSendAfterPurchaseRef.current = false
    form.requestSubmit()
  }, [card, credits, hasSentCurrentCard, isDelivering, sendFormVisible])

  const accountSessionToken = accountSession?.token || ''
  useEffect(() => {
    if (!accountSessionToken || isRecipientView || !hasConversionCheckPending()) {
      return
    }
    void reportCreditPurchaseConversions({ token: accountSessionToken, apiUrl })
  }, [accountSessionToken, isRecipientView])

  useEffect(() => {
    if (step === 'front') {
      setHasViewedFront(true)
      trackLanding('card_revealed')
    }

    if (step === 'inside') {
      setHasViewedInside(true)
    }
  }, [step])

  useEffect(() => {
    if (!keepScreenAwake) {
      void releaseScreenStayAwake()
      return
    }

    let cancelled = false

    const run = async () => {
      if (cancelled) {
        return
      }
      await acquireScreenStayAwake()
    }

    void run()

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && keepScreenAwakeRef.current) {
        void acquireScreenStayAwake()
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', handleVisibility)
      void releaseScreenStayAwake()
    }
  }, [keepScreenAwake])

  useEffect(() => {
    if (!isGenerating) {
      setGenerationProgress(0)
      return
    }

    // The server doesn't report real progress, so ease toward (never reach) 100% over a typical run.
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt
      setGenerationProgress(generationProgressCeiling * (1 - Math.exp(-elapsed / generationProgressTimeConstantMs)))
    }, 250)

    return () => window.clearInterval(timer)
  }, [isGenerating])

  useEffect(() => {
    if (!isGenerating || !window.matchMedia('(max-width: 980px)').matches) {
      return
    }

    const frame = window.requestAnimationFrame(() => {
      previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })

    return () => window.cancelAnimationFrame(frame)
  }, [isGenerating])

  useEffect(() => {
    if (!isAddingPhotos) {
      setPhotoAddElapsed(0)
      return
    }

    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setPhotoAddElapsed(Math.floor((Date.now() - startedAt) / 1000))
    }, 250)

    return () => window.clearInterval(timer)
  }, [isAddingPhotos])

  useEffect(() => {
    if (!sharedCardId) {
      return
    }

    const loadSharedCard = async () => {
      setIsLoadingSharedCard(true)
      setError('')

      try {
        const response = await fetch(apiUrl(`/api/cards/${encodeURIComponent(sharedCardId)}`))
        const data = await getApiJson(response, 'Unable to load the shared card.')

        if (!response.ok) {
          throw new Error(data.error || 'Unable to load the shared card.')
        }

        const shared = data as SharedCard
        setSharedCard(shared)
        setDetails((current) => ({
          ...current,
          recipientName: shared.details.recipientName || current.recipientName,
          recipientType: shared.details.recipientType || current.recipientType,
          senderName: shared.details.senderName || current.senderName,
          occasion: shared.details.occasion || current.occasion,
        }))
        const copy = normalizeCardCopy(
          shared.card.message,
          shared.card.closing,
          shared.details.senderName || senderLabel,
        )
        setCard({
          ...shared.card,
          message: copy.message,
          closing: copy.closing,
        })
        setCardGreeting(shared.greeting || null)
        setCardSignature(shared.signature || null)
        setShowEditor(false)
        setShowCompletionNote(false)
        setStep('envelope')
      } catch (caughtError) {
        setError(getFriendlyErrorMessage(caughtError, 'Unable to load the shared card.'))
      } finally {
        setIsLoadingSharedCard(false)
      }
    }

    void loadSharedCard()
  }, [sharedCardId])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const prefill = getThankYouCardPrefill()
    if (!prefill) {
      return
    }

    setDetails((current) => ({
      ...current,
      senderName: prefill.senderName || current.senderName,
      recipientName: prefill.recipientName || current.recipientName,
      occasion: prefill.occasion || current.occasion,
      recipientType: current.recipientType || 'friend',
    }))
    setCreditNotice('Starting a thank-you card for you.')
  }, [isRecipientView])

  useEffect(() => {
    if (!isRecipientView || !sharedCardId || !card) {
      return
    }

    if (!(step === 'front' || step === 'inside')) {
      return
    }

    const loadThankYouStatus = async () => {
      try {
        const response = await fetch(apiUrl(`/api/cards/${encodeURIComponent(sharedCardId)}/thank-you`))
        const data = await getApiJson(response, 'Unable to check thank-you options.')
        if (!response.ok) {
          setThankYouAvailable(false)
          return
        }

        setThankYouAvailable(Boolean(data.available))
        setThankYouAlreadySent(Boolean(data.alreadySent))
        if (Array.isArray(data.presets) && data.presets.length > 0) {
          setThankYouPresetsState(
            data.presets.map((preset: { id: string; label: string; allowsCustom?: boolean }) => ({
              id: preset.id,
              label: preset.label,
              allowsCustom: Boolean(preset.allowsCustom),
            })),
          )
          setSelectedThankYouPreset(data.presets[0].id)
        }
        if (data.alreadySent) {
          setThankYouNotice('Your thank-you was already sent to the sender.')
        }
      } catch {
        setThankYouAvailable(false)
      }
    }

    void loadThankYouStatus()
  }, [card, isRecipientView, sharedCardId, step])

  useEffect(() => {
    if (isRecipientView) {
      return
    }

    const stored = readStoredGenerationJob()
    if (!stored?.jobId) {
      return
    }

    if (Date.now() - stored.startedAt > generateJobClientTimeoutMs) {
      clearStoredGenerationJob()
      setError('A previous card took too long to finish. Please try again. Your credits are still in your account.')
      return
    }

    if (stored.details) {
      setDetails((current) => ({
        ...current,
        ...stored.details,
      }))
    }
    if (stored.photoCount > 0) {
      lastGeneratePhotoCountRef.current = Math.max(lastGeneratePhotoCountRef.current, stored.photoCount)
    }

    const signatureName = stored.details?.senderName?.trim() || 'Your Name'
    void followGenerationJobRef.current(stored.jobId, signatureName)
  }, [isRecipientView])

  const updateDetails = (field: keyof CardDetails, value: string) => {
    setError('')
    setDetails((current) => ({
      ...current,
      [field]: value,
    }))
  }

  const applyInterviewDetails = (next: Partial<CardDetails>) => {
    setDetails((current) => ({
      ...current,
      senderName: next.senderName?.trim() || current.senderName,
      recipientName: next.recipientName?.trim() || current.recipientName,
      recipientType: next.recipientType?.trim() || current.recipientType,
      occasion: next.occasion?.trim() || current.occasion,
      tone:
        next.tone && toneOptions.includes(next.tone)
          ? next.tone
          : current.tone,
      imageStyle:
        next.imageStyle && styleOptions.includes(next.imageStyle)
          ? next.imageStyle
          : current.imageStyle,
      keyDetails: next.keyDetails?.trim() || current.keyDetails,
    }))
    setHighlightInvalidFields(false)
    setError('')
  }

  const scrollInterviewThreadToBottom = () => {
    const thread = interviewThreadRef.current
    if (!thread) {
      return
    }
    thread.scrollTop = thread.scrollHeight
  }

  const stopInterviewStreamLoop = () => {
    interviewStreamDesiredRef.current = false
    interviewStreamPausedRef.current = false
    interviewStreamLoopIdRef.current += 1
    if (interviewStreamChunkTimerRef.current) {
      window.clearInterval(interviewStreamChunkTimerRef.current)
      interviewStreamChunkTimerRef.current = 0
    }
    const recorder = interviewMediaRecorderRef.current
    interviewMediaRecorderRef.current = null
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.ondataavailable = null
        recorder.onerror = null
        recorder.onstop = null
        recorder.stop()
      } catch {
        // Ignore.
      }
    }
  }

  const appendStreamTranscript = (chunkText: string) => {
    const cleaned = chunkText.replace(/\s+/g, ' ').trim()
    if (!cleaned || isJunkInterviewTranscript(cleaned)) {
      return
    }
    interviewLastSpeechResultAtRef.current = Date.now()
    const merged = `${interviewBaseDraftRef.current} ${cleaned}`.replace(/\s+/g, ' ').trim()
    interviewBaseDraftRef.current = merged
    interviewLatestDraftRef.current = merged
    setInterviewDraft(merged)
    scheduleVoiceAutoSend(interviewVoicePauseMs)
  }

  const handleInterviewStreamChunk = (blob: Blob) => {
    if (!blob || blob.size < 400) {
      return
    }
    if (
      !interviewStreamDesiredRef.current ||
      interviewStreamPausedRef.current ||
      isInterviewingRef.current ||
      interviewSpeakingRef.current ||
      Date.now() < interviewMicIgnoreUntilRef.current
    ) {
      return
    }
    if (interviewStreamTranscribingRef.current) {
      return
    }
    interviewStreamTranscribingRef.current = true
    interviewLastSpeechResultAtRef.current = Date.now()
    void (async () => {
      try {
        const prompt = (interviewLatestDraftRef.current || interviewBaseDraftRef.current || '')
          .trim()
          .slice(-180)
        const text = await transcribeInterviewAudioChunk(blob, prompt)
        if (
          !interviewStreamDesiredRef.current ||
          interviewStreamPausedRef.current ||
          isInterviewingRef.current ||
          interviewSpeakingRef.current
        ) {
          return
        }
        appendStreamTranscript(text)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to transcribe that audio.'
        if (showCardInterviewRef.current && interviewStreamDesiredRef.current) {
          setInterviewNotice(`${message} Keep talking — or type your reply.`)
        }
      } finally {
        interviewStreamTranscribingRef.current = false
      }
    })()
  }

  /** One MediaRecorder for the whole Chrome chat — start once, never restart mid-session. */
  const ensureInterviewMediaRecorder = () => {
    if (interviewMediaRecorderRef.current) {
      return interviewMediaRecorderRef.current
    }
    if (!interviewMicStreamIsLive() || !interviewMicStream) {
      return null
    }
    const mimeType = pickInterviewRecorderMimeType()
    let recorder: MediaRecorder
    try {
      recorder = mimeType
        ? new MediaRecorder(interviewMicStream, { mimeType })
        : new MediaRecorder(interviewMicStream)
    } catch {
      return null
    }
    recorder.ondataavailable = (event) => {
      const raw = event.data
      if (!raw) {
        return
      }
      const blob =
        raw.type || !mimeType
          ? raw
          : new Blob([raw], { type: mimeType })
      handleInterviewStreamChunk(blob)
    }
    recorder.onerror = () => {
      if (showCardInterviewRef.current) {
        setInterviewNotice('Mic capture hit a snag — tap Talk to continue, or type your reply.')
      }
    }
    interviewMediaRecorderRef.current = recorder
    return recorder
  }

  const armInterviewStreamDataPump = () => {
    if (interviewStreamChunkTimerRef.current) {
      window.clearInterval(interviewStreamChunkTimerRef.current)
      interviewStreamChunkTimerRef.current = 0
    }
    // iOS often ignores start(timeslice). requestData() (or stop/start on the same stream)
    // keeps chunks flowing without a new getUserMedia.
    interviewStreamChunkTimerRef.current = window.setInterval(() => {
      const recorder = interviewMediaRecorderRef.current
      if (!recorder || !interviewStreamDesiredRef.current || interviewStreamPausedRef.current) {
        return
      }
      if (recorder.state !== 'recording') {
        return
      }
      try {
        if (typeof recorder.requestData === 'function') {
          recorder.requestData()
          return
        }
      } catch {
        // Fall through to stop/start on the same stream.
      }
      try {
        recorder.stop()
      } catch {
        return
      }
      window.setTimeout(() => {
        const current = interviewMediaRecorderRef.current
        if (
          !current ||
          current !== recorder ||
          !interviewStreamDesiredRef.current ||
          interviewStreamPausedRef.current ||
          current.state !== 'inactive'
        ) {
          return
        }
        try {
          current.start()
        } catch {
          // Ignore — Talk can revive.
        }
      }, 60)
    }, 2200)
  }

  const pauseInterviewStreamListening = () => {
    interviewStreamPausedRef.current = true
    interviewMicIgnoreUntilRef.current = Number.POSITIVE_INFINITY
    // Keep the recorder running — only ignore chunks — so we never restart mid-chat.
    setIsInterviewListening(false)
  }

  const resumeInterviewStreamListening = (options?: { announce?: boolean }) => {
    if (!preferStreamInterviewListen()) {
      return
    }
    if (!interviewMicStreamIsLive()) {
      void startStreamInterviewListening(options)
      return
    }
    interviewListenDesiredRef.current = true
    interviewStreamDesiredRef.current = true
    interviewStreamPausedRef.current = false
    interviewMicIgnoreUntilRef.current = Date.now() + 600
    const recorder = ensureInterviewMediaRecorder()
    if (!recorder) {
      setInterviewNotice('Voice capture isn’t available in this browser — type your reply instead.')
      return
    }
    try {
      if (recorder.state === 'inactive') {
        recorder.start()
        armInterviewStreamDataPump()
      } else if (recorder.state === 'paused') {
        recorder.resume()
        armInterviewStreamDataPump()
      }
    } catch {
      setInterviewNotice('Couldn’t start the microphone — tap Talk to try again, or type your reply.')
      return
    }
    interviewListenActiveRef.current = true
    setIsInterviewListening(true)
    if (options?.announce !== false) {
      setInterviewNotice(
        interviewVoiceLoopRef.current
          ? 'Listening… just pause when you’re finished.'
          : 'Listening… tell Genie about the card, then tap I’m done.',
      )
    }
  }

  const startStreamInterviewListening = async (options?: { announce?: boolean }) => {
    if (isInterviewingRef.current) {
      return
    }

    // Already recording on the long session — just un-ignore chunks.
    if (
      interviewMediaRecorderRef.current &&
      interviewMediaRecorderRef.current.state !== 'inactive' &&
      interviewMicStreamIsLive()
    ) {
      resumeInterviewStreamListening(options)
      return
    }

    const recognition = interviewRecognitionRef.current
    interviewRecognitionRef.current = null
    if (recognition) {
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.abort()
      } catch {
        // Ignore.
      }
    }

    const access = await ensureMicrophoneAccess({ holdStream: true })
    if (access !== 'granted' || !interviewMicStreamIsLive()) {
      setInterviewNotice(
        'Microphone permission is needed to talk to Genie. You can still type your reply.',
      )
      return
    }
    if (!showCardInterviewRef.current) {
      return
    }

    interviewListenDesiredRef.current = true
    interviewStreamDesiredRef.current = true
    interviewStreamPausedRef.current = false
    interviewMicIgnoreUntilRef.current = Date.now()
    interviewBaseDraftRef.current = (
      interviewLatestDraftRef.current ||
      interviewBaseDraftRef.current ||
      interviewDraft
    ).trim()
    interviewLastSpeechResultAtRef.current = Date.now()

    const recorder = ensureInterviewMediaRecorder()
    if (!recorder) {
      setInterviewNotice('Voice capture isn’t available in this browser — type your reply instead.')
      return
    }

    try {
      if (recorder.state === 'inactive') {
        recorder.start()
        armInterviewStreamDataPump()
      } else if (recorder.state === 'paused') {
        recorder.resume()
        armInterviewStreamDataPump()
      }
    } catch {
      setInterviewNotice('Couldn’t start the microphone — tap Talk to try again, or type your reply.')
      return
    }

    interviewListenActiveRef.current = true
    setIsInterviewListening(true)
    if (options?.announce !== false) {
      setInterviewNotice(
        interviewVoiceLoopRef.current
          ? 'Listening… just pause when you’re finished.'
          : 'Listening… tell Genie about the card, then tap I’m done.',
      )
    }
  }

  const stopInterviewListening = () => {
    interviewListenDesiredRef.current = false
    interviewListenActiveRef.current = false
    stopInterviewStreamLoop()
    if (interviewAutoSendTimerRef.current) {
      window.clearTimeout(interviewAutoSendTimerRef.current)
      interviewAutoSendTimerRef.current = 0
    }
    if (interviewInterimFinalizeTimerRef.current) {
      window.clearTimeout(interviewInterimFinalizeTimerRef.current)
      interviewInterimFinalizeTimerRef.current = 0
    }
    if (interviewListenWatchdogRef.current) {
      window.clearTimeout(interviewListenWatchdogRef.current)
      interviewListenWatchdogRef.current = 0
    }
    const recognition = interviewRecognitionRef.current
    interviewRecognitionRef.current = null
    if (recognition) {
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      try {
        recognition.stop()
      } catch {
        try {
          recognition.abort()
        } catch {
          // Ignore browsers that throw when recognition is already stopped.
        }
      }
    }
    setIsInterviewListening(false)
  }

  const pauseInterviewListeningForFinalWords = async () => {
    interviewListenDesiredRef.current = false
    const recognition = interviewRecognitionRef.current
    if (!recognition) {
      setIsInterviewListening(false)
      return
    }

    await new Promise<void>((resolve) => {
      const finish = () => {
        recognition.onresult = null
        recognition.onerror = null
        recognition.onend = null
        interviewRecognitionRef.current = null
        setIsInterviewListening(false)
        resolve()
      }

      const previousOnResult = recognition.onresult
      recognition.onresult = (event) => {
        previousOnResult?.(event)
      }
      recognition.onerror = () => {
        finish()
      }
      recognition.onend = () => {
        finish()
      }

      try {
        recognition.stop()
      } catch {
        finish()
        return
      }

      window.setTimeout(() => {
        if (interviewRecognitionRef.current === recognition) {
          try {
            recognition.abort()
          } catch {
            // Already stopped.
          }
          finish()
        }
      }, 700)
    })
  }

  const clearInterviewAutoSend = () => {
    if (interviewAutoSendTimerRef.current) {
      window.clearTimeout(interviewAutoSendTimerRef.current)
      interviewAutoSendTimerRef.current = 0
    }
    if (interviewInterimFinalizeTimerRef.current) {
      window.clearTimeout(interviewInterimFinalizeTimerRef.current)
      interviewInterimFinalizeTimerRef.current = 0
    }
  }

  const scheduleVoiceAutoSend = (delayMs = interviewVoicePauseMs) => {
    if (!interviewVoiceLoopRef.current || isInterviewingRef.current || interviewSpeakingRef.current) {
      return
    }
    if (interviewAutoSendTimerRef.current) {
      window.clearTimeout(interviewAutoSendTimerRef.current)
      interviewAutoSendTimerRef.current = 0
    }
    interviewAutoSendTimerRef.current = window.setTimeout(() => {
      interviewAutoSendTimerRef.current = 0
      if (!interviewVoiceLoopRef.current || isInterviewingRef.current || interviewSpeakingRef.current) {
        return
      }
      const text = (interviewLatestDraftRef.current || interviewBaseDraftRef.current).trim()
      if (text.length < 2) {
        return
      }
      void sendCardInterviewRef.current()
    }, delayMs)
  }

  const armInterviewListenWatchdog = () => {
    if (interviewListenWatchdogRef.current) {
      window.clearTimeout(interviewListenWatchdogRef.current)
    }
    // Soft safety net only. Mobile recognition ends often (continuous:false); onend restarts it.
    // Aggressive reconnects were flashing “Mic paused” and killing live sessions.
    interviewListenWatchdogRef.current = window.setTimeout(() => {
      interviewListenWatchdogRef.current = 0
      if (
        !interviewListenDesiredRef.current ||
        isInterviewingRef.current ||
        interviewSpeakingRef.current ||
        !showCardInterviewRef.current
      ) {
        return
      }
      // Recognition object gone / inactive but we still want to listen — quiet revive.
      if (!interviewRecognitionRef.current || !interviewListenActiveRef.current) {
        startInterviewListening({ announce: false })
        return
      }
      const quietForMs = Date.now() - interviewLastSpeechResultAtRef.current
      if (quietForMs < 22000) {
        armInterviewListenWatchdog()
        return
      }
      interviewListenRestartCountRef.current += 1
      if (interviewListenRestartCountRef.current <= 1) {
        startInterviewListening({ announce: false })
        return
      }
      // Keep the Listening UI; don’t nag. User can tap Talk if needed.
      armInterviewListenWatchdog()
    }, 12000)
  }

  const startInterviewListening = (options?: { announce?: boolean }) => {
    if (preferStreamInterviewListen()) {
      void startStreamInterviewListening(options)
      return
    }

    if (!interviewSpeechSupported || isInterviewingRef.current) {
      return
    }

    // Prevent rapid stop/start loops (each recognition.start() can flash Chrome’s mic toast).
    if (
      Date.now() - interviewListenStartAtRef.current < 1200 &&
      interviewRecognitionRef.current &&
      interviewListenActiveRef.current
    ) {
      return
    }

    stopInterviewListening()
    const recognition = getInterviewSpeechRecognition()
    if (!recognition) {
      setInterviewNotice('Voice isn’t available in this browser — type your reply instead.')
      return
    }

    const continuousListen = preferContinuousInterviewListen()
    interviewListenDesiredRef.current = true
    interviewListenActiveRef.current = false
    interviewListenStartAtRef.current = Date.now()
    interviewBaseDraftRef.current = (
      interviewLatestDraftRef.current ||
      interviewBaseDraftRef.current ||
      interviewDraft
    ).trim()
    interviewLastSpeechResultAtRef.current = Date.now()
    // Chrome iOS: continuous true = one mic-toast per listen turn, not after every pause.
    // Mobile Safari: continuous false + onend restart is still more reliable.
    recognition.continuous = continuousListen
    recognition.interimResults = true
    recognition.lang = 'en-US'
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      interviewLastSpeechResultAtRef.current = Date.now()
      interviewListenRestartCountRef.current = 0
      armInterviewListenWatchdog()

      // Keep the Chrome mic session alive across Genie turns — ignore echo / self-speech.
      if (
        isInterviewingRef.current ||
        interviewSpeakingRef.current ||
        Date.now() < interviewMicIgnoreUntilRef.current
      ) {
        return
      }

      let finalChunk = ''
      let interimChunk = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const transcript = String(result?.[0]?.transcript || '')
        if (result.isFinal) {
          finalChunk += transcript
        } else {
          interimChunk += transcript
        }
      }

      if (finalChunk) {
        if (interviewInterimFinalizeTimerRef.current) {
          window.clearTimeout(interviewInterimFinalizeTimerRef.current)
          interviewInterimFinalizeTimerRef.current = 0
        }
        const merged = `${interviewBaseDraftRef.current} ${finalChunk}`.replace(/\s+/g, ' ').trim()
        interviewBaseDraftRef.current = merged
        interviewLatestDraftRef.current = merged
        setInterviewDraft(merged)
        scheduleVoiceAutoSend(interviewVoicePauseMs)
      } else if (interimChunk) {
        const merged = `${interviewBaseDraftRef.current} ${interimChunk}`.replace(/\s+/g, ' ').trim()
        interviewLatestDraftRef.current = merged
        setInterviewDraft(merged)
        if (interviewAutoSendTimerRef.current) {
          window.clearTimeout(interviewAutoSendTimerRef.current)
          interviewAutoSendTimerRef.current = 0
        }
        if (interviewInterimFinalizeTimerRef.current) {
          window.clearTimeout(interviewInterimFinalizeTimerRef.current)
        }
        interviewInterimFinalizeTimerRef.current = window.setTimeout(() => {
          interviewInterimFinalizeTimerRef.current = 0
          if (!interviewVoiceLoopRef.current || isInterviewingRef.current || interviewSpeakingRef.current) {
            return
          }
          if (Date.now() < interviewMicIgnoreUntilRef.current) {
            return
          }
          const text = (interviewLatestDraftRef.current || '').trim()
          if (text.length < 2) {
            return
          }
          interviewBaseDraftRef.current = text
          scheduleVoiceAutoSend(900)
        }, interviewInterimFinalizeMs)
      }
    }
    recognition.onerror = (event) => {
      const code = String(event?.error || '')
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        interviewListenDesiredRef.current = false
        interviewVoiceLoopRef.current = false
        setInterviewVoiceLoop(false)
        setIsInterviewListening(false)
        setInterviewNotice('Microphone permission is needed to talk to Genie. You can still type your reply.')
        return
      }
      if (code === 'aborted' || code === 'no-speech' || code === 'interrupted') {
        return
      }
      if (isInterviewingRef.current || interviewSpeakingRef.current) {
        return
      }
      if (code === 'network' || code === 'audio-capture') {
        window.setTimeout(() => {
          if (
            interviewListenDesiredRef.current &&
            !isInterviewingRef.current &&
            !interviewSpeakingRef.current &&
            Date.now() - interviewListenStartAtRef.current > 2000
          ) {
            startInterviewListening({ announce: false })
          }
        }, 900)
        return
      }
      setInterviewNotice('Still listening… keep talking, or type your reply.')
    }
    recognition.onend = () => {
      interviewListenActiveRef.current = false
      setIsInterviewListening(false)

      // Session died while Genie was speaking / thinking — drop the dead handle so we
      // restart for real after the follow-up (otherwise UI shows Listening but hears nothing).
      if (isInterviewingRef.current || interviewSpeakingRef.current) {
        if (interviewRecognitionRef.current === recognition) {
          interviewRecognitionRef.current = null
        }
        return
      }

      if (!interviewListenDesiredRef.current) {
        if (interviewRecognitionRef.current === recognition) {
          interviewRecognitionRef.current = null
        }
        return
      }

      const pendingText = (interviewLatestDraftRef.current || interviewBaseDraftRef.current).trim()
      if (pendingText.length >= 2 && interviewVoiceLoopRef.current && !interviewAutoSendTimerRef.current) {
        scheduleVoiceAutoSend(700)
      }
      // continuous:true sessions should rarely end; when they do, wait longer so we don’t
      // immediately re-trigger Chrome’s mic toast mid-sentence.
      const restartDelay = continuousListen ? 650 : 200
      window.setTimeout(() => {
        if (
          !interviewListenDesiredRef.current ||
          isInterviewingRef.current ||
          interviewSpeakingRef.current
        ) {
          return
        }
        if (interviewRecognitionRef.current && interviewRecognitionRef.current !== recognition) {
          return
        }
        try {
          recognition.start()
          interviewListenActiveRef.current = true
          interviewListenStartAtRef.current = Date.now()
          interviewRecognitionRef.current = recognition
          setIsInterviewListening(true)
          armInterviewListenWatchdog()
        } catch {
          interviewRecognitionRef.current = null
          interviewListenActiveRef.current = false
          if (Date.now() - interviewListenStartAtRef.current > 1500) {
            startInterviewListening({ announce: false })
          }
        }
      }, restartDelay)
    }

    interviewRecognitionRef.current = recognition
    try {
      recognition.start()
      interviewListenActiveRef.current = true
      setIsInterviewListening(true)
      armInterviewListenWatchdog()
      if (options?.announce !== false) {
        setInterviewNotice(
          interviewVoiceLoopRef.current
            ? 'Listening… just pause when you’re finished.'
            : 'Listening… tell Genie about the card, then tap I’m done.',
        )
      }
    } catch {
      interviewListenDesiredRef.current = false
      interviewListenActiveRef.current = false
      interviewRecognitionRef.current = null
      setIsInterviewListening(false)
      setInterviewNotice('Couldn’t start the microphone — tap Talk to try again, or type your reply.')
    }
  }

  /**
   * Reuse a live SpeechRecognition session when it’s actually running. If Genie’s TTS killed
   * the session, start fresh so “Listening…” means the mic can hear again.
   */
  const ensureInterviewListening = (options?: { announce?: boolean }) => {
    if (preferStreamInterviewListen()) {
      // Never tear down the MediaStream/recorder — only stop ignoring chunks.
      resumeInterviewStreamListening(options)
      return
    }

    if (!interviewSpeechSupported || isInterviewingRef.current) {
      return
    }
    if (
      interviewRecognitionRef.current &&
      interviewListenDesiredRef.current &&
      interviewListenActiveRef.current
    ) {
      interviewListenDesiredRef.current = true
      setIsInterviewListening(true)
      armInterviewListenWatchdog()
      if (options?.announce !== false) {
        setInterviewNotice(
          interviewVoiceLoopRef.current
            ? 'Listening… just pause when you’re finished.'
            : 'Listening… tell Genie about the card, then tap I’m done.',
        )
      }
      return
    }
    // Dead or missing session — must call start() (may show Chrome’s mic toast once).
    interviewRecognitionRef.current = null
    interviewListenActiveRef.current = false
    startInterviewListening(options)
  }

  const runGenieVoiceTurn = async (
    text: string,
    thenListen: boolean,
    prefetchedBlob?: Blob | null,
  ) => {
    if (!interviewVoiceLoopRef.current) {
      return false
    }
    clearInterviewAutoSend()
    const useStreamMic = preferStreamInterviewListen()
    if (useStreamMic) {
      // One long MediaStream session — pause chunking only; never release/restart the mic.
      pauseInterviewStreamListening()
      interviewListenDesiredRef.current = true
      interviewStreamDesiredRef.current = true
    } else if (preferContinuousInterviewListen()) {
      interviewListenDesiredRef.current = true
      interviewMicIgnoreUntilRef.current = Number.POSITIVE_INFINITY
      setIsInterviewListening(false)
    } else {
      stopInterviewListening()
    }
    interviewSpeakingRef.current = true
    setIsInterviewSpeaking(true)
    setInterviewNotice('Genie is getting ready…')
    let played = false
    try {
      played = await speakGenieAloud(text, undefined, () => {
        if (interviewSpeakingRef.current && showCardInterviewRef.current) {
          setInterviewNotice('Genie is speaking…')
        }
      }, prefetchedBlob)
    } finally {
      interviewSpeakingRef.current = false
      setIsInterviewSpeaking(false)
      interviewMicIgnoreUntilRef.current = Date.now() + 700
    }
    if (!interviewVoiceLoopRef.current || !showCardInterviewRef.current || isInterviewingRef.current) {
      return played
    }
    if (!played) {
      setPendingHearGenieText(text)
      if (thenListen && (interviewSpeechSupported || useStreamMic)) {
        setInterviewNotice('Couldn’t play audio — tap Hear Genie, or just keep talking.')
        ensureInterviewListening({ announce: false })
      } else {
        setInterviewNotice('Couldn’t play audio — tap Hear Genie to hear that aloud.')
      }
      return false
    }
    setPendingHearGenieText(null)
    if (thenListen && (interviewSpeechSupported || useStreamMic)) {
      await new Promise((resolve) => {
        window.setTimeout(resolve, useStreamMic ? 200 : 280)
      })
      if (!interviewVoiceLoopRef.current || !showCardInterviewRef.current || isInterviewingRef.current) {
        return true
      }
      ensureInterviewListening({ announce: true })
    } else if (useStreamMic) {
      stopInterviewListening()
      releaseInterviewMicStream()
    } else if (preferContinuousInterviewListen()) {
      stopInterviewListening()
    }
    return true
  }

  const hearPendingGenie = () => {
    const text = pendingHearGenieText || greetingForInterviewMode(interviewMode)
    setPendingHearGenieText(null)
    interviewVoiceLoopRef.current = true
    setInterviewVoiceLoop(true)
    void unlockGenieSpeechAudio()
    void acquireScreenStayAwake()
    void runGenieVoiceTurn(text, true)
  }

  const previewLampGenieVoice = async (voice: LampGenieVoiceId) => {
    setPreviewingLampVoice(voice)
    setInterviewNotice(`Playing ${lampGenieVoiceLabel(voice)}…`)
    try {
      await speakGenieAloud(
        `Hi, I'm Genie with the ${lampGenieVoiceLabel(voice)} voice. If you like how I sound, tap Use this voice.`,
        voice,
      )
    } finally {
      setPreviewingLampVoice((current) => (current === voice ? null : current))
      setInterviewNotice(`Current voice: ${lampGenieVoiceLabel(lampGenieVoice)}.`)
    }
  }

  const chooseLampGenieVoice = (voice: LampGenieVoiceId) => {
    persistLampGenieVoice(voice)
    setLampGenieVoice(voice)
    setShowLampVoicePicker(false)
    setInterviewNotice(`Lamp Genie will use ${lampGenieVoiceLabel(voice)} from now on.`)
  }

  const disconnectLampGenieRealtime = () => {
    lampGenieRealtimeGenerationRef.current += 1
    const session = lampGenieRealtimeRef.current
    lampGenieRealtimeRef.current = null
    try {
      session?.disconnect()
    } catch {
      // Ignore.
    }
    interviewVoiceLoopRef.current = false
    setInterviewVoiceLoop(false)
    interviewSpeakingRef.current = false
    setIsInterviewSpeaking(false)
    setIsInterviewListening(false)
    setIsInterviewThinking(false)
    setIsLampMicLive(false)
  }

  const startLampGenieRealtimeSession = () => {
    disconnectLampGenieRealtime()
    stopInterviewListening()
    stopGenieSpeech()
    releaseInterviewMicStream()
    setPendingHearGenieText(null)

    const canRealtime =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof RTCPeerConnection !== 'undefined'

    if (!canRealtime) {
      interviewVoiceLoopRef.current = false
      setInterviewVoiceLoop(false)
      setIsInterviewSpeaking(false)
      setInterviewNotice('Voice isn’t available in this browser — type your reply instead.')
      return
    }

    interviewVoiceLoopRef.current = true
    setInterviewVoiceLoop(true)
    setInterviewComplete(false)
    setInterviewMessages([])
    setInterviewDraft('')
    interviewBaseDraftRef.current = ''
    interviewLatestDraftRef.current = ''
    setInterviewNotice('Allow the microphone once — Genie will keep listening for this chat.')
    setIsInterviewThinking(true)
    void unlockGenieSpeechAudio()
    void acquireScreenStayAwake()

    const generation = lampGenieRealtimeGenerationRef.current
    void (async () => {
      try {
        const session = await connectLampGenieRealtime({
          apiUrl,
          voice: lampGenieVoice,
          shopperFirstName: accountFirstName || undefined,
          handlers: {
            onNotice: (message) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              setInterviewNotice(message)
            },
            onListening: (listening) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              setIsInterviewListening(listening)
            },
            onMicLive: (live) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              setIsLampMicLive(live)
            },
            onSpeaking: (speaking) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              interviewSpeakingRef.current = speaking
              setIsInterviewSpeaking(speaking)
            },
            onThinking: (thinking) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              setIsInterviewThinking(thinking)
              if (thinking) {
                window.requestAnimationFrame(() => {
                  scrollInterviewThreadToBottom()
                })
              }
            },
            onUserTranscript: (text, isFinal) => {
              if (lampGenieRealtimeGenerationRef.current !== generation || !text.trim()) {
                return
              }
              if (!isFinal) {
                const partial = text.trim()
                interviewLatestDraftRef.current = partial
                setInterviewDraft(partial)
                window.requestAnimationFrame(() => {
                  scrollInterviewThreadToBottom()
                })
                return
              }
              const cleaned = text.trim()
              setInterviewDraft('')
              interviewLatestDraftRef.current = ''
              interviewBaseDraftRef.current = ''
              setInterviewMessages((current) => [...current, { role: 'user', content: cleaned }])
            },
            onAssistantTranscript: (text, isFinal) => {
              if (lampGenieRealtimeGenerationRef.current !== generation || !text.trim()) {
                return
              }
              // Stream Genie’s words into the last bubble while speaking.
              if (!isFinal) {
                const partial = text.trim()
                setInterviewMessages((current) => {
                  const last = current[current.length - 1]
                  if (last?.role === 'assistant') {
                    return [...current.slice(0, -1), { role: 'assistant', content: partial }]
                  }
                  return [...current, { role: 'assistant', content: partial }]
                })
                window.requestAnimationFrame(() => {
                  scrollInterviewThreadToBottom()
                })
                return
              }
              const cleaned = text.trim()
              setInterviewMessages((current) => {
                const last = current[current.length - 1]
                if (last?.role === 'assistant') {
                  return [...current.slice(0, -1), { role: 'assistant', content: cleaned }]
                }
                return [...current, { role: 'assistant', content: cleaned }]
              })
            },
            onDetails: (details) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              applyInterviewDetails(details)
            },
            onComplete: (details) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              applyInterviewDetails(details)
              setInterviewComplete(true)
              setInterviewNotice(LAMP_GENIE_COMPLETE_LINE)
              window.setTimeout(() => {
                document
                  .querySelector('.form-panel .field-grid')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }, 80)
            },
            onError: (message) => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              setInterviewNotice(message)
            },
            onConnected: () => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              setInterviewNotice('Genie is about to say hello…')
            },
            onDisconnected: () => {
              if (lampGenieRealtimeGenerationRef.current !== generation) {
                return
              }
              interviewVoiceLoopRef.current = false
              setInterviewVoiceLoop(false)
              setIsInterviewListening(false)
              setIsLampMicLive(false)
              interviewSpeakingRef.current = false
              setIsInterviewSpeaking(false)
              setIsInterviewThinking(false)
            },
          },
        })

        if (
          lampGenieRealtimeGenerationRef.current !== generation ||
          !showCardInterviewRef.current
        ) {
          session.disconnect()
          return
        }
        lampGenieRealtimeRef.current = session
      } catch (caughtError) {
        if (lampGenieRealtimeGenerationRef.current !== generation) {
          return
        }
        interviewVoiceLoopRef.current = false
        setInterviewVoiceLoop(false)
        setIsInterviewThinking(false)
        const friendly = getFriendlyErrorMessage(
          caughtError,
          'Unable to start Genie voice. You can still type your reply.',
        )
        setInterviewNotice(friendly)
      }
    })()
  }

  const turnOffLampGenieMic = () => {
    disconnectLampGenieRealtime()
    setInterviewNotice('Mic off. Your answers are saved in the form below.')
  }

  const openCardInterview = (mode: InterviewMode = 'quick') => {
    if (isRecipientView) {
      return
    }
    if (mode === 'chat' && showCardInterviewRef.current && interviewVoiceLoopRef.current) {
      turnOffLampGenieMic()
      return
    }
    setStartingInterviewMode(mode)
    showActionFeedback(mode === 'chat' ? 'Starting Lamp Genie…' : 'Opening Ask Genie…', 2000)
    window.setTimeout(() => setStartingInterviewMode(null), 1600)
    setShowAccountPage(false)
    setAdminView(null)
    showCardInterviewRef.current = true
    setShowCardInterview(true)
    setInterviewMode(mode)
    setInterviewDraft('')
    interviewBaseDraftRef.current = ''
    interviewLatestDraftRef.current = ''
    setInterviewComplete(false)
    stopGenieSpeech()
    setPendingHearGenieText(null)
    window.speechSynthesis?.getVoices()
    window.setTimeout(() => {
      document.querySelector('.card-interview-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)

    if (mode === 'chat') {
      // Path 1: OpenAI Realtime WebRTC — one mic Allow for the whole session.
      startLampGenieRealtimeSession()
      return
    }

    askGenieLogSessionIdRef.current = ''
    askGenieLogTurnsRef.current = []
    setInterviewMessages([{ role: 'assistant', content: greetingForInterviewMode(mode) }])
    logAskGenieTurns([{ role: 'system', text: 'ask_genie_session_start' }], false, 'quick')
    logAskGenieTurns([{ role: 'assistant', text: greetingForInterviewMode(mode) }], false, 'quick')

    if (!interviewMicSupported) {
      interviewVoiceLoopRef.current = false
      setInterviewVoiceLoop(false)
      setIsInterviewSpeaking(false)
      setInterviewNotice('Voice isn’t available in this browser — type your reply instead.')
      return
    }

    // Unlock audio in THIS tap — before awaiting mic — so Genie can speak after a slow Allow.
    void unlockGenieSpeechAudio()
    void acquireScreenStayAwake()

    setInterviewNotice(
      microphoneAccessKnown === 'granted' || interviewMicStreamIsLive()
        ? 'Genie is getting ready…'
        : 'Allow the microphone so Genie can hear you…',
    )
    void (async () => {
      const useStreamMic = preferStreamInterviewListen()
      const micAccess = await ensureMicrophoneAccess({
        holdStream: useStreamMic,
      })
      if (!showCardInterviewRef.current) {
        return
      }

      if (micAccess === 'denied') {
        interviewVoiceLoopRef.current = false
        setInterviewVoiceLoop(false)
        setIsInterviewSpeaking(false)
        setIsInterviewListening(false)
        setPendingHearGenieText(null)
        setInterviewNotice(
          'Microphone permission is needed to talk to Genie. You can still type your reply.',
        )
        return
      }

      interviewVoiceLoopRef.current = false
      setInterviewVoiceLoop(false)
      setIsInterviewSpeaking(false)
      setInterviewNotice('')
      startInterviewListening()
    })()
  }

  const resetCardInterview = () => {
    if (interviewMode === 'chat') {
      startLampGenieRealtimeSession()
      return
    }
    stopInterviewListening()
    stopGenieSpeech()
    setPendingHearGenieText(null)
    setInterviewMessages([{ role: 'assistant', content: greetingForInterviewMode(interviewMode) }])
    setInterviewDraft('')
    interviewBaseDraftRef.current = ''
    interviewLatestDraftRef.current = ''
    setInterviewComplete(false)
    isInterviewingRef.current = false
    setIsInterviewing(false)
    if (!interviewMicSupported) {
      setIsInterviewSpeaking(false)
      setInterviewNotice('Voice isn’t available in this browser — type your reply instead.')
      return
    }

    setInterviewNotice(
      microphoneAccessKnown === 'granted' || interviewMicStreamIsLive()
        ? 'Genie is getting ready…'
        : 'Allow the microphone so Genie can hear you…',
    )
    void unlockGenieSpeechAudio()
    void acquireScreenStayAwake()
    void (async () => {
      const useStreamMic = preferStreamInterviewListen()
      const micAccess = await ensureMicrophoneAccess({
        holdStream: useStreamMic,
      })
      if (!showCardInterviewRef.current) {
        return
      }
      if (micAccess === 'denied') {
        interviewVoiceLoopRef.current = false
        setInterviewVoiceLoop(false)
        setIsInterviewSpeaking(false)
        setInterviewNotice(
          'Microphone permission is needed to talk to Genie. You can still type your reply.',
        )
        return
      }
      setIsInterviewSpeaking(false)
      setInterviewNotice('')
      startInterviewListening()
    })()
  }

  const closeCardInterview = () => {
    disconnectLampGenieRealtime()
    stopInterviewListening()
    stopGenieSpeech()
    releaseInterviewMicStream()
    interviewSpeakingRef.current = false
    setIsInterviewSpeaking(false)
    interviewVoiceLoopRef.current = false
    setInterviewVoiceLoop(false)
    showCardInterviewRef.current = false
    setShowCardInterview(false)
    setPendingHearGenieText(null)
    setInterviewNotice('')
    clearInterviewSession()
  }

  const startNewCard = () => {
    if (
      card &&
      !isRecipientView &&
      !hasSentCurrentCard &&
      !hasPrintedCurrentCard &&
      !window.confirm('Start over? This card hasn’t been sent or printed yet. Starting a new card clears it.')
    ) {
      return
    }
    resetToNewCard()
  }

  const resetToNewCard = () => {
    if (isRecipientView) {
      return
    }

    disconnectLampGenieRealtime()
    stopInterviewListening()
    stopGenieSpeech()
    interviewSpeakingRef.current = false
    setIsInterviewSpeaking(false)
    interviewVoiceLoopRef.current = false
    setInterviewVoiceLoop(false)
    showCardInterviewRef.current = false
    setShowCardInterview(false)
    setInterviewMessages([{ role: 'assistant', content: interviewQuickGreeting }])
    setInterviewDraft('')
    interviewBaseDraftRef.current = ''
    interviewLatestDraftRef.current = ''
    setInterviewComplete(false)
    setInterviewNotice('')
    isInterviewingRef.current = false
    setIsInterviewing(false)
    setInterviewMode('quick')

    resetCardAndForm()

    window.setTimeout(() => {
      document.querySelector('.form-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  // Clears the card and form only; leaves the Genie chat and mic alone so the lamp can start one right after.
  const resetCardAndForm = () => {
    setDetails(initialDetails)
    setSelectedRecipientId('')
    autoFilledRecipientRef.current = null
    recipientApplyTokenRef.current += 1
    setReferencePhotos([])
    setReferencePhotoNotice('')
    setError('')
    setHighlightInvalidFields(false)
    setShowAccountPage(false)
    setAdminView(null)

    setCard(null)
    setSharedCard(null)
    setCardGreeting(null)
    signatureEditedByShopperRef.current = false
    setCardSignature(null)
    setDetailsOpen(false)
    setStep('envelope')
    setHasViewedFront(false)
    setHasViewedInside(false)
    setIsGenerating(false)
    setShowCompletionNote(false)
    setImageRefinement('')
    setCoverRefinementMode('revise')
    setCopyRefinement('')
    setIsRefiningImage(false)
    setIsRefiningCopy(false)
    setRefinementNotice('')
    setShowEditor(false)
    setEditorHasChanges(false)
    setHasAcceptedRevision(false)
    setShowPolishDialog(false)
    setDeliveryNotice('')
    setLastSentNotice('')
    setDeliveryLogs([])
    setHasSentCurrentCard(false)
    setHasPrintedCurrentCard(false)
    setSendAuthOpen(false)
    setShowMoreSendOptions(false)
    setShowAnotherSend(false)
    pendingSendAfterAuthRef.current = false
    setDeliveryMethod('email')
    setDeliveryDestinations([''])
    setShowSenderCopyField(false)
    setSenderCopyEmail('')
    setSendTiming('now')
    setSmsConsentConfirmed(false)
    setPrintOrderStep('closed')
    setPrintShipTo(emptyMailingAddress())
    setPrintMailFrom({ ...defaultPrintMailFrom })
    setPrintShopperEmail('')
    setAdminPrintFiles(null)
    clearStoredGenerationJob()
    draftCardRestoreAttemptedRef.current = true
    clearCheckoutResume()

    try {
      window.localStorage.removeItem(formDraftStorageKey)
    } catch {
      // Ignore storage failures.
    }
    clearInterviewSession()
  }

  const clearCreateCardInputs = startNewCard

  const startFreshLampGenie = () => {
    if (isRecipientView) {
      return
    }
    if (showCardInterviewRef.current && interviewVoiceLoopRef.current) {
      turnOffLampGenieMic()
      return
    }
    if (
      card &&
      !hasSentCurrentCard &&
      !hasPrintedCurrentCard &&
      !window.confirm('Start over? This card hasn’t been sent or printed yet. Starting a new card clears it.')
    ) {
      return
    }
    resetCardAndForm()
    openCardInterview('chat')
  }

  const sendCardInterview = async () => {
    if (isInterviewingRef.current || interviewSpeakingRef.current) {
      return
    }
    clearInterviewAutoSend()
    isInterviewingRef.current = true

    // Chrome stream path: pause chunking on the same MediaStream (never restart the mic).
    // Safari SpeechRecognition still pauses to flush final words.
    const useStreamMic = preferStreamInterviewListen() && interviewVoiceLoopRef.current
    if (useStreamMic) {
      pauseInterviewStreamListening()
      interviewListenDesiredRef.current = true
      interviewStreamDesiredRef.current = true
      await new Promise((resolve) => {
        window.setTimeout(resolve, 280)
      })
    } else if (preferContinuousInterviewListen() && interviewVoiceLoopRef.current) {
      interviewListenDesiredRef.current = true
      interviewMicIgnoreUntilRef.current = Number.POSITIVE_INFINITY
      setIsInterviewListening(false)
      await new Promise((resolve) => {
        window.setTimeout(resolve, 320)
      })
    } else if (isInterviewListening || interviewRecognitionRef.current) {
      await pauseInterviewListeningForFinalWords()
    } else {
      stopInterviewListening()
    }

    // Re-read after mic pause so final/interim speech words are included.
    const message = (
      interviewBaseDraftRef.current ||
      interviewLatestDraftRef.current ||
      interviewDraft
    ).trim()
    if (!message) {
      isInterviewingRef.current = false
      interviewMicIgnoreUntilRef.current = Date.now()
      if (interviewVoiceLoopRef.current) {
        setInterviewNotice('Listening… just pause when you’re finished.')
        ensureInterviewListening({ announce: false })
      } else {
        setInterviewNotice('Say or type a bit about the card first, then tap I’m done.')
        ensureInterviewListening({ announce: false })
      }
      return
    }

    const nextMessages: InterviewMessage[] = [...interviewMessages, { role: 'user', content: message }]
    setInterviewMessages(nextMessages)
    setInterviewDraft('')
    interviewBaseDraftRef.current = ''
    interviewLatestDraftRef.current = ''
    setInterviewComplete(false)
    setInterviewNotice('Genie is working on that…')
    isInterviewingRef.current = true
    setIsInterviewing(true)
    logAskGenieTurns([{ role: 'user', text: message }])

    try {
      const userTurns = nextMessages.filter((entry) => entry.role === 'user').length
      const response = await fetch(apiUrl('/api/card-interview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages,
          mode: interviewMode,
          shopperFirstName: accountFirstName || undefined,
          // Quick mode finishes after one follow-up; chat mode can ask more.
          forceReady: interviewMode === 'chat' ? userTurns >= 5 : userTurns >= 2,
        }),
      })
      const data = await getApiJson(response, 'Unable to continue that conversation.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to continue that conversation.')
      }

      const details =
        data.details && typeof data.details === 'object'
          ? (data.details as Partial<CardDetails>)
          : null
      const isReady = data.status === 'ready'

      const assistantMessage =
        typeof data.assistantMessage === 'string' && data.assistantMessage.trim()
          ? data.assistantMessage.trim()
          : isReady
            ? 'I filled in the form below. Tweak anything you want, then create your card.'
            : 'Tell me a bit more so I can fill in the form.'
      setInterviewMessages((current) => [...current, { role: 'assistant', content: assistantMessage }])
      logAskGenieTurns(
        [
          { role: 'assistant', text: assistantMessage },
          ...(isReady ? [{ role: 'system', text: 'ask_genie_complete' }] : []),
        ],
        Boolean(isReady),
      )

      if (details) {
        applyInterviewDetails(details)
      }

      if (interviewVoiceLoopRef.current && interviewMicSupported) {
        isInterviewingRef.current = false
        setIsInterviewing(false)
        if (isReady && details) {
          setInterviewComplete(true)
          await runGenieVoiceTurn(assistantMessage, false)
          if (!showCardInterviewRef.current) {
            return
          }
          setInterviewNotice(LAMP_GENIE_COMPLETE_LINE)
          window.setTimeout(() => {
            document.querySelector('.form-panel .field-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }, 80)
        } else {
          setInterviewComplete(false)
          await runGenieVoiceTurn(assistantMessage, true)
        }
      } else if (isReady && details) {
        setInterviewComplete(true)
        setInterviewNotice(LAMP_GENIE_COMPLETE_LINE)
        window.setTimeout(() => {
          document.querySelector('.form-panel .field-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 80)
      } else {
        setInterviewComplete(false)
        setInterviewNotice(
          interviewMode === 'chat'
            ? details
              ? 'I updated the form below — keep chatting, then tap I’m done when you’ve answered.'
              : 'Genie has a follow-up — answer it, then tap I’m done again.'
            : details
              ? 'I filled in what I know below — answer the follow-up, then tap I’m done again.'
              : 'Genie has a quick follow-up — answer it, then tap I’m done again.',
        )
        ensureInterviewListening({ announce: false })
      }
    } catch (caughtError) {
      setInterviewComplete(false)
      const friendly = getFriendlyErrorMessage(caughtError, 'Unable to continue that conversation.')
      const message =
        isLocalApiDev && /failed to fetch|load failed|networkerror|network request failed/i.test(
          caughtError instanceof Error ? caughtError.message : '',
        )
          ? 'Local Genie API is not running. Start it with npm run dev:server (port 8787), then try again.'
          : friendly
      setInterviewNotice(interviewVoiceLoopRef.current ? `${message} Listening again.` : message)
      logAskGenieTurns([{ role: 'system', text: `error: ${message}` }])
      interviewMicIgnoreUntilRef.current = Date.now()
      ensureInterviewListening({ announce: false })
    } finally {
      isInterviewingRef.current = false
      setIsInterviewing(false)
    }
  }

  sendCardInterviewRef.current = sendCardInterview

  useEffect(() => {
    return () => {
      disconnectLampGenieRealtime()
      stopInterviewListening()
      stopGenieSpeech()
      if (actionFeedbackClearRef.current !== null) {
        window.clearTimeout(actionFeedbackClearRef.current)
      }
    }
  }, [])

  useEffect(() => {
    // Browser back from Stripe often restores this page from bfcache with checkout still "busy".
    const resetCheckoutOpeningState = () => {
      setIsOpeningCheckout(false)
      if (actionFeedbackClearRef.current !== null) {
        window.clearTimeout(actionFeedbackClearRef.current)
        actionFeedbackClearRef.current = null
      }
      setActionFeedback((current) =>
        /^Opening secure checkout/i.test(current.trim()) ? '' : current,
      )
      setCreditNotice((notice) =>
        /^Opening secure checkout/i.test(String(notice).trim()) ? '' : notice,
      )
    }

    window.addEventListener('pageshow', resetCheckoutOpeningState)
    return () => window.removeEventListener('pageshow', resetCheckoutOpeningState)
  }, [])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      scrollInterviewThreadToBottom()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [
    interviewMessages,
    interviewDraft,
    interviewNotice,
    isInterviewing,
    isInterviewListening,
    isInterviewSpeaking,
  ])

  const referenceImagePayload = referencePhotos.map((photo) => photo.dataUrl)

  const addReferencePhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''

    if (files.length === 0) {
      return
    }

    const remainingSlots = maxReferencePhotos - referencePhotos.length

    if (remainingSlots <= 0) {
      setReferencePhotoNotice('You can add up to 3 photos.')
      return
    }

    const acceptedFiles = files.slice(0, remainingSlots)
    const limitNotice = files.length > remainingSlots ? 'You can add up to 3 photos.' : ''
    setReferencePhotoNotice(limitNotice)
    const startedAt = Date.now()
    setIsAddingPhotos(true)
    showActionFeedback(acceptedFiles.length > 1 ? 'Adding photos…' : 'Adding photo…')

    try {
      const preparedPhotos = await Promise.all(
        acceptedFiles.map(async (file) => {
          if (file.type && !file.type.startsWith('image/')) {
            throw new Error('Please choose a photo file, such as a JPG or PNG.')
          }

          const prepared = await resizeReferencePhoto(file)

          return {
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            name: file.name || 'Photo',
            dataUrl: prepared.dataUrl,
            isWide: prepared.width > prepared.height * 1.2,
          }
        }),
      )
      const nextPhotos = preparedPhotos.map(({ id, name, dataUrl }) => ({ id, name, dataUrl }))

      setReferencePhotos((current) => [...current, ...nextPhotos].slice(0, maxReferencePhotos))

      if (preparedPhotos.some((photo) => photo.isWide) && !limitNotice) {
        setReferencePhotoNotice(
          'Wide or group photos are harder to match. For a closer likeness, add a well-lit close-up of each person\'s face.',
        )
      }
    } catch (caughtError) {
      setReferencePhotoNotice(
        caughtError instanceof Error ? caughtError.message : 'Unable to add that photo.',
      )
    } finally {
      const remainingVisibleMs = 1200 - (Date.now() - startedAt)
      if (remainingVisibleMs > 0) {
        await sleep(remainingVisibleMs)
      }
      setIsAddingPhotos(false)
      clearActionFeedback()
    }
  }

  const recipientPhotosToSave = () =>
    saveRecipientPhotosOptIn && details.recipientName.trim() && referencePhotos.length
      ? referencePhotos.map((photo) => photo.dataUrl)
      : undefined

  const loadSavedRecipients = async (token = accountSession?.token) => {
    if (!token) {
      return
    }
    try {
      const response = await fetch(apiUrl('/api/account/recipients'), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load recipients.')
      if (response.ok && Array.isArray(data.recipients)) {
        setSavedRecipients(data.recipients)
      }
    } catch {
      // Autofill is optional; the form still works without saved recipients.
    }
  }

  useEffect(() => {
    if (accountSession?.token && !isRecipientView) {
      void loadSavedRecipients(accountSession.token)
    } else {
      setSavedRecipients([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountSession?.token, isRecipientView])

  useEffect(() => {
    if (!card) {
      return
    }
    const nameKey = details.recipientName.trim().toLowerCase()
    const nameMatches = nameKey
      ? savedRecipients.filter((entry) => entry.name.trim().toLowerCase() === nameKey)
      : []
    const recipient =
      savedRecipients.find((entry) => entry.id === selectedRecipientId) ||
      (nameMatches.length === 1 ? nameMatches[0] : undefined)
    if (!recipient) {
      return
    }
    const value =
      deliveryMethod === 'text'
        ? recipient.phoneE164
          ? formatPhoneNumberDisplay(recipient.phoneE164)
          : ''
        : recipient.email
    if (value) {
      setDeliveryDestinations((current) => (current.some((entry) => entry.trim()) ? current : [value]))
    }
  }, [card, deliveryMethod, selectedRecipientId, savedRecipients, details.recipientName])

  const fetchRecipientPhotoBlob = async (recipientId: string, index: number) => {
    if (!accountSession?.token) {
      return null
    }
    const response = await fetch(
      apiUrl(`/api/account/recipients/photo?id=${encodeURIComponent(recipientId)}&n=${index}`),
      { headers: { Authorization: `Bearer ${accountSession.token}` } },
    )
    return response.ok ? response.blob() : null
  }

  const blobToDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })

  useEffect(() => {
    if (isRecipientView) return
    let cancelled = false
    fetch(apiUrl('/api/occasions'))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.occasions)) setPopularOccasions(data.occasions)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isRecipientView])

  const occasionSuggestions = useMemo(
    () => buildOccasionSuggestions(details.occasion, popularOccasions),
    [details.occasion, popularOccasions],
  )

  useEffect(() => {
    setActiveOccasionIndex(-1)
  }, [details.occasion])

  const applyInvitationDefaults = (occasion: string) => {
    if (!invitationOccasionPattern.test(occasion)) return
    setDetails((current) =>
      current.keyDetails.trim() ? current : { ...current, keyDetails: invitationDetailsTemplate },
    )
  }

  const pickOccasion = (label: string) => {
    updateDetails('occasion', label)
    applyInvitationDefaults(label)
    setShowOccasionSuggestions(false)
  }

  useEffect(() => {
    if (isRecipientView) return
    const params = new URLSearchParams(window.location.search)
    const occasionParam = params.get('occasion')?.trim().slice(0, 60)
    const toParam = params.get('to')?.trim().slice(0, 80)
    const emailParam = params.get('email')?.trim().slice(0, 120)
    const phoneParam = params.get('phone')?.trim().slice(0, 30)
    if (!occasionParam && !toParam && !emailParam && !phoneParam) return
    if (occasionParam) params.delete('occasion')
    if (toParam) params.delete('to')
    if (emailParam) params.delete('email')
    if (phoneParam) params.delete('phone')
    const nextQuery = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    setDetails((current) => ({
      ...current,
      ...(toParam ? { recipientName: toParam } : {}),
      ...(occasionParam ? { occasion: occasionParam } : {}),
    }))
    if (occasionParam) applyInvitationDefaults(occasionParam)
    if (emailParam) {
      setDeliveryMethod('email')
      setDeliveryDestinations((current) => (current.some((entry) => entry.trim()) ? current : [emailParam]))
    } else if (phoneParam) {
      setDeliveryMethod('text')
      setDeliveryDestinations((current) => (current.some((entry) => entry.trim()) ? current : [phoneParam]))
    }
  }, [])

  // Welcome page C collects From / To / Occasion; it hands them over in storage, not the URL.
  useEffect(() => {
    if (isRecipientView) return
    let handoff: { senderName?: string; recipientName?: string; occasion?: string; replace?: boolean; at?: number } | null = null
    try {
      handoff = JSON.parse(window.localStorage.getItem(welcomeHandoffStorageKey) || 'null')
      window.localStorage.removeItem(welcomeHandoffStorageKey)
    } catch {
      handoff = null
    }
    if (!handoff || !handoff.at || Date.now() - handoff.at > 2 * 60 * 60 * 1000) return
    const senderName = String(handoff.senderName || '').trim().slice(0, 60)
    const recipientName = String(handoff.recipientName || '').trim().slice(0, 60)
    const occasion = String(handoff.occasion || '').trim().slice(0, 60)
    setDetails((current) => ({
      ...current,
      senderName: current.senderName.trim() ? current.senderName : senderName,
      recipientName: handoff.replace ? (recipientName || current.recipientName) : (current.recipientName.trim() ? current.recipientName : recipientName),
      occasion: handoff.replace ? (occasion || current.occasion) : (current.occasion.trim() ? current.occasion : occasion),
    }))
    if (occasion) applyInvitationDefaults(occasion)
    focusFieldAfterRender('input[placeholder="Example: my daughter, my best friend"]')
  }, [])

  useEffect(() => {
    if (isRecipientView || !accountSession?.token) return
    const params = new URLSearchParams(window.location.search)
    const reminderId = params.get('r')
    if (!reminderId) return
    params.delete('r')
    const nextQuery = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    void fetch(apiUrl(`/api/reminders/open?id=${encodeURIComponent(reminderId)}`), {
      headers: { Authorization: `Bearer ${accountSession.token}` },
    })
      .then((response) => response.ok ? response.json() : null)
      .then((reminder) => {
        if (!reminder?.name) return
        setDetails((current) => ({
          ...current,
          recipientName: cardFirstName(reminder.name) || current.recipientName,
          occasion: reminder.occasion || current.occasion,
        }))
        const reminderEmail = String(reminder.email || '').trim()
        const reminderPhone = String(reminder.phone || '').trim()
        if (reminderEmail) {
          setDeliveryMethod('email')
          setDeliveryDestinations((current) => (current.some((entry) => entry.trim()) ? current : [reminderEmail]))
        } else if (reminderPhone) {
          setDeliveryMethod('text')
          setDeliveryDestinations((current) => (current.some((entry) => entry.trim()) ? current : [reminderPhone]))
        }
      })
      .catch(() => {})
  }, [accountSession?.token, isRecipientView])

  useEffect(() => {
    if (isRecipientView) return
    const params = new URLSearchParams(window.location.search)
    const styleParam = params.get('style')?.trim().toLowerCase()
    if (!styleParam) return
    params.delete('style')
    const nextQuery = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`)
    const match = styleOptions.find((style) => style.toLowerCase() === styleParam)
    if (match) {
      updateDetails('imageStyle', match)
    }
  }, [])

  const [showStylePicker, setShowStylePicker] = useState(false)
  const [styleNotice, setStyleNotice] = useState('')
  const styleNoticeTimerRef = useRef<number | null>(null)

  const openStylePicker = () => {
    setShowStylePicker(true)
    window.history.pushState({ ...(window.history.state || {}), cardGenieStylePicker: true }, '')
  }

  // Closing goes through history so the phone's back gesture and the × button behave the same.
  const closeStylePicker = () => {
    if (window.history.state?.cardGenieStylePicker) {
      window.history.back()
    } else {
      setShowStylePicker(false)
    }
  }

  const pickImageStyle = (style: string) => {
    updateDetails('imageStyle', style)
    setStyleNotice(
      style === styleOptions[0] ? 'Genie will choose the best style for this card.' : `Image style set to ${style}.`,
    )
    if (styleNoticeTimerRef.current) {
      window.clearTimeout(styleNoticeTimerRef.current)
    }
    styleNoticeTimerRef.current = window.setTimeout(() => setStyleNotice(''), 4000)
    window.setTimeout(closeStylePicker, 250)
  }

  useEffect(() => {
    if (!showStylePicker) return
    const handlePop = () => setShowStylePicker(false)
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeStylePicker()
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('popstate', handlePop)
    window.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('popstate', handlePop)
      window.removeEventListener('keydown', handleKey)
    }
  }, [showStylePicker])

  const recipientSuggestions = useMemo(() => {
    const query = details.recipientName.trim().toLowerCase()
    return savedRecipients
      .filter((recipient) => !query || recipient.name.toLowerCase().includes(query))
      .filter((recipient) => recipient.name.toLowerCase() !== query || recipient.id !== selectedRecipientId)
  }, [savedRecipients, details.recipientName, selectedRecipientId])

  useEffect(() => {
    setActiveSuggestionIndex(-1)
  }, [recipientSuggestions])

  const destinationKey = (value: string) =>
    deliveryMethod === 'email' ? value.trim().toLowerCase() : value.replace(/\D/g, '').slice(-10)

  const hasSavedDestinations = savedRecipients.some((recipient) =>
    deliveryMethod === 'email' ? recipient.email.trim() : recipient.phoneE164,
  )

  const getDestinationSuggestions = (index: number) => {
    const current = deliveryDestinations[index] || ''
    const query = current.trim().toLowerCase()
    const queryDigits = query.replace(/\D/g, '')
    const currentKey = destinationKey(current)
    const taken = new Set(
      deliveryDestinations.filter((entry, entryIndex) => entryIndex !== index && entry.trim()).map(destinationKey),
    )
    const nameKey = details.recipientName.trim().toLowerCase()
    const seen = new Set<string>()
    const suggestions: { id: string; name: string; relation: string; value: string }[] = []
    for (const recipient of savedRecipients) {
      const raw = deliveryMethod === 'email' ? recipient.email.trim() : recipient.phoneE164
      if (!raw) continue
      const key = destinationKey(raw)
      if (!key || seen.has(key) || taken.has(key) || key === currentKey) continue
      const value = deliveryMethod === 'email' ? raw : formatPhoneNumberDisplay(raw)
      const matches =
        !query ||
        recipient.name.toLowerCase().includes(query) ||
        (deliveryMethod === 'email'
          ? raw.toLowerCase().includes(query)
          : Boolean(queryDigits) && key.includes(queryDigits.replace(/^1(?=\d{10}$)/, '')))
      if (!matches) continue
      seen.add(key)
      suggestions.push({ id: recipient.id, name: recipient.name, relation: recipient.relation, value })
    }
    return nameKey
      ? [
          ...suggestions.filter((entry) => entry.name.trim().toLowerCase() === nameKey),
          ...suggestions.filter((entry) => entry.name.trim().toLowerCase() !== nameKey),
        ]
      : suggestions
  }

  useEffect(() => {
    setActiveDestinationSuggestion(-1)
  }, [destinationSuggestField, deliveryDestinations, deliveryMethod])

  useEffect(() => {
    if (destinationSuggestField < 0) {
      return
    }
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('.delivery-recipient-field')) {
        setDestinationSuggestField(-1)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [destinationSuggestField])

  useEffect(() => {
    if (!showRecipientSuggestions) {
      return
    }
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!recipientFieldRef.current?.contains(event.target as Node)) {
        setShowRecipientSuggestions(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [showRecipientSuggestions])

  const applySavedRecipient = async (recipient: SavedRecipient, { fresh = false } = {}) => {
    const token = recipientApplyTokenRef.current + 1
    recipientApplyTokenRef.current = token
    const previous = autoFilledRecipientRef.current
    const replace = fresh || Boolean(previous && previous.id !== recipient.id)
    const base = fresh ? initialDetails : details
    setShowRecipientSuggestions(false)
    setActiveSuggestionIndex(-1)
    setSelectedRecipientId(recipient.id)
    setError('')

    const nextDetails: Partial<CardDetails> = replace
      ? {
          recipientName: recipient.name,
          recipientType: recipient.relation || '',
          keyDetails: recipient.keyDetails || '',
          tone: recipient.tone || initialDetails.tone,
          imageStyle: recipient.imageStyle || initialDetails.imageStyle,
        }
      : {
          recipientName: recipient.name,
          recipientType: recipient.relation || base.recipientType,
          keyDetails: base.keyDetails.trim() ? base.keyDetails : recipient.keyDetails || base.keyDetails,
          tone: recipient.tone && base.tone === initialDetails.tone ? recipient.tone : base.tone,
          imageStyle:
            recipient.imageStyle && base.imageStyle === initialDetails.imageStyle ? recipient.imageStyle : base.imageStyle,
        }
    setDetails((current) => ({ ...current, ...nextDetails }))
    const recipientValues: Partial<CardDetails> = {
      recipientType: recipient.relation,
      keyDetails: recipient.keyDetails,
      tone: recipient.tone,
      imageStyle: recipient.imageStyle,
    }
    const filledDetails = Object.fromEntries(
      (Object.entries(recipientValues) as Array<[keyof CardDetails, string]>).filter(
        ([field, value]) => value && nextDetails[field] === value,
      ),
    ) as Partial<CardDetails>

    const deliveryValue =
      deliveryMethod === 'text'
        ? recipient.phoneE164
          ? formatPhoneNumberDisplay(recipient.phoneE164)
          : ''
        : recipient.email
    const fillDelivery = replace || !deliveryDestinations.some((entry) => entry.trim())
    if (replace) {
      setDeliveryDestinations(deliveryValue ? [deliveryValue] : [''])
    } else if (fillDelivery && deliveryValue) {
      setDeliveryDestinations([deliveryValue])
    }

    const recipientShipTo = recipient.mailingAddress?.line1
      ? { ...emptyMailingAddress(), ...recipient.mailingAddress, name: recipient.mailingAddress?.name || recipient.name }
      : null
    const fillShipTo = replace || !printShipTo.line1.trim()
    if (replace) {
      setPrintShipTo(recipientShipTo || emptyMailingAddress())
    } else if (fillShipTo && recipientShipTo) {
      setPrintShipTo(recipientShipTo)
    }

    autoFilledRecipientRef.current = {
      id: recipient.id,
      name: recipient.name,
      details: filledDetails,
      delivery: fillDelivery ? deliveryValue : '',
      shipLine1: fillShipTo && recipientShipTo ? recipientShipTo.line1 : '',
    }

    if (replace) {
      setReferencePhotos([])
      setReferencePhotoNotice('')
    }
    if (recipient.photoCount > 0 && (replace || referencePhotos.length === 0)) {
      try {
        const photos: ReferencePhoto[] = []
        for (let index = 0; index < Math.min(recipient.photoCount, maxReferencePhotos); index += 1) {
          const blob = await fetchRecipientPhotoBlob(recipient.id, index)
          if (recipientApplyTokenRef.current !== token) {
            return
          }
          if (blob) {
            photos.push({
              id: `saved-${recipient.id}-${index}`,
              name: `${recipient.name} photo ${index + 1}`,
              dataUrl: await blobToDataUrl(blob),
            })
          }
        }
        if (recipientApplyTokenRef.current !== token) {
          return
        }
        if (photos.length) {
          setReferencePhotos((current) =>
            replace ? [...photos, ...current].slice(0, maxReferencePhotos) : current.length ? current : photos,
          )
        }
      } catch {
        if (recipientApplyTokenRef.current === token) {
          setReferencePhotoNotice('We couldn’t load the saved photos. You can add them again.')
        }
      }
    }
  }

  const clearAutoFilledRecipient = () => {
    const previous = autoFilledRecipientRef.current
    if (!previous) {
      return
    }
    autoFilledRecipientRef.current = null
    recipientApplyTokenRef.current += 1
    setDetails((current) => {
      const next = { ...current }
      for (const [field, value] of Object.entries(previous.details) as Array<[keyof CardDetails, string]>) {
        if (current[field] === value) {
          next[field] = initialDetails[field]
        }
      }
      return next
    })
    if (previous.delivery) {
      setDeliveryDestinations((current) => {
        const remaining = current.filter((entry) => entry.trim() !== previous.delivery)
        return remaining.length ? remaining : ['']
      })
    }
    if (previous.shipLine1) {
      setPrintShipTo((current) => (current.line1 === previous.shipLine1 ? emptyMailingAddress() : current))
    }
    setReferencePhotos((current) => current.filter((photo) => !photo.id.startsWith(`saved-${previous.id}-`)))
  }

  const handleRecipientNameBlur = (typedName: string) => {
    const typed = typedName.trim().toLowerCase()
    const matches = typed ? savedRecipients.filter((recipient) => recipient.name.trim().toLowerCase() === typed) : []
    if (matches.length === 1) {
      if (matches[0].id !== selectedRecipientId) {
        void applySavedRecipient(matches[0])
      }
      return
    }
    const previous = autoFilledRecipientRef.current
    const previousFirstName = previous?.name.trim().toLowerCase().split(/\s+/)[0] || ''
    if (previous && (!typed || !typed.includes(previousFirstName))) {
      clearAutoFilledRecipient()
    }
  }

  const makeCardForRecipient = (recipient: SavedRecipient) => {
    const hasCurrentWork =
      Boolean(card) ||
      referencePhotos.length > 0 ||
      (Object.keys(initialDetails) as Array<keyof CardDetails>).some(
        (field) => details[field].trim() !== initialDetails[field].trim(),
      )
    if (
      hasCurrentWork &&
      !window.confirm(`Start a new card for ${recipient.name}? The information currently in your card fields will be replaced.`)
    ) {
      return
    }
    resetToNewCard()
    void applySavedRecipient(recipient, { fresh: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const startEditingRecipient = async (recipient: SavedRecipient, refreshPhotos = false) => {
    setEditingRecipientId(recipient.id)
    setRecipientNotice('')
    const draft: RecipientDraft = {
      name: recipient.name,
      relation: recipient.relation,
      email: recipient.email,
      phone: recipient.phoneE164 ? formatPhoneNumberDisplay(recipient.phoneE164) : '',
      mailing: { ...emptyMailingAddress(), ...(recipient.mailingAddress || {}) },
      keyDetails: recipient.keyDetails,
      birthday: recipient.birthday,
      anniversary: recipient.anniversary,
      notes: recipient.notes,
    }
    setRecipientDraft(draft)
    setRecipientDraftOriginal(JSON.stringify(draft))
    for (let index = 0; index < recipient.photoCount; index += 1) {
      const key = `${recipient.id}:${index}`
      if (!refreshPhotos && recipientPhotoUrls[key]) {
        continue
      }
      try {
        const blob = await fetchRecipientPhotoBlob(recipient.id, index)
        if (blob) {
          const url = URL.createObjectURL(blob)
          setRecipientPhotoUrls((current) => ({ ...current, [key]: url }))
        }
      } catch {
        // The edit form still works without the preview.
      }
    }
  }

  const saveRecipientDraft = async () => {
    if (!accountSession?.token || !editingRecipientId || !recipientDraft) {
      return
    }
    const mailing = recipientDraft.mailing
    const hasMailing = [mailing.line1, mailing.city, mailing.state, mailing.zip].some((value) => value.trim())
    if (hasMailing && ![mailing.line1, mailing.city, mailing.state, mailing.zip].every((value) => value.trim())) {
      setRecipientNotice('Fill in the street, city, state, and ZIP, or clear the address.')
      return
    }
    setIsSavingRecipient(true)
    setRecipientNotice('')
    try {
      const response = await fetch(apiUrl('/api/account/recipients/update'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingRecipientId,
          name: recipientDraft.name,
          relation: recipientDraft.relation,
          email: recipientDraft.email,
          phone: recipientDraft.phone,
          mailingAddress: hasMailing ? { ...mailing, name: mailing.name.trim() || recipientDraft.name } : null,
          keyDetails: recipientDraft.keyDetails,
          birthday: recipientDraft.birthday,
          anniversary: recipientDraft.anniversary,
          notes: recipientDraft.notes,
        }),
      })
      const data = await getApiJson(response, 'Unable to save this recipient.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to save this recipient.')
      }
      setSavedRecipients((current) => current.map((entry) => (entry.id === editingRecipientId ? data.recipient : entry)))
      setEditingRecipientId('')
      setRecipientDraft(null)
    } catch (caughtError) {
      setRecipientNotice(caughtError instanceof Error ? caughtError.message : 'Unable to save this recipient.')
    } finally {
      setIsSavingRecipient(false)
    }
  }

  const deleteSavedRecipient = async (recipient: SavedRecipient) => {
    if (
      !accountSession?.token ||
      !window.confirm(`Remove ${recipient.name} from your recipients? Their saved details and photos will be deleted.`)
    ) {
      return
    }
    try {
      const response = await fetch(apiUrl('/api/account/recipients/delete'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: recipient.id }),
      })
      if (!response.ok) {
        const data = await getApiJson(response, 'Unable to remove this recipient.')
        throw new Error(data.error || 'Unable to remove this recipient.')
      }
      setSavedRecipients((current) => current.filter((entry) => entry.id !== recipient.id))
      if (editingRecipientId === recipient.id) {
        setEditingRecipientId('')
        setRecipientDraft(null)
      }
    } catch (caughtError) {
      setRecipientNotice(caughtError instanceof Error ? caughtError.message : 'Unable to remove this recipient.')
    }
  }

  const deleteSavedRecipientPhoto = async (recipient: SavedRecipient, index: number) => {
    if (!accountSession?.token) {
      return
    }
    try {
      const response = await fetch(apiUrl('/api/account/recipients/photo-delete'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: recipient.id, index }),
      })
      const data = await getApiJson(response, 'Unable to remove the photo.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to remove the photo.')
      }
      setRecipientPhotoUrls((current) => {
        const next = { ...current }
        for (let photoIndex = 0; photoIndex < 3; photoIndex += 1) {
          delete next[`${recipient.id}:${photoIndex}`]
        }
        return next
      })
      setSavedRecipients((current) => current.map((entry) => (entry.id === recipient.id ? data.recipient : entry)))
      void startEditingRecipient(data.recipient, true)
    } catch (caughtError) {
      setRecipientNotice(caughtError instanceof Error ? caughtError.message : 'Unable to remove the photo.')
    }
  }

  const removeReferencePhoto = (photoId: string) => {
    setReferencePhotos((current) => current.filter((photo) => photo.id !== photoId))
    setReferencePhotoNotice('')
  }

  const rememberCredits = (nextCredits: number) => {
    const balance = Math.max(0, nextCredits)
    creditsRef.current = balance
    setCredits(balance)
    window.localStorage.setItem(creditStorageKey, String(balance))
    return balance
  }

  const rememberChargedCredits = (serverBalance: unknown, localCharge: number) => {
    const balance = parseCreditBalance(serverBalance)
    return balance !== null ? rememberCredits(balance) : rememberCredits(credits - localCharge)
  }

  const syncAccountCredits = async (payload: { balance?: number; add?: number; reason: string }) => {
    if (!accountSession?.token) {
      return
    }

    try {
      const response = await fetch(apiUrl('/api/account/credits'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountSession.token}`,
        },
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        return
      }
      const data = await getApiJson(response, 'Unable to update credits.')
      const nextBalance = parseCreditBalance(data.creditBalance)
      if (nextBalance !== null) {
        rememberCredits(nextBalance)
      }
    } catch {
      // Keep the local balance if the account update cannot be reached.
    }
  }

  const formatAccountDate = (value?: string) => {
    if (!value) {
      return ''
    }
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) {
      return value
    }
    return date.toLocaleString([], {
      month: 'numeric',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  }

  const formatOpenedAt = (value: string) => {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) {
      return value
    }
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${date.toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    })}`
  }

  const formatAccountDay = (value?: string) => {
    if (!value) {
      return ''
    }
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
  }

  const creditEventDetail = (event: {
    note?: string
    label?: string
    creditsDelta?: number
    balanceAfter?: number
  }) => {
    const note = event.note?.trim() || ''
    if (note) {
      // Soften older Stripe notes that stored raw session/price IDs.
      const stripeMatch = note.match(/^Stripe checkout\s+\S+(?:\s·\s*pack\s+(\d+))?/i)
      if (stripeMatch) {
        const packCredits = stripeMatch[1] || (event.creditsDelta && event.creditsDelta > 0 ? String(event.creditsDelta) : '')
        return packCredits ? `${packCredits} credit pack` : 'Credit pack purchase'
      }
      return note
    }
    if (typeof event.balanceAfter === 'number') {
      return `Balance ${event.balanceAfter}`
    }
    return 'Credit update'
  }

  const buildCardActivityItems = (history: AccountHistoryData | null) => {
    if (!history) {
      return []
    }

    const resolveThumbUrl = (cardId?: string, coverThumbUrl?: string) => {
      if (!coverThumbUrl) {
        return ''
      }
      if (cardId && apiBaseUrl) {
        const version = coverThumbUrl.match(/[?&]v=([^&]+)/)?.[1]
        return `${apiBaseUrl}/c/${encodeURIComponent(cardId)}/thumb${version ? `?v=${version}` : ''}`
      }
      return coverThumbUrl
    }

    const deliveries = (history.deliveries || []).filter((delivery) => !delivery.isSenderCopy)
    const printOrders = history.printOrders || []
    const cards = history.cards || []
    const cardById = new Map(cards.map((card) => [card.id, card]))
    const cardIds = new Set<string>([
      ...cards.map((card) => card.id),
      ...deliveries.map((delivery) => delivery.cardId || `delivery-${delivery.id}`),
      ...printOrders.map((order) => order.cardId).filter((cardId): cardId is string => Boolean(cardId)),
    ])

    const thankYous = history.thankYous || []
    const summaries = history.cardSummaries || {}
    const groupKeyFor = (cardId: string) => summaries[cardId]?.groupKey || cardId
    const groups = new Map<string, string[]>()
    for (const cardId of cardIds) {
      const key = groupKeyFor(cardId)
      groups.set(key, [...(groups.get(key) || []), cardId])
    }

    const cardRows = [...groups.entries()].map(([groupKey, groupCardIds]) => {
      const inGroup = new Set(groupCardIds)
      const groupCards = groupCardIds.map((cardId) => cardById.get(cardId)).filter((card) => Boolean(card))
      const cardDeliveries = deliveries.filter((delivery) => inGroup.has(delivery.cardId || `delivery-${delivery.id}`))
      const cardPrints = printOrders.filter((order) => order.cardId && inGroup.has(order.cardId))
      const cardThanks = thankYous.filter((thankYou) => inGroup.has(thankYou.cardId))
      const sentMethods = [...new Set(cardDeliveries.map((delivery) => (delivery.method === 'text' ? 'Text' : 'Email')))]
      const actions = [
        ...sentMethods.map((method) => {
          const recipientCount = new Set(
            cardDeliveries
              .filter((delivery) => (delivery.method === 'text' ? 'Text' : 'Email') === method)
              .map((delivery) => delivery.destination || delivery.id),
          ).size
          return `Sent ${method}${recipientCount > 1 ? 's' : ''}`
        }),
        ...(cardPrints.length ? ['Printed'] : []),
        ...(cardThanks.length ? ['Thank-you received'] : []),
      ]
      const createdAt = groupCards
        .map((card) => card?.createdAt)
        .filter((value): value is string => Boolean(value))
        .sort()[0]
      const timeline = [
        ...(createdAt ? [{ at: createdAt, label: 'Created' }] : []),
        ...cardDeliveries.map((delivery) => ({
          at: delivery.createdAt,
          label: `Sent ${delivery.method === 'text' ? 'Text' : 'Email'}${delivery.destination ? ` to ${delivery.destination}` : ''}`,
        })),
        ...cardPrints.map((order) => ({ at: order.createdAt, label: `Printed, order ${order.orderCode}` })),
        ...cardThanks.map((thankYou) => ({ at: thankYou.createdAt, label: `Thank-you received: “${thankYou.message}”` })),
      ].sort((left, right) => String(left.at).localeCompare(String(right.at)))
      const latest = timeline.map((entry) => entry.at).filter(Boolean).sort().pop()
      const latestDelivery = [...cardDeliveries].sort((left, right) =>
        String(right.createdAt).localeCompare(String(left.createdAt)),
      )[0]
      const destinations = [...new Set(cardDeliveries.map((delivery) => delivery.destination).filter(Boolean))]
      const trackedDeliveries = cardDeliveries.filter(
        (delivery) => delivery.status === 'sent' && (delivery.openTracked || delivery.firstOpenedAt),
      )
      const opens = trackedDeliveries
        .sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)))
        .map((delivery) => ({
          id: delivery.id,
          destination: trackedDeliveries.length > 1 ? delivery.destination : '',
          opened: Boolean(delivery.firstOpenedAt),
          label: delivery.firstOpenedAt ? `Opened ${formatOpenedAt(delivery.firstOpenedAt)}` : 'Not opened yet',
        }))
      const summaryCard = groupCards[0]
      const summarySource = groupCardIds.map((cardId) => summaries[cardId]).find(Boolean)
      const recipientName = summaryCard?.recipientName || summarySource?.recipientName || ''
      const occasion = summaryCard?.occasion || summarySource?.occasion || ''
      const summary = recipientName
        ? `${occasion ? `${occasion} card` : 'Card'} for ${recipientName}`
        : occasion
          ? `${occasion} card`
          : ''
      const thumbCardId = groupCardIds.find((cardId) => cardById.get(cardId)?.coverThumbUrl) || groupCardIds[0]
      const realCardIds = groupCardIds.filter((cardId) => !cardId.startsWith('delivery-'))
      const lastActivityFor = (cardId: string) =>
        [
          cardById.get(cardId)?.createdAt,
          ...cardDeliveries.filter((delivery) => delivery.cardId === cardId).map((delivery) => delivery.createdAt),
          ...cardPrints.filter((order) => order.cardId === cardId).map((order) => order.createdAt),
        ]
          .filter((value): value is string => Boolean(value))
          .sort()
          .pop() || ''
      const openCardId = [...realCardIds].sort((left, right) => lastActivityFor(right).localeCompare(lastActivityFor(left)))[0]
      const canOpen =
        Boolean(openCardId) && Boolean(latest) && Date.now() - new Date(latest || '').getTime() <= 7 * 24 * 60 * 60 * 1000

      return {
        id: `card-${groupKey}`,
        createdAt: latest || '',
        title: actions.length ? actions.join(' / ') : 'Created',
        detail: [summary, destinations.join(', ')].filter(Boolean).join(' — ') || 'Card',
        summary: summary || 'Card',
        cardIds: realCardIds,
        openCardId: canOpen ? openCardId : '',
        timeline,
        opens,
        status:
          latestDelivery?.status ||
          (cardPrints.length
            ? cardPrints[0].status || 'submitted'
            : summaryCard?.status === 'created'
              ? ''
              : summaryCard?.status || ''),
        coverThumbUrl: resolveThumbUrl(
          thumbCardId,
          cardById.get(thumbCardId)?.coverThumbUrl || latestDelivery?.coverThumbUrl || cardPrints[0]?.coverThumbUrl,
        ),
      }
    })

    const groupedCardIds = new Set([...groups.values()].flat())
    const thanks = thankYous.filter((thankYou) => !groupedCardIds.has(thankYou.cardId)).map((thankYou) => ({
      id: `thanks-${thankYou.id}`,
      createdAt: thankYou.createdAt,
      title: 'Thank-you received',
      detail: thankYou.recipientName
        ? `${thankYou.recipientName}: “${thankYou.message}”`
        : `“${thankYou.message}”`,
      status: thankYou.status || 'Sent',
      summary: '',
      cardIds: thankYou.cardId ? [thankYou.cardId] : [],
      openCardId: '',
      timeline: [] as Array<{ at: string; label: string }>,
      opens: [] as Array<{ id: string; destination: string; opened: boolean; label: string }>,
      coverThumbUrl: '',
    }))

    return [...cardRows, ...thanks].sort((left, right) =>
      String(right.createdAt).localeCompare(String(left.createdAt)),
    )
  }

  const buildPrintOrderItems = (history: AccountHistoryData | null) => {
    if (!history?.printOrders?.length) {
      return []
    }

    const resolveThumbUrl = (cardId?: string, coverThumbUrl?: string) => {
      if (!coverThumbUrl) {
        return ''
      }
      if (cardId && apiBaseUrl) {
        const version = coverThumbUrl.match(/[?&]v=([^&]+)/)?.[1]
        return `${apiBaseUrl}/c/${encodeURIComponent(cardId)}/thumb${version ? `?v=${version}` : ''}`
      }
      return coverThumbUrl
    }

    return history.printOrders.map((order) => {
      const shipToLines =
        formatAccountMailingAddress(order.shipTo) || order.shipToName || 'Mailing address saved'
      const detailParts = [
        `Ship to:\n${shipToLines}`,
        order.shopperEmail ? `Confirmation: ${order.shopperEmail}` : null,
      ].filter(Boolean)

      return {
        id: `print-${order.orderCode}`,
        orderCode: order.orderCode,
        createdAt: order.createdAt,
        detail: detailParts.join('\n'),
        status: order.status || 'submitted',
        coverThumbUrl: resolveThumbUrl(order.cardId, order.coverThumbUrl),
        shipDate: order.shipDate || '',
        gcuOrderNumber: order.gcuOrderNumber || '',
        shipmentEmailSentAt: order.shipmentEmailSentAt || '',
        shipmentEmailScheduledFor: order.shipmentEmailScheduledFor || '',
        shopperEmail: order.shopperEmail || '',
      }
    })
  }

  const renderDeliveryOpens = (opens: Array<{ id: string; destination: string; opened: boolean; label: string }>) =>
    opens.length > 0 ? (
      <span className="account-row-opens">
        {opens.map((open) => (
          <span key={open.id} className={open.opened ? 'is-opened' : 'is-unopened'}>
            {open.destination ? `${open.destination}: ` : ''}
            {open.opened ? '✓ ' : ''}
            {open.label}
          </span>
        ))}
      </span>
    ) : null

  const cardActivityItems = useMemo(() => buildCardActivityItems(accountHistory), [accountHistory])
  const printOrderItems = useMemo(() => buildPrintOrderItems(accountHistory), [accountHistory])
  const shopperCardActivityItems = useMemo(() => buildCardActivityItems(shopperHistory), [shopperHistory])
  const shopperPrintOrderItems = useMemo(() => buildPrintOrderItems(shopperHistory), [shopperHistory])

  const clearStaleAccountSession = (phoneE164 = '') => {
    const phone =
      phoneE164 ||
      accountSession?.phoneE164 ||
      accountPhone ||
      ''
    window.localStorage.removeItem(accountSessionStorageKey)
    setAccountSession(null)
    setAccountHistory(null)
    if (phone) {
      setAccountPhone(formatPhoneNumberDisplay(phone))
    }
    setAccountCode('')
    setAccountCodeSentTo('')
  }

  const beginAccountReconfirm = (phoneE164 = '') => {
    clearStaleAccountSession(phoneE164)
    setShowAccountPage(true)
    setAdminView(null)
    setAccountHistoryError('Confirm your mobile number to see your account.')
    focusFieldAfterRender('.account-gate input[type="tel"]')
  }

  const loadAccountHistory = async (token: string) => {
    setIsLoadingAccountHistory(true)
    setAccountHistoryError('')
    try {
      const response = await fetch(apiUrl('/api/account/history'), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load your account.')
      if (!response.ok) {
        if (response.status === 401) {
          const phone = accountSession?.phoneE164 || accountPhone
          clearStaleAccountSession(phone)
          setAccountHistoryError('Confirm your mobile number to see your account.')
          focusFieldAfterRender('.account-gate input[type="tel"]')
          return
        }
        throw new Error(data.error || 'Unable to load your account.')
      }
      setAccountHistory(data)
      const serverBalance = parseCreditBalance(data.account?.creditBalance)
      if (serverBalance !== null) {
        rememberCredits(serverBalance)
      }
      const profileEmail = String(data.account?.email || '')
      const profilePreferredName = String(data.account?.preferredName || '').trim()
      const profileMailing = normalizeResumeMailingAddress(
        data.account?.mailingAddress,
        emptyMailingAddress(),
      )
      const hasMailing = !isMailingAddressBlank(profileMailing)
      setAccountProfileEmail(profileEmail)
      setAccountPreferredName(profilePreferredName)
      setAccountProfileMailing(hasMailing ? profileMailing : emptyMailingAddress())
      setAccountProfileNotice('')
      setAccountSession((current) => {
        if (!current || current.token !== token) {
          return current
        }
        const next = {
          ...current,
          phoneE164: String(data.phoneE164 || current.phoneE164),
          copyEmail: profileEmail || current.copyEmail || '',
          preferredName: profilePreferredName || current.preferredName || '',
          mailingAddress: hasMailing ? profileMailing : null,
        }
        window.localStorage.setItem(
          accountSessionStorageKey,
          JSON.stringify({
            token: next.token,
            phoneE164: next.phoneE164,
            copyEmail: next.copyEmail,
          }),
        )
        return next
      })
      if (profilePreferredName) {
        setShowPreferredNamePrompt(false)
      }
      if (profileEmail) {
        setSenderCopyEmail((current) => current || profileEmail)
        setPrintShopperEmail((current) => current || profileEmail)
      }
      if (isCompleteMailingAddress(profileMailing)) {
        setPrintMailFrom((current) =>
          isDefaultPrintMailFromAddress(current) || !isCompleteMailingAddress(current) ? profileMailing : current,
        )
      }
    } catch (caughtError) {
      setAccountHistoryError(caughtError instanceof Error ? caughtError.message : 'Unable to load your account.')
    } finally {
      setIsLoadingAccountHistory(false)
    }
  }

  const loadAdminMetrics = async (
    token: string,
    period: 'today' | '7d' | '30d' | 'ytd' = adminMetricsPeriod,
  ) => {
    setIsLoadingAdminMetrics(true)
    setAdminMetricsError('')
    try {
      const response = await fetch(apiUrl(`/api/admin/metrics?period=${encodeURIComponent(period)}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load site analytics.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load site analytics.')
      }
      setAdminMetrics(data)
    } catch (caughtError) {
      setAdminMetrics(null)
      setAdminMetricsError(caughtError instanceof Error ? caughtError.message : 'Unable to load site analytics.')
    } finally {
      setIsLoadingAdminMetrics(false)
    }
  }

  const loadAdminCosts = async (token: string) => {
    setIsLoadingAdminCosts(true)
    setAdminCostsError('')
    try {
      const response = await fetch(apiUrl('/api/admin/costs'), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load cost estimates.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load cost estimates.')
      }
      setAdminCosts(data)
    } catch (caughtError) {
      setAdminCosts(null)
      setAdminCostsError(caughtError instanceof Error ? caughtError.message : 'Unable to load cost estimates.')
    } finally {
      setIsLoadingAdminCosts(false)
    }
  }

  const selectAdminMetricsPeriod = async (period: 'today' | '7d' | '30d' | 'ytd') => {
    setAdminMetricsPeriod(period)
    if (!accountSession?.token) {
      return
    }
    await loadAdminMetrics(accountSession.token, period)
  }

  const loadAdminReviews = async (
    token: string,
    status: 'pending' | 'approved' | 'rejected' = adminReviewStatus,
  ) => {
    setIsLoadingPendingReviews(true)
    setPendingReviewNotice('')
    try {
      const response = await fetch(apiUrl(`/api/admin/testimonials?status=${encodeURIComponent(status)}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load reviews.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load reviews.')
      }
      setPendingReviews(Array.isArray(data.testimonials) ? data.testimonials : [])
    } catch (caughtError) {
      setPendingReviews([])
      setPendingReviewNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load reviews.')
    } finally {
      setIsLoadingPendingReviews(false)
    }
  }

  const openReviewThanks = (review: AdminReview) => {
    setReviewThanks({ review, ...reviewThanksDraft(review) })
    window.setTimeout(
      () => document.querySelector('.review-thanks-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      50,
    )
  }

  const sendReviewThanks = async () => {
    if (!accountSession?.token || !reviewThanks) return
    setIsSendingReviewThanks(true)
    setPendingReviewNotice('')
    try {
      const response = await fetch(apiUrl(`/api/admin/testimonials/${encodeURIComponent(reviewThanks.review.id)}/email`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: reviewThanks.subject, message: reviewThanks.message }),
      })
      const data = await getApiJson(response, 'Unable to send that email.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to send that email.')
      }
      const thankedAt = String(data.thankedAt || new Date().toISOString())
      setPendingReviews((current) =>
        current.map((review) => (review.id === reviewThanks.review.id ? { ...review, thankedAt } : review)),
      )
      setPendingReviewNotice(`Thank-you email sent to ${String(data.sentTo || reviewThanks.review.email || 'the reviewer')}.`)
      setReviewThanks(null)
    } catch (caughtError) {
      setPendingReviewNotice(caughtError instanceof Error ? caughtError.message : 'Unable to send that email.')
    } finally {
      setIsSendingReviewThanks(false)
    }
  }

  const selectAdminReviewStatus = async (status: 'pending' | 'approved' | 'rejected') => {
    setAdminReviewStatus(status)
    if (!accountSession?.token) {
      return
    }
    await loadAdminReviews(accountSession.token, status)
  }

  const updatePendingReview = async (id: string, status: 'pending' | 'approved' | 'rejected') => {
    if (!accountSession?.token) {
      return
    }
    setUpdatingReviewId(id)
    setPendingReviewNotice('')
    try {
      const response = await fetch(apiUrl(`/api/admin/testimonials/${encodeURIComponent(id)}`), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accountSession.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      })
      const data = await getApiJson(response, 'Unable to update that review.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to update that review.')
      }
      const changedReview = pendingReviews.find((review) => review.id === id)
      setPendingReviews((current) => current.filter((review) => review.id !== id))
      const notice =
        status === 'approved' ? 'Review approved.' : status === 'rejected' ? 'Review hidden.' : 'Review moved to pending.'
      setPendingReviewNotice(notice)
      if (status === 'approved' && changedReview?.email && !changedReview.thankedAt) {
        openReviewThanks(changedReview)
      }
      void loadAdminMetrics(accountSession.token)
    } catch (caughtError) {
      setPendingReviewNotice(caughtError instanceof Error ? caughtError.message : 'Unable to update that review.')
    } finally {
      setUpdatingReviewId('')
    }
  }

  const openAccountPage = async () => {
    const page = accountPageFromPath(window.location.pathname)
    if (page && page !== 'home') {
      window.location.assign('/account')
      return
    }
    setShowAccountPage(true)
    setAdminView(null)
    setShowCreditMenu(false)
    setAccountHistoryError('')
    setActiveCoverThumbId(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })

    if (!accountSession?.token) {
      setAccountHistory(null)
      showActionFeedback('Opening account…', 1200)
      return
    }

    showActionFeedback('Loading your account…')
    try {
      await loadAccountHistory(accountSession.token)
    } finally {
      clearActionFeedback()
    }
  }

  const openSignIn = () => {
    void openAccountPage()
    focusFieldAfterRender('.account-page .account-gate input')
  }

  const cancelScheduledCard = async (scheduled: { id: string; creditsCharged: number }) => {
    if (!accountSession?.token || scheduledActionId) {
      return
    }
    const credits = scheduled.creditsCharged
    if (
      !window.confirm(
        `Cancel this scheduled card? ${credits} credit${credits === 1 ? '' : 's'} will be returned to your account.`,
      )
    ) {
      return
    }
    setScheduledActionId(scheduled.id)
    setScheduledNotice('')
    try {
      const response = await fetch(apiUrl(`/api/scheduled-sends/${encodeURIComponent(scheduled.id)}/cancel`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}` },
      })
      const data = await getApiJson(response, 'Unable to cancel that card.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to cancel that card.')
      }
      const serverBalance = parseCreditBalance(data.creditBalance)
      if (serverBalance !== null) {
        rememberCredits(serverBalance)
      }
      await loadAccountHistory(accountSession.token)
      setScheduledNotice(data.message || 'Canceled. Your credits were returned.')
    } catch (caughtError) {
      setScheduledNotice(caughtError instanceof Error ? caughtError.message : 'Unable to cancel that card.')
    } finally {
      setScheduledActionId('')
    }
  }

  const startEditingScheduledTime = (scheduled: { id: string; sendAt: string }) => {
    const current = new Date(scheduled.sendAt)
    setEditingScheduledId(scheduled.id)
    setEditScheduleDate(toDateInputValue(current))
    setEditScheduleTime(toTimeInputValue(current))
    setScheduledNotice('')
    focusFieldAfterRender('.scheduled-edit-fields input[type="date"]')
  }

  const saveScheduledTime = async (id: string) => {
    if (!accountSession?.token || scheduledActionId) {
      return
    }
    const sendAt = parseLocalSchedule(editScheduleDate, editScheduleTime)
    const problem = scheduleTimeProblem(sendAt)
    if (problem || !sendAt) {
      setScheduledNotice(problem)
      return
    }
    setScheduledActionId(id)
    setScheduledNotice('')
    try {
      const response = await fetch(apiUrl(`/api/scheduled-sends/${encodeURIComponent(id)}/reschedule`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}` },
        body: JSON.stringify({ sendAt: sendAt.toISOString() }),
      })
      const data = await getApiJson(response, 'Unable to change the time.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to change the time.')
      }
      await loadAccountHistory(accountSession.token)
      setEditingScheduledId('')
      setScheduledNotice(`Now scheduled for ${formatScheduledAt(String(data.scheduledSend?.sendAt || sendAt.toISOString()))}.`)
    } catch (caughtError) {
      setScheduledNotice(caughtError instanceof Error ? caughtError.message : 'Unable to change the time.')
    } finally {
      setScheduledActionId('')
    }
  }

  const requestDeleteCode = async () => {
    if (!accountSession?.token || deleteAccountBusy) return
    setDeleteAccountBusy('start')
    setDeleteAccountError('')
    try {
      const response = await fetch(apiUrl('/api/account/delete/start'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}` },
      })
      const data = await getApiJson(response, 'Unable to send a code.')
      if (!response.ok) throw new Error(data.error || 'Unable to send a code.')
      setDeleteAccountChannel(data.channel === 'email' ? 'email' : 'phone')
      setDeleteAccountSentTo(String(data.sentTo || ''))
      setDeleteAccountPlanUntil(String(data.planUntil || ''))
    } catch (caughtError) {
      setDeleteAccountError(caughtError instanceof Error ? caughtError.message : 'Unable to send a code.')
    } finally {
      setDeleteAccountBusy('')
    }
  }

  const confirmDeleteAccount = async () => {
    if (!accountSession?.token || deleteAccountBusy) return
    const code = deleteAccountCode.replace(/\D/g, '')
    if (code.length !== 6) {
      setDeleteAccountError('Enter the 6-digit code.')
      return
    }
    setDeleteAccountBusy('confirm')
    setDeleteAccountError('')
    try {
      const response = await fetch(apiUrl('/api/account/delete'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}` },
        body: JSON.stringify({ code }),
      })
      const data = await getApiJson(response, 'Unable to delete the account.')
      if (!response.ok) throw new Error(data.error || 'Unable to delete the account.')
      window.localStorage.removeItem(accountSessionStorageKey)
      window.localStorage.removeItem(creditStorageKey)
      setAccountSession(null)
      setAccountDeletedNotice(true)
    } catch (caughtError) {
      setDeleteAccountError(caughtError instanceof Error ? caughtError.message : 'Unable to delete the account.')
      setDeleteAccountBusy('')
    }
  }

  const signOutAccount = async () => {
    const token = accountSession?.token
    if (token) {
      await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {})
    }
    window.localStorage.removeItem(accountSessionStorageKey)
    window.localStorage.removeItem(creditStorageKey)
    window.location.assign('/')
  }

  const openAccountFromLink = useRef(new URLSearchParams(window.location.search).get('account') === '1')
  useEffect(() => {
    if (!openAccountFromLink.current) {
      return
    }
    if (window.localStorage.getItem(accountSessionStorageKey) && !accountSession) {
      return
    }
    openAccountFromLink.current = false
    const url = new URL(window.location.href)
    url.searchParams.delete('account')
    window.history.replaceState(window.history.state, '', url)
    void openAccountPage()
  }, [accountSession])

  const onRemindersPlan = remindersPlanFromPath(window.location.pathname)
  const onRemindersPath = remindersPageFromPath(window.location.pathname) || onRemindersPlan
  const accountPage = accountPageFromPath(window.location.pathname)
  const onAccountPath = accountPage !== null
  const accountHome = !onAccountPath || accountPage === 'home'
  const accountPageInfo = accountPages[onAccountPath ? accountPage : 'home']
  const accountSessionPending =
    onAccountPath && !accountSession && Boolean(window.localStorage.getItem(accountSessionStorageKey))

  useEffect(() => {
    if (!onRemindersPath && !onAccountPath) return
    const previousTitle = document.title
    document.title = `${onAccountPath ? accountPageInfo.title : onRemindersPlan ? 'Yearly plan' : 'My Reminders'} | Card Genie`
    return () => { document.title = previousTitle }
  }, [onRemindersPath, onRemindersPlan, onAccountPath, accountPageInfo.title])

  useEffect(() => {
    if ((!onRemindersPath && !onAccountPath) || isRecipientView) return
    const saved = window.localStorage.getItem(accountSessionStorageKey)
    if (accountSession) {
      setShowAccountPage(false)
      return
    }
    if (!saved) setShowAccountPage(true)
  }, [onRemindersPath, onAccountPath, accountSession, isRecipientView])

  useEffect(() => {
    if (!onAccountPath || !accountSession?.token) return
    void loadAccountHistory(accountSession.token)
  }, [onAccountPath, accountSession?.token])

  const loadTodayReminders = async (token: string) => {
    setIsLoadingTodayReminders(true)
    setTodayRemindersError('')
    try {
      const response = await fetch(apiUrl('/api/admin/reminders/today'), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load today’s reminders.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load today’s reminders.')
      }
      setTodayReminders(data)
    } catch (caughtError) {
      setTodayRemindersError(caughtError instanceof Error ? caughtError.message : 'Unable to load today’s reminders.')
    } finally {
      setIsLoadingTodayReminders(false)
    }
  }

  const openTodayReminders = async () => {
    if (!accountSession?.token || !isAdmin) return
    setShowAccountPage(false)
    setAdminView('reminders')
    setShowCreditMenu(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await loadTodayReminders(accountSession.token)
  }

  const openAdminAnalytics = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }
    setShowAccountPage(false)
    setAdminView('analytics')
    setShowCreditMenu(false)
    setAdminMetricsPeriod('7d')
    setThumbBackfillNotice('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await Promise.all([loadAdminMetrics(accountSession.token, '7d'), loadAdminCosts(accountSession.token)])
  }

  const runCoverThumbBackfill = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }

    setIsBackfillingThumbs(true)
    setThumbBackfillNotice('Backfilling cover thumbnails…')
    let cursor: string | null = null
    let totalCreated = 0
    let totalScanned = 0
    let totalFailed = 0
    let pages = 0

    try {
      do {
        const response = await fetch(apiUrl('/api/admin/backfill-cover-thumbs'), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accountSession.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ limit: 25, cursor }),
        })
        const data = await getApiJson(response, 'Unable to backfill cover thumbnails.')
        if (!response.ok) {
          throw new Error(data.error || 'Unable to backfill cover thumbnails.')
        }

        totalCreated += Number(data.created) || 0
        totalScanned += Number(data.scanned) || 0
        totalFailed += Number(data.failed) || 0
        cursor = data.done ? null : String(data.cursor || '') || null
        pages += 1
        setThumbBackfillNotice(
          `Backfill in progress… scanned ${totalScanned}, created ${totalCreated}${
            totalFailed ? `, failed ${totalFailed}` : ''
          }.`,
        )
      } while (cursor && pages < 40)

      setThumbBackfillNotice(
        `Backfill finished. Scanned ${totalScanned}, created ${totalCreated}${
          totalFailed ? `, failed ${totalFailed}` : ''
        }.`,
      )
      if (accountSession.token) {
        await loadAccountHistory(accountSession.token)
      }
    } catch (caughtError) {
      setThumbBackfillNotice(
        caughtError instanceof Error ? caughtError.message : 'Unable to backfill cover thumbnails.',
      )
    } finally {
      setIsBackfillingThumbs(false)
    }
  }

  const loadArtistPayouts = async (token: string, quarter: string) => {
    setIsLoadingArtistPayouts(true)
    setArtistPayoutNotice('')
    try {
      const params = new URLSearchParams(quarter ? { quarter } : {})
      const response = await fetch(apiUrl(`/api/admin/gcu-artist-payouts?${params}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load artist payouts.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load artist payouts.')
      }
      setArtistPayouts(data as ArtistPayoutReport)
      setArtistPayoutQuarter(String(data.quarter || quarter))
    } catch (caughtError) {
      setArtistPayouts(null)
      setArtistPayoutNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load artist payouts.')
    } finally {
      setIsLoadingArtistPayouts(false)
    }
  }

  const openAdminArtistPayouts = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }
    setShowAccountPage(false)
    setAdminView('artists')
    setShowCreditMenu(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await loadArtistPayouts(accountSession.token, artistPayoutQuarter)
  }

  const downloadArtistPayoutsCsv = () => {
    if (!artistPayouts) {
      return
    }
    const cell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`
    const rows = [
      ['GCU artist ID', 'Artist', 'Artist page', 'Cards sent', 'Amount owed', 'GCU Product Ids (sends)'],
      ...artistPayouts.artists.map((row) => [
        row.artistId ?? '',
        row.artist,
        row.artistUrl || '',
        row.sends,
        (row.cents / 100).toFixed(2),
        artistCardSends(row).map((card) => `${card.pid} (${card.sends})`).join(' '),
      ]),
      ['', 'Total', '', artistPayouts.totalSends, (artistPayouts.totalCents / 100).toFixed(2), ''],
    ]
    const blob = new Blob([rows.map((row) => row.map(cell).join(',')).join('\n')], { type: 'text/csv' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `gcu-artist-payouts-${artistPayouts.quarter}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const openAdminReviews = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }
    setShowAccountPage(false)
    setAdminView('reviews')
    setShowCreditMenu(false)
    setPendingReviewNotice('')
    setAdminReviewStatus('pending')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await loadAdminReviews(accountSession.token, 'pending')
  }

  const loadCardHistory = async (
    token: string,
    kind: typeof cardHistoryKind = cardHistoryKind,
    query: string = cardHistoryQuery,
  ) => {
    setIsLoadingCardHistory(true)
    setCardHistoryNotice('')
    try {
      const params = new URLSearchParams({ limit: '200' })
      if (kind) params.set('kind', kind)
      const trimmedQuery = query.trim()
      if (/^[\d\s()+-]{4,}$/.test(trimmedQuery)) {
        params.set('phone', trimmedQuery.replace(/[^\d+]/g, ''))
      } else if (trimmedQuery) {
        params.set('q', trimmedQuery)
      }
      const response = await fetch(apiUrl(`/api/admin/card-history?${params}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load card history.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load card history.')
      }
      setCardHistoryEntries(Array.isArray(data.entries) ? data.entries : [])
    } catch (caughtError) {
      setCardHistoryEntries([])
      setCardHistoryNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load card history.')
    } finally {
      setIsLoadingCardHistory(false)
    }
  }

  const openAdminCardHistory = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }
    setShowAccountPage(false)
    setAdminView('history')
    setShowCreditMenu(false)
    setExpandedCardHistoryId('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await loadCardHistory(accountSession.token)
  }

  const loadCardGallery = async (token: string) => {
    setIsLoadingCardGallery(true)
    setCardGalleryNotice('')
    try {
      const response = await fetch(apiUrl('/api/admin/card-gallery?limit=300'), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load card gallery.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load card gallery.')
      }
      setCardGalleryEntries(Array.isArray(data.cards) ? data.cards : [])
      setCardGalleryTotal(Number(data.total) || 0)
    } catch (caughtError) {
      setCardGalleryEntries([])
      setCardGalleryTotal(0)
      setCardGalleryNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load card gallery.')
    } finally {
      setIsLoadingCardGallery(false)
    }
  }

  const openAdminCardGallery = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }
    setShowAccountPage(false)
    setAdminView('gallery')
    setShowCreditMenu(false)
    setSelectedGalleryCardId('')
    setGalleryDetail(null)
    setGalleryCoverFailed(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await loadCardGallery(accountSession.token)
  }

  const loadGalleryDetail = async (cardId: string, token: string) => {
    setIsLoadingGalleryDetail(true)
    setGalleryCoverFailed(false)
    setGalleryDetail(null)
    try {
      const response = await fetch(apiUrl(`/api/admin/card-gallery?id=${encodeURIComponent(cardId)}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load this card.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load this card.')
      }
      setGalleryDetail(data.card || null)
    } catch (caughtError) {
      setGalleryDetail(null)
      setCardGalleryNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load this card.')
    } finally {
      setIsLoadingGalleryDetail(false)
    }
  }

  const openGalleryCard = (cardId: string) => {
    if (!accountSession?.token || !cardId) {
      return
    }
    setSelectedGalleryCardId(cardId)
    void loadGalleryDetail(cardId, accountSession.token)
  }

  const closeGalleryCard = () => {
    setSelectedGalleryCardId('')
    setGalleryDetail(null)
    setGalleryCoverFailed(false)
    setIsLoadingGalleryDetail(false)
    setIsDeletingGalleryCard(false)
  }

  const deleteGalleryCard = async () => {
    if (!accountSession?.token || !galleryDetail || isDeletingGalleryCard) {
      return
    }
    const name = galleryDetail.recipientName?.trim() || 'this card'
    const occasion = galleryDetail.occasion?.trim()
    const label = occasion && name !== 'this card' ? `${name}'s ${occasion}` : occasion ? `this ${occasion}` : name
    const sentNote = galleryDetail.sent ? ' This card was already sent.' : ''
    if (!window.confirm(`Delete ${label} from the gallery?${sentNote}`)) {
      return
    }
    const cardId = galleryDetail.id
    setIsDeletingGalleryCard(true)
    setCardGalleryNotice('')
    try {
      const response = await fetch(apiUrl('/api/admin/card-gallery/delete'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accountSession.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: cardId }),
      })
      const data = await getApiJson(response, 'Unable to delete this card.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to delete this card.')
      }
      const index = cardGalleryEntries.findIndex((entry) => entry.id === cardId)
      const remaining = cardGalleryEntries.filter((entry) => entry.id !== cardId)
      setCardGalleryEntries(remaining)
      setCardGalleryTotal((current) => Math.max(0, current - 1))
      const next = remaining[index] || remaining[index - 1]
      if (next) {
        openGalleryCard(next.id)
      } else {
        closeGalleryCard()
      }
    } catch (caughtError) {
      setCardGalleryNotice(caughtError instanceof Error ? caughtError.message : 'Unable to delete this card.')
    } finally {
      setIsDeletingGalleryCard(false)
    }
  }

  const shiftGalleryCard = (delta: number) => {
    if (!selectedGalleryCardId || cardGalleryEntries.length === 0) {
      return
    }
    const index = cardGalleryEntries.findIndex((entry) => entry.id === selectedGalleryCardId)
    if (index < 0) {
      return
    }
    const next = cardGalleryEntries[index + delta]
    if (next) {
      openGalleryCard(next.id)
    }
  }

  const galleryLightboxIndex = selectedGalleryCardId
    ? cardGalleryEntries.findIndex((entry) => entry.id === selectedGalleryCardId)
    : -1

  const renderGalleryLightboxToolbar = (showDelete = false) => (
    <div className="admin-gallery-lightbox-toolbar">
      {showDelete ? (
        <button
          className="text-action-link admin-gallery-delete"
          type="button"
          disabled={!galleryDetail || isLoadingGalleryDetail || isDeletingGalleryCard}
          aria-busy={isDeletingGalleryCard}
          onClick={() => void deleteGalleryCard()}
        >
          {isDeletingGalleryCard ? 'Deleting…' : 'Delete'}
        </button>
      ) : null}
      <button
        className="text-action-link"
        type="button"
        disabled={galleryLightboxIndex <= 0}
        onClick={() => shiftGalleryCard(-1)}
      >
        Newer
      </button>
      <button
        className="text-action-link"
        type="button"
        disabled={galleryLightboxIndex < 0 || galleryLightboxIndex >= cardGalleryEntries.length - 1}
        onClick={() => shiftGalleryCard(1)}
      >
        Older
      </button>
      <button className="secondary-button" type="button" onClick={closeGalleryCard}>
        Close
      </button>
    </div>
  )

  const onGalleryLightboxTouchStart = (event: ReactTouchEvent) => {
    const touch = event.changedTouches[0] || event.touches[0]
    if (!touch) {
      return
    }
    gallerySwipeStartRef.current = { x: touch.clientX, y: touch.clientY }
  }

  const onGalleryLightboxTouchEnd = (event: ReactTouchEvent) => {
    const start = gallerySwipeStartRef.current
    gallerySwipeStartRef.current = null
    if (!start) {
      return
    }
    const touch = event.changedTouches[0]
    if (!touch) {
      return
    }
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.15) {
      return
    }
    // Swipe left → older; swipe right → newer
    shiftGalleryCard(dx < 0 ? 1 : -1)
  }

  useEffect(() => {
    if (adminView !== 'gallery' || !selectedGalleryCardId) {
      return
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeGalleryCard()
      } else if (event.key === 'ArrowLeft') {
        shiftGalleryCard(-1)
      } else if (event.key === 'ArrowRight') {
        shiftGalleryCard(1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const selectCardHistoryKind = async (kind: typeof cardHistoryKind) => {
    setCardHistoryKind(kind)
    if (accountSession?.token) {
      await loadCardHistory(accountSession.token, kind)
    }
  }

  const toggleCardHistoryEntry = async (entryId: string, hasImage?: boolean) => {
    const nextId = expandedCardHistoryId === entryId ? '' : entryId
    setExpandedCardHistoryId(nextId)
    if (!nextId || !hasImage || cardHistoryImageUrls[entryId] || !accountSession?.token) {
      return
    }
    try {
      const response = await fetch(
        apiUrl(`/api/admin/card-history?id=${encodeURIComponent(entryId)}&image=1`),
        { headers: { Authorization: `Bearer ${accountSession.token}` } },
      )
      if (!response.ok) {
        return
      }
      const objectUrl = URL.createObjectURL(await response.blob())
      setCardHistoryImageUrls((current) => ({ ...current, [entryId]: objectUrl }))
    } catch {
      // Cover stays hidden; the text details are still shown.
    }
  }

  const closeAdminView = () => {
    setAdminView(null)
    void openAccountPage()
  }

  const loadAdminShoppers = async (token: string, query = adminShopperQuery) => {
    setIsLoadingAdminShoppers(true)
    setAdminShoppersNotice('')
    try {
      const response = await fetch(apiUrl(`/api/admin/shoppers?q=${encodeURIComponent(query.trim())}`), {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await getApiJson(response, 'Unable to load shoppers.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load shoppers.')
      }
      setAdminShoppers(Array.isArray(data.shoppers) ? data.shoppers : [])
    } catch (caughtError) {
      setAdminShoppers([])
      setAdminShoppersNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load shoppers.')
    } finally {
      setIsLoadingAdminShoppers(false)
    }
  }

  const openAdminShoppers = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }
    setShowAccountPage(false)
    setAdminView('shoppers')
    setShowCreditMenu(false)
    setSelectedShopperId('')
    setShopperHistory(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    await loadAdminShoppers(accountSession.token)
  }

  const openShopperHistory = async (shopperId: string) => {
    if (!accountSession?.token) {
      return
    }
    setSelectedShopperId(shopperId)
    setShopperHistory(null)
    setShipmentDrafts({})
    setShipmentNotices({})
    setActiveCoverThumbId(null)
    setIsLoadingShopperHistory(true)
    setAdminShoppersNotice('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    try {
      const response = await fetch(apiUrl(`/api/admin/shopper-history?id=${encodeURIComponent(shopperId)}`), {
        headers: { Authorization: `Bearer ${accountSession.token}` },
      })
      const data = await getApiJson(response, 'Unable to load this shopper.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load this shopper.')
      }
      setShopperHistory(data)
    } catch (caughtError) {
      setAdminShoppersNotice(caughtError instanceof Error ? caughtError.message : 'Unable to load this shopper.')
    } finally {
      setIsLoadingShopperHistory(false)
    }
  }

  const closeShopperHistory = () => {
    setSelectedShopperId('')
    setShopperHistory(null)
    if (accountSession?.token) {
      void loadAdminShoppers(accountSession.token)
    }
  }

  type ShopperOrderUpdate = {
    orderCode: string
    shipDate?: string
    gcuOrderNumber?: string
    shipmentEmailSentAt?: string
    shipmentEmailScheduledFor?: string
    status?: string
  }

  const applyShopperOrderUpdate = (order: ShopperOrderUpdate) => {
    setShopperHistory((current) =>
      current
        ? {
            ...current,
            printOrders: (current.printOrders || []).map((entry) =>
              entry.orderCode === order.orderCode
                ? {
                    ...entry,
                    shipDate: order.shipDate || '',
                    gcuOrderNumber: order.gcuOrderNumber || '',
                    shipmentEmailSentAt: order.shipmentEmailSentAt || '',
                    shipmentEmailScheduledFor: order.shipmentEmailScheduledFor || '',
                    status: order.status || entry.status,
                  }
                : entry,
            ),
          }
        : current,
    )
  }

  const shipmentDraftFor = (order: { orderCode: string; shipDate: string; gcuOrderNumber: string }) =>
    shipmentDrafts[order.orderCode] || { shipDate: order.shipDate, gcuOrderNumber: order.gcuOrderNumber }

  const saveShipmentFields = async (order: { orderCode: string; shipDate: string; gcuOrderNumber: string }) => {
    const draft = shipmentDraftFor(order)
    if (
      !accountSession?.token ||
      (draft.shipDate === order.shipDate && draft.gcuOrderNumber.trim() === order.gcuOrderNumber)
    ) {
      return true
    }
    setShipmentBusyOrder(order.orderCode)
    setShipmentNotices((current) => ({ ...current, [order.orderCode]: '' }))
    try {
      const response = await fetch(apiUrl(`/api/admin/print-orders/${encodeURIComponent(order.orderCode)}/shipping`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${accountSession.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ shipDate: draft.shipDate, gcuOrderNumber: draft.gcuOrderNumber.trim() }),
      })
      const data = await getApiJson(response, 'Unable to save shipping details.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to save shipping details.')
      }
      applyShopperOrderUpdate(data.order)
      setShipmentDrafts((current) => {
        const next = { ...current }
        delete next[order.orderCode]
        return next
      })
      return true
    } catch (caughtError) {
      setShipmentNotices((current) => ({
        ...current,
        [order.orderCode]: caughtError instanceof Error ? caughtError.message : 'Unable to save shipping details.',
      }))
      return false
    } finally {
      setShipmentBusyOrder('')
    }
  }

  const sendShipmentEmail = async (
    order: {
      orderCode: string
      shipDate: string
      gcuOrderNumber: string
      shipmentEmailSentAt: string
      shopperEmail: string
    },
    mode: 'schedule' | 'now' | 'cancel' = 'schedule',
  ) => {
    if (!accountSession?.token) {
      return
    }
    if (
      mode !== 'cancel' &&
      order.shipmentEmailSentAt &&
      !window.confirm(`A shipment email was already sent for order ${order.orderCode}. Send it again?`)
    ) {
      return
    }
    if (mode !== 'cancel' && !(await saveShipmentFields(order))) {
      return
    }
    setShipmentBusyOrder(order.orderCode)
    setShipmentNotices((current) => ({ ...current, [order.orderCode]: '' }))
    try {
      const response = await fetch(
        apiUrl(`/api/admin/print-orders/${encodeURIComponent(order.orderCode)}/shipment-email`),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accountSession.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode }),
        },
      )
      const data = await getApiJson(response, 'Unable to send the shipment email.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to send the shipment email.')
      }
      applyShopperOrderUpdate(data.order)
      setShipmentNotices((current) => ({
        ...current,
        [order.orderCode]:
          mode === 'cancel'
            ? 'Scheduled email canceled.'
            : mode === 'schedule'
              ? `Will email ${data.sentTo} on ${formatPacificSendTime(String(data.scheduledFor || ''))}.`
              : `Sent to ${data.sentTo}.`,
      }))
    } catch (caughtError) {
      setShipmentNotices((current) => ({
        ...current,
        [order.orderCode]: caughtError instanceof Error ? caughtError.message : 'Unable to send the shipment email.',
      }))
    } finally {
      setShipmentBusyOrder('')
    }
  }

  const grantCreditsToPhone = async () => {
    if (!accountSession?.token || !isAdmin) {
      return
    }

    const validatedPhone = validatePhoneNumber(adminGrantPhone)
    if (!validatedPhone.ok) {
      setAdminGrantNotice(validatedPhone.message)
      return
    }

    const amount = Math.floor(Number(adminGrantCredits))
    if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
      setAdminGrantNotice('Enter a credit amount between 1 and 500.')
      return
    }

    setIsGrantingCredits(true)
    setAdminGrantNotice('')

    try {
      const response = await fetch(apiUrl('/api/admin/grant-credits'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountSession.token}`,
        },
        body: JSON.stringify({
          phone: validatedPhone.value,
          credits: amount,
        }),
      })
      const data = await getApiJson(response, 'Unable to grant credits.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to grant credits.')
      }

      setAdminGrantPhone(formatPhoneNumberDisplay(String(data.phoneE164 || validatedPhone.value)))
      setAdminGrantNotice(
        String(data.message || `Added ${amount} credits. New balance: ${data.creditBalance}.`),
      )
    } catch (caughtError) {
      setAdminGrantNotice(caughtError instanceof Error ? caughtError.message : 'Unable to grant credits.')
    } finally {
      setIsGrantingCredits(false)
    }
  }

  const buyCreditPack = async (pack: (typeof creditPacks)[number]) => {
    if (!accountSession?.token) {
      setShowCreditMenu(false)
      setCreditNotice('Confirm your mobile number to buy credits.')
      setDeliveryNotice('')
      setRefinementNotice('')
      openSignIn()
      return
    }

    setShowCreditMenu(false)
    setIsOpeningCheckout(true)
    showActionFeedback('Opening secure checkout…')
    setDeliveryNotice('')
    setRefinementNotice('')

    try {
      // Stripe leaves the page — stash card + recipients so checkout return can restore them.
      let resumeCardId: string | undefined

      if (card) {
        resumeCardId = sharedCard?.id
        let resumeShareUrl = sharedCard?.shareUrl

        try {
          const shared = await saveCurrentCard()
          resumeCardId = shared.id
          resumeShareUrl = shared.shareUrl
        } catch {
          // Keep any previously saved card id; otherwise refuse to leave the page.
          if (!resumeCardId) {
            setCreditNotice(
              'Could not save your card before checkout. Please try again so it is not lost when you return.',
            )
            setIsOpeningCheckout(false)
            clearActionFeedback()
            return
          }
        }

        const resumeBase: CheckoutResumeState = {
          version: 1,
          savedAt: Date.now(),
          cardId: resumeCardId,
          shareUrl: resumeShareUrl,
          details,
          // Never persist the full data-URL cover — localStorage quotas wipe the whole snapshot.
          card: slimCheckoutResumeCard(card),
          greeting: cardGreeting,
          signature: cardSignature,
          step: hasViewedInside ? 'inside' : hasViewedFront ? 'front' : step,
          hasViewedFront: hasViewedFront || Boolean(card),
          hasViewedInside: hasViewedInside || Boolean(card),
          hasSentCurrentCard,
          deliveryMethod,
          deliveryDestinations,
          showSenderCopyField,
          senderCopyEmail,
          smsConsentConfirmed,
          finishSendAfterPurchase: finishSendAfterPurchaseRef.current,
          printOrderStep,
          printShipTo,
          printMailFrom,
          printShopperEmail,
        }

        try {
          writeCheckoutResume(resumeBase)
        } catch {
          // Resume URL still carries cardId; recipients may be lost but the card can reload.
        }
      }

      const response = await fetch(apiUrl('/api/billing/checkout-session'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountSession.token}`,
        },
        body: JSON.stringify({
          packId: pack.id,
          priceId: pack.priceId,
          landing: readLandingAssignment(),
          ...(readTrafficAttribution()?.channel === 'brem' ? { partner: 'brem' } : readTrafficAttribution()?.channel === 'reminder' ? { partner: 'reminder' } : {}),
          ...(resumeCardId ? { resumeCardId } : {}),
        }),
      })
      const data = await getApiJson(response, 'Unable to start checkout.')
      if (!response.ok || !data.url) {
        finishSendAfterPurchaseRef.current = false
        setCreditNotice(String(data.error || 'Unable to start checkout.'))
        setIsOpeningCheckout(false)
        clearActionFeedback()
        return
      }
      trackLanding('checkout_start')
      markConversionCheckPending()
      window.location.assign(String(data.url))
    } catch (caughtError) {
      finishSendAfterPurchaseRef.current = false
      setCreditNotice(caughtError instanceof Error ? caughtError.message : 'Unable to start checkout.')
      setIsOpeningCheckout(false)
      clearActionFeedback()
    }
  }

  const setCreditBalance = (balance: number) => {
    rememberCredits(balance)
    setCreditNotice(`Credits set to ${balance} for testing.`)
    void syncAccountCredits({ balance, reason: 'dev_set' })
  }

  const finishGeneratedCard = (
    data: {
      message: string
      closing?: string
      imageUrl: string
      messageVariants?: MessageVariants
      selectedLength?: MessageLengthId
    },
    signatureName: string,
  ) => {
    trackLanding('generation_complete')
    trackFunnelConversion('card_created', data.imageUrl.slice(0, 300) + data.imageUrl.length)
    const selectedLength =
      data.selectedLength === 'short' || data.selectedLength === 'long' ? data.selectedLength : 'medium'
    const variants =
      data.messageVariants?.short && data.messageVariants?.medium && data.messageVariants?.long
        ? {
            short: normalizeCardCopy(data.messageVariants.short, data.closing, signatureName).message,
            medium: normalizeCardCopy(data.messageVariants.medium, data.closing, signatureName).message,
            long: normalizeCardCopy(data.messageVariants.long, data.closing, signatureName).message,
          }
        : undefined
    const activeMessage = variants?.[selectedLength] || data.message
    const copy = normalizeCardCopy(activeMessage, data.closing, signatureName)
    setCard({
      imageUrl: data.imageUrl,
      message: copy.message,
      closing: copy.closing,
      messageVariants: variants,
      selectedLength: variants ? selectedLength : undefined,
      coverDetails: { ...details },
      messageDetails: { ...details },
    })
    pendingCreatedSaveRef.current = true
    setCardGreeting('')
    signatureEditedByShopperRef.current = false
    setCardSignature(signatureName)
    setStep('envelope')
    restoreSentAfterFailedGenerateRef.current = false
    setHasSentCurrentCard(false)
    setHasPrintedCurrentCard(false)
    setShowCompletionNote(true)
    setCreditNotice('Creating a card is free. Sending one person is 3 credits.')
    window.setTimeout(() => setShowCompletionNote(false), 6000)
    clearStoredGenerationJob()
    clearActionFeedback()
  }

  const followGenerationJob = async (jobId: string, signatureName: string) => {
    const pollId = generationPollIdRef.current + 1
    generationPollIdRef.current = pollId
    const isCurrent = () => generationPollIdRef.current === pollId

    setIsGenerating(true)
    setError('')
    setShowEditor(false)
    setShowPolishDialog(false)
    setHasAcceptedRevision(false)
    setHasViewedFront(false)
    setHasViewedInside(false)
    setStep('envelope')

    try {
      const data = await waitForGenerationJob(jobId, isCurrent)
      if (!isCurrent()) {
        return
      }
      finishGeneratedCard(data, signatureName)
    } catch (caughtError) {
      if (!isCurrent()) {
        return
      }

      const message = getFriendlyErrorMessage(caughtError, 'Unable to generate the card.')
      const keepStoredJob =
        message === generationLostConnectionMessage ||
        (caughtError instanceof Error && caughtError.name === 'AbortError')

      if (!keepStoredJob) {
        clearStoredGenerationJob()
        // A dropped connection isn't a failure: the job keeps running and resumes on return.
        trackLanding('generation_error')
      }

      setError(message)
      if (restoreSentAfterFailedGenerateRef.current) {
        setHasSentCurrentCard(true)
        restoreSentAfterFailedGenerateRef.current = false
      }
      setCreditNotice('Your credits are still in your account.')
    } finally {
      if (isCurrent()) {
        setIsGenerating(false)
        clearActionFeedback()
      }
    }
  }

  followGenerationJobRef.current = followGenerationJob

  const retryWithoutPhotos = () => {
    setReferencePhotos([])
    setError('')
    window.setTimeout(() => createFormRef.current?.requestSubmit(), 60)
  }

  const chooseDifferentPhoto = () => {
    setError('')
    if (referencePhotos.length === 1) {
      // Open the picker inside the tap itself; phone browsers block it after a delay.
      document.getElementById('reference-photos')?.click()
      setReferencePhotos([])
      return
    }
    document.querySelector('.reference-photos-field')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const generateCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget

    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid')
      setHighlightInvalidFields(true)
      setError(getCreateCardValidationMessage(firstInvalid))
      if (firstInvalid instanceof HTMLElement) {
        firstInvalid.focus({ preventScroll: true })
      }
      window.setTimeout(() => {
        form.querySelector('.error-message')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 50)
      return
    }

    setHighlightInvalidFields(false)
    setError('')

    trackLanding('generation_start')
    restoreSentAfterFailedGenerateRef.current = hasSentCurrentCard
    replaceCreatedCardIdRef.current = hasSentCurrentCard || hasPrintedCurrentCard ? '' : sharedCard?.id || ''
    setIsGenerating(true)
    showActionFeedback('Creating your card…')
    setShowCompletionNote(false)
    setShowEditor(false)
    setShowPolishDialog(false)
    setHasAcceptedRevision(false)
    setSharedCard(null)
    setDeliveryNotice('')
    setHasSentCurrentCard(false)
    setHasPrintedCurrentCard(false)
    setHasViewedFront(false)
    setHasViewedInside(false)
    setStep('envelope')
    void requestScreenWakeLock()
      .then((wakeLock) => {
        if (wakeLock) {
          screenWakeLockRef.current = wakeLock
        }
      })
      .catch(() => {
        // Unsupported, denied, or battery saver — card generation can still continue.
      })

    let startedBackgroundJob = false
    lastGeneratePhotoCountRef.current = referencePhotos.length

    try {
      const response = await fetch(apiUrl('/api/generate-card'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accountSession?.token ? { Authorization: `Bearer ${accountSession.token}` } : {}),
        },
        body: JSON.stringify({
          ...details,
          referenceImages: referenceImagePayload,
          analytics: {
            attribution: readTrafficAttribution(),
            photoCount: referencePhotos.length,
            photoUsed: referencePhotos.length > 0,
          },
        }),
      })

      const data = await getApiJson(response, 'Unable to start creating the card.')

      if (!response.ok) {
        throw new Error(data.error || 'Unable to start creating the card. Please try again.')
      }

      if (data.jobId) {
        startedBackgroundJob = true
        writeStoredGenerationJob(data.jobId, details, referencePhotos.length)
        await followGenerationJob(data.jobId, senderLabel)
        return
      }

      if (!data.imageUrl || !data.message) {
        throw new Error('Unable to start creating the card. Please try again.')
      }

      finishGeneratedCard(data, senderLabel)
    } catch (caughtError) {
      if (startedBackgroundJob) {
        return
      }

      trackLanding('generation_error')
      setError(getFriendlyErrorMessage(caughtError, 'Unable to generate the card.'))
      if (restoreSentAfterFailedGenerateRef.current) {
        setHasSentCurrentCard(true)
        restoreSentAfterFailedGenerateRef.current = false
      }
      setCreditNotice('Your credits are still in your account.')
    } finally {
      if (!startedBackgroundJob) {
        setIsGenerating(false)
        clearActionFeedback()
      }
    }
  }

  const openEnvelope = () => {
    setStep('opening')
    window.setTimeout(() => {
      pendingEnvelopeSettleRef.current = captureEnvelopeSettle()
      setStep('front')
    }, 4100)
  }

  const playEnvelopeBack = () => {
    setStep('envelopeBack')
    window.setTimeout(openEnvelope, 350)
  }

  const recordRecipientOpen = () => {
    if (!isRecipientView || !sharedCardId || recipientOpenRecordedRef.current) {
      return
    }
    recipientOpenRecordedRef.current = true
    const openToken = new URLSearchParams(window.location.search).get('r') || ''
    void fetch(apiUrl(`/api/cards/${encodeURIComponent(sharedCardId)}/opened`), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accountSession?.token ? { Authorization: `Bearer ${accountSession.token}` } : {}),
      },
      body: JSON.stringify({ r: openToken }),
      keepalive: true,
    }).catch(() => {})
  }

  const flipEnvelope = () => {
    recordRecipientOpen()
    setStep('envelopeFlip')
    window.setTimeout(playEnvelopeBack, 1200)
  }

  const replayAnimation = () => {
    setShowEditor(false)
    setShowPolishDialog(false)
    setHasViewedFront(false)
    setHasViewedInside(false)
    setStep('envelope')
  }

  const sendThankYou = async () => {
    if (!sharedCardId || isSendingThankYou || thankYouAlreadySent) {
      return
    }

    const selectedPreset = thankYouPresetsState.find((preset) => preset.id === selectedThankYouPreset)
    const customMessage = customThankYouMessage.replace(/\s+/g, ' ').trim()
    if (selectedPreset?.allowsCustom) {
      if (!customMessage) {
        setThankYouNotice('Write a short thank-you message.')
        return
      }
      if (customMessage.length > thankYouCustomMaxLength) {
        setThankYouNotice(`Keep your thank-you under ${thankYouCustomMaxLength} characters.`)
        return
      }
    }

    setIsSendingThankYou(true)
    setThankYouNotice('')

    try {
      const response = await fetch(apiUrl(`/api/cards/${encodeURIComponent(sharedCardId)}/thank-you`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetId: selectedThankYouPreset,
          message: selectedPreset?.allowsCustom ? customMessage : undefined,
        }),
      })
      const data = await getApiJson(response, 'Unable to send the thank-you.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to send the thank-you.')
      }

      setThankYouAlreadySent(true)
      setThankYouAvailable(false)
      setThankYouNotice(data.message || 'Your thank-you is on its way to the sender.')
    } catch (caughtError) {
      setThankYouNotice(getFriendlyErrorMessage(caughtError, 'Unable to send the thank-you.'))
    } finally {
      setIsSendingThankYou(false)
    }
  }

  const openEditor = () => {
    setShowEditor(true)
    setEditorHasChanges(false)
    setRefinementNotice('')
    setEditorTab(step === 'inside' ? 'inside' : 'front')
    if (step !== 'inside') {
      focusFieldAfterRender('.refinement-card textarea')
    }
  }

  const updateCardMessage = (message: string) => {
    setCard((current) => {
      if (!current) {
        return current
      }

      const selected = current.selectedLength
      const nextVariants =
        current.messageVariants && selected
          ? { ...current.messageVariants, [selected]: message }
          : current.messageVariants

      return {
        ...current,
        message,
        messageVariants: nextVariants,
      }
    })
    setEditorHasChanges(true)
  }

  const selectMessageLength = (lengthId: MessageLengthId) => {
    setCard((current) => {
      if (!current?.messageVariants?.[lengthId]) {
        return current
      }

      return {
        ...current,
        selectedLength: lengthId,
        message: current.messageVariants[lengthId],
      }
    })
  }

  const updateCardClosing = (closing: string) => {
    setCard((current) => (current ? { ...current, closing } : current))
    setEditorHasChanges(true)
  }

  const saveImageToDevice = async (imageUrl: string, fileName: string, label: string) => {
    if (!imageUrl) {
      return
    }

    setSaveNotice('')
    setAdminPrintNotice('')
    setIsSavingImage(true)
    showActionFeedback(`Preparing ${label.toLowerCase()}…`)

    const resolveShareFile = async () => {
      try {
        return await imageUrlToFile(imageUrl, fileName)
      } catch {
        const loaded = await loadCoverImageForPrint({
          imageUrl,
          cardId: sharedCard?.id,
        })
        try {
          const jpeg =
            upscaleImageToDataUrl(loaded.source, loaded.width, loaded.height, 'image/jpeg', 0.92) ||
            upscaleImageToDataUrl(loaded.source, loaded.width, loaded.height, 'image/png')
          if (!jpeg) {
            throw new Error('Unable to prepare that image for saving.')
          }
          return imageUrlToFile(jpeg, fileName.replace(/\.\w+$/, '.jpg'))
        } finally {
          loaded.dispose?.()
        }
      }
    }

    try {
      if (prefersPhotoSave) {
        try {
          const imageFile = await resolveShareFile()

          if (
            typeof navigator.share === 'function' &&
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [imageFile] })
          ) {
            await navigator.share({
              files: [imageFile],
              title: `Card Genie ${label}`,
              text: `Save this ${label.toLowerCase()} from Card Genie.`,
            })
            setSaveNotice('Choose Save Image or Save to Photos from your phone share sheet.')
            return
          }
        } catch (caughtError) {
          if (caughtError instanceof DOMException && caughtError.name === 'AbortError') {
            return
          }
        }

        downloadImageFallback(imageUrl, fileName)
        setSaveNotice('If your phone downloads the image, open it and use the share menu to save it to Photos.')
        return
      }

      downloadImageFallback(imageUrl, fileName)
      setSaveNotice('The image was saved to your downloads folder.')
    } finally {
      setIsSavingImage(false)
      clearActionFeedback()
    }
  }

  const saveCoverVideoToDevice = async () => {
    const videoUrl = sharedCard?.coverVideoUrl
    if (!videoUrl || coverVideoSaveState === 'downloading') {
      return
    }

    setCoverVideoSaveNotice('')
    const downloadVideoFallback = () => {
      setCoverVideoSaveState('idle')
      downloadImageFallback(getCoverVideoDownloadUrl(videoUrl), coverVideoFileName)
      setCoverVideoSaveNotice(
        prefersPhotoSave
          ? 'If your phone downloads the video, open it and use the share menu to save it to Photos.'
          : 'The animated video was saved to your downloads folder.',
      )
    }

    if (!prefersPhotoSave || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
      downloadVideoFallback()
      return
    }

    let file = coverVideoFileRef.current?.url === videoUrl ? coverVideoFileRef.current.file : null
    if (!file) {
      setCoverVideoSaveState('downloading')
      setCoverVideoSaveProgress(0)
      try {
        file = await fetchCoverVideoFile(videoUrl, setCoverVideoSaveProgress)
        coverVideoFileRef.current = { url: videoUrl, file }
      } catch {
        downloadVideoFallback()
        return
      }
    }

    if (!navigator.canShare({ files: [file] })) {
      downloadVideoFallback()
      return
    }

    try {
      // Files only: adding title/text hides "Save Video" in the iOS share sheet.
      await navigator.share({ files: [file] })
      setCoverVideoSaveState('idle')
      setCoverVideoSaveNotice('Done. If you chose Save Video, the animated card is in your Photos app.')
    } catch (caughtError) {
      if (caughtError instanceof DOMException && caughtError.name === 'AbortError') {
        setCoverVideoSaveState('idle')
        return
      }
      if (caughtError instanceof DOMException && caughtError.name === 'NotAllowedError') {
        // The tap "expired" during a long download; the next tap shares the cached file instantly.
        setCoverVideoSaveState('ready')
        setCoverVideoSaveNotice('Your video is ready. Tap “Save video to Photos” and choose Save Video.')
        return
      }
      downloadVideoFallback()
    }
  }

  const renderCoverVideoSaveActions = () => {
    if (!sharedCard?.coverVideoUrl) {
      return null
    }
    const isDownloading = coverVideoSaveState === 'downloading'
    return (
      <div className="cover-video-save" aria-label="Save this card">
        <div className="cover-video-save-links">
          <button
            className="text-action-link"
            type="button"
            onClick={() => void saveImageToDevice(card?.imageUrl || '', `${fileNameBase}-cover.jpg`, 'Card image')}
          >
            Save image
          </button>
          <span aria-hidden="true"> · </span>
          <button
            className="text-action-link cover-video-save-button"
            type="button"
            aria-busy={isDownloading}
            disabled={isDownloading}
            onClick={() => void saveCoverVideoToDevice()}
          >
            {isDownloading ? (
              <>
                <span className="cover-video-save-spinner" aria-hidden="true" />
                {coverVideoSaveProgress > 0
                  ? `Downloading video… ${Math.round(coverVideoSaveProgress * 100)}%`
                  : 'Downloading video…'}
              </>
            ) : coverVideoSaveState === 'ready' ? (
              'Save video to Photos'
            ) : (
              'Save animated video'
            )}
          </button>
        </div>
        {(coverVideoSaveNotice || saveNotice) && (
          <p className="cover-video-save-notice" role="status">
            {coverVideoSaveNotice || saveNotice}
          </p>
        )}
      </div>
    )
  }

  const prepareAdminPrintFiles = async () => {
    if (!card) {
      return
    }

    setIsPreparingAdminPrintFiles(true)
    setAdminPrintNotice('')
    setAdminPrintFiles(null)

    try {
      const loaded = await loadCoverImageForPrint({
        imageUrl: card.imageUrl,
        cardId: sharedCard?.id,
      })
      let coverUrl = ''
      try {
        coverUrl = upscaleImageToDataUrl(loaded.source, PRINT_CARD_WIDTH, PRINT_CARD_HEIGHT)
      } finally {
        loaded.dispose?.()
      }
      if (!coverUrl) {
        throw new Error('Unable to prepare the print cover file.')
      }

      const insideUrl = await buildPrintInsideImageUrl({
        greeting: insideGreeting,
        paragraphs: messageParagraphs,
        closing: cardClosing,
        signature: cardSignatureLabel,
        density: messageDensity,
      })
      if (!insideUrl) {
        throw new Error('Unable to prepare the print inside file.')
      }

      setAdminPrintFiles({ coverUrl, insideUrl })
      setAdminPrintNotice('Print test files are ready at 1504×2096 px.')
    } catch (caughtError) {
      setAdminPrintNotice(
        caughtError instanceof Error ? caughtError.message : 'Unable to prepare print test files.',
      )
    } finally {
      setIsPreparingAdminPrintFiles(false)
    }
  }

  const saveCurrentPrintInside = async () => {
    const insideUrl = await buildPrintInsideImageUrl({
      greeting: insideGreeting,
      paragraphs: messageParagraphs,
      closing: cardClosing,
      signature: cardSignatureLabel,
      density: messageDensity,
    })
    if (!insideUrl) {
      setAdminPrintNotice('Unable to prepare the print inside file.')
      return
    }
    setAdminPrintFiles((current) => (current ? { ...current, insideUrl } : current))
    await saveImageToDevice(insideUrl, printInsideDownloadName, 'Print inside')
  }

  const updatePrintAddressField = (
    which: 'ship-to' | 'mail-from' | 'account',
    field: keyof MailingAddress,
    value: string,
  ) => {
    const setter =
      which === 'ship-to'
        ? setPrintShipTo
        : which === 'mail-from'
          ? setPrintMailFrom
          : setAccountProfileMailing
    setter((current) => ({
      ...current,
      [field]: field === 'state' ? value.toUpperCase() : field === 'country' ? 'US' : value,
    }))
    if (which === 'account') {
      setAccountProfileNotice('')
    } else {
      setPrintOrderNotice('')
    }
  }

  const resolveKnownShopperEmail = () =>
    formatEmailAddress(accountSession?.copyEmail || senderCopyEmail || printShopperEmail || '')

  const resolveSavedMailingAddress = (): MailingAddress | null => {
    const fromSession = accountSession?.mailingAddress
    if (fromSession && !isMailingAddressBlank(fromSession)) {
      return fromSession
    }
    const fromHistory = accountHistory?.account?.mailingAddress
    const normalized = normalizeResumeMailingAddress(fromHistory, emptyMailingAddress())
    return isMailingAddressBlank(normalized) ? null : normalized
  }

  const requireInsideViewed = (showNotice: (message: string) => void) => {
    if (hasViewedInside || step === 'inside') {
      return true
    }
    setStep('inside')
    showNotice('Take a quick look inside first, then tap again to continue.')
    previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return false
  }

  const openPrintOrder = () => {
    if (!requireInsideViewed((message) => {
      setPrintOrderNotice(message)
      setDeliveryNotice(message)
    })) {
      return
    }
    const knownEmail = resolveKnownShopperEmail()
    if (knownEmail) {
      setPrintShopperEmail(knownEmail)
    }
    applySavedMailingAddressToPrint(resolveSavedMailingAddress())
    const cardRecipientName = details.recipientName.trim()
    if (cardRecipientName) {
      setPrintShipTo((current) => (current.name.trim() ? current : { ...current, name: cardRecipientName }))
    }
    setPrintOrderStep('ship-to')
    setPrintOrderNotice('')
    setShowAnotherSend(false)
    focusFieldAfterRender(firstEmptyField('.print-order-panel'))
    window.setTimeout(() => {
      document.querySelector('.print-order-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  const offerAnotherSend = () => {
    if (showAnotherSend && printOrderStep === 'closed') {
      return
    }
    setPrintOrderStep('closed')
    setPrintOrderNotice('')
    if (creditsRef.current >= sendCreditCostSingle) {
      setShowAnotherSend(true)
      setDeliveryNotice('')
      focusFieldAfterRender('.delivery-recipient-field input')
      return
    }
    setShowAnotherSend(false)
    void buyCreditPack(creditPacks[0])
  }

  const offerPrintedCard = () => {
    if (printOrderStep !== 'closed') {
      return
    }
    if (creditsRef.current >= printCardCreditCost) {
      openPrintOrder()
      return
    }
    void buyCreditPack(creditPacks[0])
  }

  const renderSendAccountGate = () => {
    if (accountSession || !sendAuthOpen) return null
    return (
      <div className="account-gate">
        <span className="field-title">{signingInWithEmail ? 'Confirm your email to send' : 'Confirm your number to send'}</span>
        {!accountCodeSentTo && (
          <p className="field-help">
            {signingInWithEmail
              ? 'We’ll email you a code. No password. This registers you, and it’s how you come back.'
              : 'We’ll text a code to a US or Canadian mobile number. No password. This registers you, and it’s how you come back.'}
          </p>
        )}
        {accountCodeSentTo ? (
          <>
            <p className="field-help">
              {signingInWithEmail ? 'We emailed a code to' : 'We texted a code to'} <strong>{accountCodeSentTo}</strong>.
            </p>
            <label>
              {signingInWithEmail ? 'Email code' : 'Text code'}
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={accountCode}
                onChange={(event) => setAccountCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code"
              />
            </label>
            {(isVerifyingAccountCode || accountCodeReady) && (
              <button
                className="primary-button"
                type="button"
                disabled={isVerifyingAccountCode}
                aria-busy={isVerifyingAccountCode}
                onClick={() => void verifyAccountCode()}
              >
                {isVerifyingAccountCode ? 'Checking...' : 'Confirm and send'}
              </button>
            )}
            <p className="account-gate-links">
              <button
                className="text-action-link"
                type="button"
                disabled={isSendingAccountCode}
                aria-busy={isSendingAccountCode}
                onClick={() => void requestAccountCode()}
              >
                {isSendingAccountCode ? 'Sending...' : 'Resend code'}
              </button>
              <span aria-hidden="true">·</span>
              <button
                className="text-action-link"
                type="button"
                onClick={() => {
                  setAccountCodeSentTo('')
                  setAccountCode('')
                  setDeliveryNotice('')
                  setHolidayListNotice('')
                  focusFieldAfterRender(signingInWithEmail ? '.account-gate input[type="email"]' : '.account-gate input[type="tel"]')
                }}
              >
                {signingInWithEmail ? 'Use a different email' : 'Use a different number'}
              </button>
            </p>
          </>
        ) : signingInWithEmail ? (
          <>
            <label>
              Email
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={accountEmail}
                onChange={(event) => {
                  setAccountEmail(event.target.value)
                  if (event.target.value.trim()) trackLanding('confirm_opened')
                }}
                placeholder="you@example.com"
              />
            </label>
            {(isSendingAccountCode || accountEmailReady) && (
              <button
                className="primary-button"
                type="button"
                disabled={isSendingAccountCode}
                aria-busy={isSendingAccountCode}
                onClick={() => void requestAccountCode()}
              >
                {isSendingAccountCode ? 'Sending code...' : 'Email me a code'}
              </button>
            )}
            <p className="account-gate-links">
              <button className="text-action-link" type="button" onClick={() => switchAccountSignIn('phone')}>
                Use a mobile number instead
              </button>
            </p>
          </>
        ) : (
          <>
            <label>
              Mobile number
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={accountPhone}
                onChange={(event) => {
                  setAccountPhone(event.target.value)
                  if (event.target.value.trim()) trackLanding('confirm_opened')
                }}
                placeholder="(925) 555-1234"
              />
            </label>
            {(isSendingAccountCode || accountPhoneReady) && (
              <button
                className="primary-button"
                type="button"
                disabled={isSendingAccountCode}
                aria-busy={isSendingAccountCode}
                onClick={() => void requestAccountCode()}
              >
                {isSendingAccountCode ? 'Sending code...' : 'Text me a code'}
              </button>
            )}
            <p className="account-gate-links">
              <button className="text-action-link" type="button" onClick={() => switchAccountSignIn('email')}>
                Use email instead
              </button>
            </p>
          </>
        )}
      </div>
    )
  }

  const renderAfterSendToggle = () => {
    const sendSelected = showAnotherSend && printOrderStep === 'closed'
    const printSelected = printOrderStep !== 'closed'
    return (
      <div className="after-send-actions is-toggle" role="group" aria-label="After sending">
        <button
          className={sendSelected ? 'primary-button' : 'secondary-button'}
          type="button"
          aria-pressed={sendSelected}
          onClick={offerAnotherSend}
        >
          {credits >= sendCreditCostSingle ? 'Send it to someone else' : 'Send it to someone else · $5'}
        </button>
        <button
          className={printSelected ? 'primary-button' : 'secondary-button'}
          type="button"
          aria-pressed={printSelected}
          onClick={offerPrintedCard}
        >
          Mail a printed card · ${printCardPriceUsd}
        </button>
      </div>
    )
  }

  useEffect(() => {
    if (!openPrintFromLink || !card || !showSendActions) {
      return
    }
    setOpenPrintFromLink(false)
    setPrintOnlyFromLink(true)
    openPrintOrder()
    window.setTimeout(() => {
      document
        .querySelector<HTMLInputElement>('.print-order-panel input[autocomplete="shipping address-line1"]')
        ?.focus({ preventScroll: true })
    }, 700)
  }, [openPrintFromLink, card, showSendActions])

  useEffect(() => {
    if (printOrderStep === 'closed') {
      setPrintOnlyFromLink(false)
    }
  }, [printOrderStep])

  const previewPrintEnvelope = () => {
    if (printOrderStep === 'review') {
      setPrintOrderStep('closed')
      setPrintOrderNotice('')
      return
    }

    applySavedMailingAddressToPrint(resolveSavedMailingAddress())
    const cardRecipientName = details.recipientName.trim()
    if (cardRecipientName) {
      setPrintShipTo((current) => (current.name.trim() ? current : { ...current, name: cardRecipientName }))
    }
    const knownEmail = resolveKnownShopperEmail()
    if (knownEmail) {
      setPrintShopperEmail(knownEmail)
    }
    setPrintOrderStep('review')
    setPrintOrderNotice(
      printShipTo.line1.trim() ? '' : 'Tap Change under the recipient to add their address before ordering.',
    )
    window.setTimeout(() => {
      document.querySelector('.print-order-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  const submitPrintShipTo = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const validated = validateMailingAddress(printShipTo, 'recipient')
    if (!validated.ok) {
      setPrintOrderNotice(validated.message)
      return
    }
    setPrintShipTo(validated.value)
    const knownEmail = resolveKnownShopperEmail()
    if (knownEmail && !printShopperEmail.trim()) {
      setPrintShopperEmail(knownEmail)
    }
    setPrintOrderStep('review')
    setPrintOrderNotice('')
  }

  const submitPrintMailFrom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const validated = validateMailingAddress(printMailFrom, 'mail-from')
    if (!validated.ok) {
      setPrintOrderNotice(validated.message)
      return
    }
    setPrintMailFrom(validated.value)
    setPrintOrderStep('review')
    setPrintOrderNotice('')
  }

  const startKeepsakeCheckout = async () => {
    const shipTo = validateMailingAddress(keepsakeShipTo, 'mailing')
    if (!shipTo.ok) {
      setKeepsakeNotice(shipTo.message)
      return
    }
    const email = keepsakeEmail.trim() ? validateEmailAddress(keepsakeEmail) : null
    if (!email || !email.ok) {
      setKeepsakeNotice(email && !email.ok ? email.message : 'Enter your email so we can send your order confirmation.')
      return
    }
    const cardId = sharedCard?.id
    if (!cardId) {
      setKeepsakeNotice('This card is still loading. Please try again in a moment.')
      return
    }

    setIsStartingKeepsake(true)
    setKeepsakeNotice('')
    try {
      const { coverUrl, insideUrl, coverThumbUrl, insideThumbUrl } = await preparePrintOrderImages(cardId)
      const response = await fetch(apiUrl('/api/recipient-print/checkout'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId,
          shipTo: shipTo.value,
          email: email.value,
          coverImage: coverUrl,
          insideImage: insideUrl,
          coverThumbImage: coverThumbUrl || undefined,
          insideThumbImage: insideThumbUrl || undefined,
        }),
      })
      const data = await getApiJson(response, 'Unable to start checkout.')
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Unable to start checkout.')
      }
      window.location.href = data.url
    } catch (caughtError) {
      setKeepsakeNotice(caughtError instanceof Error ? caughtError.message : 'Unable to start checkout.')
      setIsStartingKeepsake(false)
    }
  }

  const preparePrintOrderImages = async (cardId?: string) => {
    if (!card) {
      throw new Error('Create a card before ordering a print.')
    }

    const loaded = await loadCoverImageForPrint({
      imageUrl: card.imageUrl,
      cardId: cardId || sharedCard?.id,
    })
    let coverUrl = ''
    let coverThumbUrl = ''
    try {
      coverUrl = upscaleImageToDataUrl(loaded.source, PRINT_CARD_WIDTH, PRINT_CARD_HEIGHT, 'image/jpeg', 0.92)
      if (!coverUrl) {
        coverUrl = upscaleImageToDataUrl(loaded.source, PRINT_CARD_WIDTH, PRINT_CARD_HEIGHT, 'image/jpeg', 0.82)
      }
      const thumbScale = Math.min(1, 320 / Math.max(loaded.width, loaded.height))
      const thumbWidth = Math.max(1, Math.round(loaded.width * thumbScale))
      const thumbHeight = Math.max(1, Math.round(loaded.height * thumbScale))
      coverThumbUrl = upscaleImageToDataUrl(loaded.source, thumbWidth, thumbHeight, 'image/jpeg', 0.72)
    } finally {
      loaded.dispose?.()
    }
    if (!coverUrl) {
      throw new Error(
        'Unable to prepare the print cover file. Please keep this page open and try Mail printed card again.',
      )
    }

    const insideUrl = await buildPrintInsideImageUrl({
      greeting: insideGreeting,
      paragraphs: messageParagraphs,
      closing: cardClosing,
      signature: cardSignatureLabel,
      density: messageDensity,
    })
    if (!insideUrl) {
      throw new Error(
        'Unable to prepare the print inside file. Please keep this page open and try Mail printed card again.',
      )
    }

    if (!coverThumbUrl) {
      try {
        coverThumbUrl = await createCoverThumbDataUrl(coverUrl, cardId || sharedCard?.id)
      } catch {
        coverThumbUrl = ''
      }
    }

    let insideThumbUrl = ''
    try {
      const insideImage = await loadImageElement(insideUrl)
      insideThumbUrl = upscaleImageToDataUrl(insideImage, 280, 390)
    } catch {
      insideThumbUrl = ''
    }

    return { coverUrl, insideUrl, coverThumbUrl, insideThumbUrl }
  }

  const confirmPrintOrder = async () => {
    setPrintOrderNotice('')

    const shipTo = validateMailingAddress(printShipTo, 'recipient')
    if (!shipTo.ok) {
      setPrintOrderNotice(shipTo.message)
      setPrintOrderStep('ship-to')
      return
    }

    const mailFrom = validateMailingAddress(printMailFrom, 'mail-from')
    if (!mailFrom.ok) {
      setPrintOrderNotice(mailFrom.message)
      setPrintOrderStep('mail-from')
      return
    }

    const shopperEmail = validateEmailAddress(printShopperEmail)
    if (!shopperEmail.ok) {
      setPrintOrderNotice(
        shopperEmail.message
          .replace(/the recipient email address/i, 'your email address')
          .replace(/Recipient email/i, 'Your email'),
      )
      return
    }

    if (!accountSession?.token) {
      setPrintOrderNotice('Confirm your mobile number before ordering a printed card.')
      return
    }

    if (credits < printCardCreditCost) {
      promptNeedCredits(
        `A printed card is $${printCardPriceUsd} and uses ${printCardCreditCost} credits. You currently have ${credits}. Buy more credits to keep going.`,
        'send',
      )
      setPrintOrderNotice(
        `A printed card is $${printCardPriceUsd} and uses ${printCardCreditCost} credits. You currently have ${credits}.`,
      )
      return
    }

    setIsOrderingPrint(true)
    showActionFeedback('Preparing your printed card…')

    try {
      const shared = await saveCurrentCard()
      const { coverUrl, insideUrl, coverThumbUrl, insideThumbUrl } = await preparePrintOrderImages(shared.id)
      const response = await fetch(apiUrl('/api/order-print-card'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountSession.token}`,
        },
        body: JSON.stringify({
          cardId: shared.id,
          editKey: cardEditKeyFor(shared.id) || undefined,
          mailFrom: mailFrom.value,
          shipTo: shipTo.value,
          shopperEmail: shopperEmail.value,
          coverImage: coverUrl,
          insideImage: insideUrl,
          coverThumbImage: coverThumbUrl || undefined,
          insideThumbImage: insideThumbUrl || undefined,
          saveRecipientPhotos: recipientPhotosToSave(),
        }),
      })
      const data = await getApiJson(response, 'Unable to place the print order.')
      if (!response.ok) {
        if (data.code === 'credits') rememberChargedCredits(data.creditBalance, 0)
        throw new Error(data.error || 'Unable to place the print order.')
      }

      const chargedCredits =
        typeof data.creditCost === 'number' && Number.isFinite(data.creditCost)
          ? data.creditCost
          : printCardCreditCost
      rememberChargedCredits(data.creditBalance, chargedCredits)
      setCreditNotice(
        `Printed card ordered for $${printCardPriceUsd} (${chargedCredits} credits used from your balance).`,
      )
      const orderCode =
        typeof data.orderCode === 'string' && data.orderCode.trim() ? data.orderCode.trim() : ''
      saveAccountSession({
        token: accountSession.token,
        phoneE164: accountSession.phoneE164,
        copyEmail: shopperEmail.value,
        mailingAddress: !isDefaultPrintMailFromAddress(mailFrom.value)
          ? mailFrom.value
          : accountSession.mailingAddress || null,
      })
      setPrintShopperEmail(shopperEmail.value)
      if (!isDefaultPrintMailFromAddress(mailFrom.value)) {
        setAccountProfileMailing(mailFrom.value)
        setAccountHistory((current) =>
          current
            ? {
                ...current,
                account: {
                  ...(current.account || {}),
                  email: shopperEmail.value,
                  mailingAddress: mailFrom.value,
                },
              }
            : current,
        )
      } else if (shopperEmail.value) {
        setAccountProfileEmail(shopperEmail.value)
        setAccountHistory((current) =>
          current
            ? {
                ...current,
                account: {
                  ...(current.account || {}),
                  email: shopperEmail.value,
                },
              }
            : current,
        )
      }
      setHasPrintedCurrentCard(true)
      void loadSavedRecipients()
      flashSentButton('print', '✓ Print order placed')
      setPrintOrderNotice(
        <div className="print-order-success-notice">
          <p>
            Your card will be mailed to:
            <strong className="print-order-success-address">
              {formatMailingAddressLines(shipTo.value)}
            </strong>
          </p>
          {orderCode ? (
            <p>
              Order number: <strong>{orderCode}</strong>
            </p>
          ) : null}
          <p>
            A confirmation was emailed to: <strong>{shopperEmail.value}</strong>
          </p>
        </div>,
      )
      setPrintOrderStep('closed')
      setPrintShipTo(emptyMailingAddress())
      setPrintMailFrom({ ...defaultPrintMailFrom })
    } catch (caughtError) {
      setPrintOrderNotice(getFriendlyErrorMessage(caughtError, 'Unable to place the print order.'))
    } finally {
      setIsOrderingPrint(false)
      clearActionFeedback()
    }
  }

  const renderMailingAddressFields = (
    which: 'ship-to' | 'mail-from' | 'account',
    address: MailingAddress,
    nameLabel: string,
  ) => {
    const compact = which === 'account'
    const labelClass = compact ? 'field-label-hidden' : undefined
    return (
    <div className={`print-address-fields${compact ? ' is-compact' : ''}`}>
      <label>
        <span className={labelClass}>{nameLabel}</span>
        <input
          value={address.name}
          onChange={(event) => updatePrintAddressField(which, 'name', event.target.value)}
          autoComplete={which === 'ship-to' ? 'shipping name' : 'name'}
          placeholder={compact ? nameLabel : 'Full name'}
        />
      </label>
      <label>
        <span className={labelClass}>Address line 1</span>
        <input
          value={address.line1}
          onChange={(event) => updatePrintAddressField(which, 'line1', event.target.value)}
          autoComplete={which === 'ship-to' ? 'shipping address-line1' : 'street-address'}
          placeholder={compact ? 'Address line 1' : 'Street address'}
        />
      </label>
      <label>
        <span className={labelClass}>
          Address line 2 <span className="field-optional">(optional)</span>
        </span>
        <input
          value={address.line2}
          onChange={(event) => updatePrintAddressField(which, 'line2', event.target.value)}
          autoComplete={which === 'ship-to' ? 'shipping address-line2' : 'address-line2'}
          placeholder={compact ? 'Address line 2 (optional)' : 'Apt, suite, unit'}
        />
      </label>
      <div className="print-address-city-row">
        <label>
          <span className={labelClass}>City</span>
          <input
            value={address.city}
            onChange={(event) => updatePrintAddressField(which, 'city', event.target.value)}
            autoComplete={which === 'ship-to' ? 'shipping address-level2' : 'address-level2'}
            placeholder={compact ? 'City' : undefined}
          />
        </label>
        <label>
          <span className={labelClass}>State</span>
          <select
            className={compact && !address.state ? 'is-placeholder' : undefined}
            value={address.state}
            onChange={(event) => updatePrintAddressField(which, 'state', event.target.value)}
            autoComplete={which === 'ship-to' ? 'shipping address-level1' : 'address-level1'}
          >
            <option value="">{compact ? 'State' : 'Select'}</option>
            {usStateOptions.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={labelClass}>ZIP</span>
          <input
            value={address.zip}
            onChange={(event) => updatePrintAddressField(which, 'zip', event.target.value)}
            autoComplete={which === 'ship-to' ? 'shipping postal-code' : 'postal-code'}
            inputMode="numeric"
            placeholder={compact ? 'ZIP' : '94526'}
          />
        </label>
      </div>
      {!compact && (
        <label>
          Country
          <input value="United States" disabled readOnly />
        </label>
      )}
    </div>
    )
  }

  const acceptEditorChanges = () => {
    setShowEditor(false)
    setShowPolishDialog(false)
    setEditorHasChanges(false)
    setHasAcceptedRevision(true)
  }

  // Browser Back steps back through Card Genie screens instead of leaving the site.
  const navKey = isRecipientView
    ? showKeepsakeForm
      ? 'keepsake'
      : 'base'
    : [
        adminView
          ? `admin:${adminView}${adminView === 'shoppers' && selectedShopperId ? `:${selectedShopperId}` : ''}`
          : showAccountPage
            ? 'account'
            : '',
        printOrderStep !== 'closed' ? `print:${printOrderStep}` : '',
        showEditor ? 'editor' : '',
        showCreditMenu ? 'credits' : '',
        showCreditDetails ? 'credit-info' : '',
      ]
        .filter(Boolean)
        .join('|') || 'base'
  const hasWorkToProtect =
    !isRecipientView &&
    (Boolean(card) ||
      (Object.keys(initialDetails) as Array<keyof CardDetails>).some(
        (field) => details[field].trim() !== initialDetails[field].trim(),
      ))

  const applyNavKey = (key: string) => {
    const parts = key.split('|')
    const overlay = parts.find((part) => part === 'account' || part.startsWith('admin:')) || ''
    const targetPrintStep = (parts.find((part) => part.startsWith('print:'))?.slice(6) || 'closed') as PrintOrderStep
    const targetEditor = parts.includes('editor')

    if (isRecipientView) {
      setShowKeepsakeForm(parts.includes('keepsake'))
      return
    }
    setShowCreditMenu(parts.includes('credits'))
    setShowCreditDetails(parts.includes('credit-info'))

    if (!overlay) {
      setShowAccountPage(false)
      setAdminView(null)
    } else if (overlay === 'account') {
      if (!showAccountPage || adminView) {
        void openAccountPage()
      }
    } else {
      const [, view, shopperId = ''] = overlay.split(':')
      if (view !== adminView) {
        setShowAccountPage(false)
        setAdminView(view as NonNullable<typeof adminView>)
      }
      if (view === 'shoppers' && !shopperId && selectedShopperId) {
        closeShopperHistory()
      } else if (view === 'shoppers' && shopperId && shopperId !== selectedShopperId) {
        void openShopperHistory(shopperId)
      }
    }

    if (targetPrintStep !== printOrderStep) {
      setPrintOrderStep(targetPrintStep)
      setPrintOrderNotice('')
    }
    if (!targetEditor && showEditor) {
      if (editorHasChanges) {
        acceptEditorChanges()
      } else {
        setShowEditor(false)
        setShowPolishDialog(false)
      }
    } else if (targetEditor && !showEditor && card) {
      openEditor()
    }
  }

  const navStackRef = useRef<string[]>([])
  const navIndexRef = useRef(0)
  const navArmedRef = useRef(false)
  const navInteractedRef = useRef(false)
  const navIgnorePopsRef = useRef(0)
  const navLeaveHintTimerRef = useRef<number | null>(null)
  const navLoadIdRef = useRef(Math.random().toString(36).slice(2))
  const [showNavLeaveHint, setShowNavLeaveHint] = useState(false)
  const navStateRef = useRef({ navKey, hasWorkToProtect, applyNavKey, isRecipientView })
  navStateRef.current = { navKey, hasWorkToProtect, applyNavKey, isRecipientView }

  const syncNavHistory = () => {
    const { navKey: key, hasWorkToProtect: hasWork } = navStateRef.current
    if (!navArmedRef.current) {
      if (!navInteractedRef.current || (!hasWork && key === 'base')) {
        return
      }
      navArmedRef.current = true
      navStackRef.current = ['', key]
      navIndexRef.current = 1
      window.history.pushState(
        { ...(window.history.state || {}), cardGenieNav: 1, cardGenieLoad: navLoadIdRef.current },
        '',
      )
      return
    }
    const stack = navStackRef.current
    const index = navIndexRef.current
    if (stack[index] === key) {
      return
    }
    const earlier = stack.lastIndexOf(key, index - 1)
    if (earlier >= 1) {
      navIgnorePopsRef.current += 1
      navIndexRef.current = earlier
      window.history.go(earlier - index)
      return
    }
    navStackRef.current = [...stack.slice(0, index + 1), key]
    navIndexRef.current = index + 1
    window.history.pushState(
      { ...(window.history.state || {}), cardGenieNav: index + 1, cardGenieLoad: navLoadIdRef.current },
      '',
    )
  }

  useEffect(() => {
    syncNavHistory()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navKey, hasWorkToProtect, isRecipientView])

  useEffect(() => {
    const markInteraction = () => {
      if (!navInteractedRef.current) {
        navInteractedRef.current = true
        syncNavHistory()
      }
    }
    const handlePopState = (event: PopStateEvent) => {
      if (navIgnorePopsRef.current > 0) {
        navIgnorePopsRef.current -= 1
        return
      }
      if (!navArmedRef.current) {
        return
      }
      const popped = event.state as { cardGenieNav?: number; cardGenieLoad?: string } | null
      const target =
        popped?.cardGenieLoad === navLoadIdRef.current && navStackRef.current[Number(popped.cardGenieNav)] !== undefined
          ? Number(popped.cardGenieNav)
          : 0
      if (target <= 0) {
        navArmedRef.current = false
        navInteractedRef.current = false
        navStackRef.current = []
        navIndexRef.current = 0
        navStateRef.current.applyNavKey('base')
        if (navStateRef.current.isRecipientView) {
          return
        }
        setShowNavLeaveHint(true)
        if (navLeaveHintTimerRef.current) {
          window.clearTimeout(navLeaveHintTimerRef.current)
        }
        navLeaveHintTimerRef.current = window.setTimeout(() => setShowNavLeaveHint(false), 4000)
        return
      }
      navIndexRef.current = target
      navStateRef.current.applyNavKey(navStackRef.current[target] || 'base')
    }
    document.addEventListener('pointerdown', markInteraction, true)
    document.addEventListener('keydown', markInteraction, true)
    window.addEventListener('popstate', handlePopState)
    return () => {
      document.removeEventListener('pointerdown', markInteraction, true)
      document.removeEventListener('keydown', markInteraction, true)
      window.removeEventListener('popstate', handlePopState)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecipientView])

  useEffect(() => {
    if (!isGenerating && !isDelivering) {
      return
    }
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [isGenerating, isDelivering])

  const scrollToCardPreview = () => {
    window.setTimeout(() => {
      previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  const openCreditPurchase = () => {
    setShowCreditMenu(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Break after the first sentence so the last few words are not left alone on the next line. */
  const formatCreditNeedMessage = (message: string) => {
    const match = message.trim().match(/^(.+?[.!?])\s+(.+)$/)
    if (!match) {
      return message
    }
    return `${match[1]}\n${match[2]}`
  }

  const promptNeedCredits = (message: string, where: 'send' | 'refine' = 'refine') => {
    const formatted = formatCreditNeedMessage(message)
    setCreditNotice(formatted)
    if (where === 'send') {
      setDeliveryNotice(formatted)
      setSendCreditOffer(true)
    } else {
      setRefinementNotice(formatted)
    }
  }

  const sendCreditOfferCopy = (cost: number) => {
    const have = Math.max(0, creditsRef.current)
    const left = have + creditPacks[0].credits - cost
    return {
      need: `Sending this card uses ${cost} credits. You have ${have} ${have === 1 ? 'credit' : 'credits'}.`,
      pack: `10 credits for $5. After this send you will have ${left} left.`,
    }
  }

  const confirmCreditKeepsSend = (cost: number, setNotice: (message: string) => void) => {
    if (!card || hasSentCurrentCard || creditsRef.current - cost >= sendCreditCostSingle) return true
    if (creditSpendConfirmedRef.current) {
      creditSpendConfirmedRef.current = false
      return true
    }
    creditSpendConfirmedRef.current = true
    const left = Math.max(0, creditsRef.current - cost)
    setNotice(
      `This uses ${cost} credit. Sending this card uses 3, and you would have ${left} left. Tap again to use the credit.`,
    )
    return false
  }

  const renderCreditNeedNotice = (message: string) => (
    <div className="delivery-notice credit-need-notice">
      <span>{formatCreditNeedMessage(message)}</span>
      <button className="secondary-button" type="button" onClick={openCreditPurchase}>
        Buy more credits
      </button>
    </div>
  )

  const renderCreditsLeft = () => (
    <p className="credits-left-hint">Credits left: {credits}</p>
  )

  const dismissFeedbackPrompt = () => {
    // Session-only hide — do not permanently lock people out of sharing feedback.
    setFeedbackDismissed(true)
    setFeedbackSubmitted(false)
    setShowFeedbackForm(false)
    setFeedbackNotice('')
  }

  const cancelFeedbackForm = () => {
    setShowFeedbackForm(false)
    setFeedbackNotice('')
  }

  const openFeedbackForm = (source: FeedbackSource, focusComment = true) => {
    setFeedbackDismissed(false)
    setFeedbackSubmitted(false)
    setFeedbackSource(source)
    setShowFeedbackForm(true)
    setFeedbackNotice('')
    if (focusComment) {
      focusFieldAfterRender('.feedback-form textarea')
    }
  }

  const submitFeedback = async () => {
    const comment = feedbackComment.trim()
    if (feedbackRating === null) {
      setFeedbackNotice('Please choose a star rating.')
      return
    }
    if (comment.length < feedbackCommentMinLength) {
      setFeedbackNotice(`Write at least ${feedbackCommentMinLength} characters.`)
      return
    }
    if (comment.length > feedbackCommentMaxLength) {
      setFeedbackNotice(`Keep your review under ${feedbackCommentMaxLength} characters.`)
      return
    }

    setIsSubmittingFeedback(true)
    setFeedbackNotice('')

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      }
      if (accountSession?.token) {
        headers.Authorization = `Bearer ${accountSession.token}`
      }

      const response = await fetch(apiUrl('/api/testimonials'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: feedbackName.trim() || undefined,
          rating: feedbackRating,
          comment,
          source: feedbackSource,
        }),
      })
      const data = await getApiJson(response, 'Unable to save your review right now.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to save your review right now.')
      }

      setFeedbackSubmitted(true)
      setShowFeedbackForm(false)
      setFeedbackComment('')
      setFeedbackName('')
      setFeedbackRating(null)
      setFeedbackNotice(data.message || 'Thanks for your review — that means a lot.')
      try {
        window.localStorage.setItem(feedbackDismissStorageKey, '1')
      } catch {
        // Ignore storage failures.
      }
      setFeedbackDismissed(true)
    } catch (caughtError) {
      setFeedbackNotice(getFriendlyErrorMessage(caughtError, 'Unable to save your review right now.'))
    } finally {
      setIsSubmittingFeedback(false)
    }
  }

  const renderFeedbackPrompt = (source: FeedbackSource) => {
    if (feedbackSubmitted) {
      if (source !== feedbackSource) {
        return null
      }
      return (
        <div className="feedback-prompt">
          <p>{feedbackNotice || 'Thanks for your review — that means a lot.'}</p>
          <button className="text-action-link" type="button" onClick={dismissFeedbackPrompt}>
            Close
          </button>
        </div>
      )
    }

    // After a soft dismiss, keep a quiet re-entry on My account only.
    if (feedbackDismissed && !showFeedbackForm) {
      if (source !== 'account') {
        return null
      }
      return (
        <div className="feedback-prompt">
          <button className="text-action-link" type="button" onClick={() => openFeedbackForm('account')}>
            Leave a review
          </button>
        </div>
      )
    }

    if (!showFeedbackForm || feedbackSource !== source) {
      return (
        <div className="feedback-prompt">
          <p>Please share your feedback.</p>
          <div className="feedback-actions">
            <button className="secondary-button" type="button" onClick={() => openFeedbackForm(source)}>
              Leave a review
            </button>
            <button className="text-action-link" type="button" onClick={dismissFeedbackPrompt}>
              Not now
            </button>
          </div>
        </div>
      )
    }

    return (
      <div className="feedback-prompt feedback-form">
        <p>Please share your feedback.</p>
        <p className="feedback-public-note">Approved reviews may be shown on Card Genie with your first name and last initial.</p>
        <label>
          Name <span className="field-optional">(optional)</span>
          <input
            value={feedbackName}
            onChange={(event) => setFeedbackName(event.target.value)}
            placeholder="Your name"
            maxLength={80}
            autoComplete="name"
          />
        </label>
        <fieldset className="feedback-rating">
          <legend>Stars</legend>
          <div className="feedback-stars" role="group" aria-label="Star rating">
            {[1, 2, 3, 4, 5].map((value) => {
              const selected = feedbackRating !== null && value <= feedbackRating
              return (
                <button
                  key={value}
                  className={`feedback-star${selected ? ' is-selected' : ''}`}
                  type="button"
                  aria-label={`${value} star${value === 1 ? '' : 's'}`}
                  aria-pressed={feedbackRating === value}
                  onClick={() => setFeedbackRating(value)}
                >
                  ★
                </button>
              )
            })}
          </div>
        </fieldset>
        <label>
          Your review
          <textarea
            value={feedbackComment}
            onChange={(event) => setFeedbackComment(event.target.value.slice(0, feedbackCommentMaxLength))}
            placeholder="What worked well? What could be better?"
            rows={3}
            minLength={feedbackCommentMinLength}
            maxLength={feedbackCommentMaxLength}
          />
          <small>
            {feedbackComment.length}/{feedbackCommentMaxLength}
            <span className="feedback-length-note">At least {feedbackCommentMinLength} characters.</span>
          </small>
        </label>
        {feedbackNotice && <div className="field-notice">{feedbackNotice}</div>}
        <div className="feedback-actions">
          <button
            className="primary-button"
            type="button"
            disabled={isSubmittingFeedback}
            aria-busy={isSubmittingFeedback}
            onClick={() => void submitFeedback()}
          >
            {isSubmittingFeedback ? 'Sending...' : 'Send review'}
          </button>
          <button className="text-action-link" type="button" onClick={cancelFeedbackForm}>
            Cancel
          </button>
        </div>
      </div>
    )
  }

  const refineImage = async () => {
    if (!card) {
      return
    }

    setError('')
    setRefinementNotice('')

    if (!hasEnoughCreditsForCover) {
      promptNeedCredits(
        `You need ${coverRevisionCost} credit to ${coverRefinementMode === 'revise' ? 'revise' : 'create'} the cover. You currently have ${credits}. Buy more credits to keep going.`,
      )
      return
    }

    if (!confirmCreditKeepsSend(coverRevisionCost, setRefinementNotice)) {
      return
    }

    setIsRefiningImage(true)
    showActionFeedback(
      coverRefinementMode === 'revise' ? 'Updating cover…' : 'Creating a new cover…',
    )

    try {
      let reviseCardId = sharedCard?.id
      let currentImageUrl: string | undefined

      if (coverRefinementMode === 'revise') {
        try {
          currentImageUrl = await prepareCoverJpegForApi(card.imageUrl, sharedCard?.id)
        } catch {
          currentImageUrl = undefined
        }

        if (!reviseCardId) {
          try {
            const shared = await saveCurrentCard()
            reviseCardId = shared.id
          } catch {
            // Continue with the compressed cover alone if save fails.
          }
        }

        if (!currentImageUrl && !reviseCardId) {
          throw new Error('Unable to prepare the current cover for editing. Please try again.')
        }
      }

      const response = await fetch(apiUrl('/api/refine-image'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accountSession?.token ? { Authorization: `Bearer ${accountSession.token}` } : {}),
        },
        body: JSON.stringify({
          details,
          ...(card.coverDetails ? { previousDetails: card.coverDetails } : {}),
          refinement: imageRefinement,
          imageMode: coverRefinementMode,
          ...(coverRefinementMode === 'revise'
            ? {
                ...(currentImageUrl ? { currentImageUrl } : {}),
                ...(reviseCardId ? { cardId: reviseCardId, editKey: cardEditKeyFor(reviseCardId) || undefined } : {}),
              }
            : {}),
          referenceImages: referenceImagePayload,
        }),
      })

      const data = await getApiJson(response, 'Unable to refine the cover image.')

      if (!response.ok) {
        if (data.code === 'credits') rememberChargedCredits(data.creditBalance, 0)
        throw new Error(data.error || 'Unable to refine the cover image.')
      }

      if (!data.imageUrl) {
        throw new Error('Unable to refine the cover image.')
      }

      setCard((current) => (current ? { ...current, imageUrl: data.imageUrl, coverDetails: { ...details } } : current))
      setEditorTab('front')
      if (typeof data.cardId === 'string' && data.cardId.trim()) {
        const nextCardId = data.cardId.trim()
        setSharedCard((current) => {
          if (current?.id === nextCardId) {
            return current
          }
          if (!card) {
            return current
          }
          const shareUrl = isLocalApiDev
            ? localShareUrl(nextCardId)
            : apiUrl(`/c/${encodeURIComponent(nextCardId)}`)
          return {
            id: nextCardId,
            shareUrl,
            details,
            card: { ...card, imageUrl: data.imageUrl },
            greeting: insideGreeting || undefined,
            signature: cardSignatureLabel || undefined,
          }
        })
      }
      setHasSentCurrentCard(false)
      setHasPrintedCurrentCard(false)
      setImageRefinement('')
      setStep('front')
      setEditorHasChanges(true)
      rememberChargedCredits(data.creditBalance, coverRevisionCost)
      setCreditNotice(`${coverRevisionCost} credit used to ${coverRefinementMode === 'revise' ? 'revise' : 'create'} the cover.`)
      scrollToCardPreview()
    } catch (caughtError) {
      setError(getFriendlyErrorMessage(caughtError, 'Unable to refine the cover image.'))
      setCreditNotice('Your credits are still in your account.')
    } finally {
      setIsRefiningImage(false)
      clearActionFeedback()
    }
  }

  const refineCopy = async (refinementOverride?: string) => {
    if (!card) {
      return
    }

    const refinement = (refinementOverride ?? copyRefinement).trim()
    if (!refinement) {
      return
    }

    setError('')
    setRefinementNotice('')

    if (!hasEnoughCreditsForAiCopy) {
      promptNeedCredits(
        `You need ${aiCopyCost} credit for an AI rewrite. You currently have ${credits}. Editing the message yourself is free.`,
      )
      return
    }

    if (!confirmCreditKeepsSend(aiCopyCost, setRefinementNotice)) {
      return
    }

    setIsRefiningCopy(true)
    showActionFeedback('Rewriting inside…')

    try {
      const response = await fetch(apiUrl('/api/refine-copy'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accountSession?.token ? { Authorization: `Bearer ${accountSession.token}` } : {}),
        },
        body: JSON.stringify({
          details,
          refinement,
          currentMessage: cardMessage,
          currentClosing: cardClosing,
          referenceImages: referenceImagePayload,
        }),
      })

      const data = await getApiJson(response, 'Unable to refine the inside message.')

      if (!response.ok) {
        if (data.code === 'credits') rememberChargedCredits(data.creditBalance, 0)
        throw new Error(data.error || 'Unable to refine the inside message.')
      }

      if (!data.message) {
        throw new Error('Unable to refine the inside message.')
      }

      const copy = normalizeCardCopy(data.message, data.closing, senderLabel)
      setCard((current) =>
        current
          ? {
              ...current,
              message: copy.message,
              closing: copy.closing,
              messageVariants:
                current.messageVariants && current.selectedLength
                  ? {
                      ...current.messageVariants,
                      [current.selectedLength]: copy.message,
                    }
                  : current.messageVariants,
              messageDetails: { ...details },
            }
          : current,
      )
      setCopyRefinement('')
      setShowPolishDialog(false)
      setEditorTab('inside')
      setStep('inside')
      setEditorHasChanges(true)
      rememberChargedCredits(data.creditBalance, aiCopyCost)
      setCreditNotice(`${aiCopyCost} credit used for the AI rewrite. Editing the message yourself is free.`)
      scrollToCardPreview()
    } catch (caughtError) {
      setError(getFriendlyErrorMessage(caughtError, 'Unable to refine the inside message.'))
      setCreditNotice('Your credits are still in your account.')
    } finally {
      setIsRefiningCopy(false)
      clearActionFeedback()
    }
  }

  const buildCurrentCardPayload = (coverImageUrl?: string) => {
    if (!card) {
      throw new Error('Create a card before delivering it.')
    }

    return {
      details,
      card: {
        imageUrl: coverImageUrl || card.imageUrl,
        message: cardMessage,
        closing: cardClosing,
        messageVariants: card.messageVariants,
        selectedLength: card.selectedLength,
      },
      greeting: insideGreeting,
      signature: cardSignatureLabel,
    }
  }

  const coverAnimationRequest = async (cardId: string, method: 'GET' | 'POST', suffix = '') => {
    const response = await fetch(apiUrl(`/api/cards/${encodeURIComponent(cardId)}/animate${suffix}`), {
      method,
      headers: { Authorization: `Bearer ${accountSession?.token || ''}` },
    })
    const data = await getApiJson(response, 'The cover animation is unavailable right now.')
    if (!response.ok) {
      throw new Error(data.error || 'The cover animation is unavailable right now.')
    }
    return data as { status: string; coverVideoUrl?: string; creditBalance?: number; error?: string }
  }

  const applyCoverAnimationResult = (data: { status: string; coverVideoUrl?: string; error?: string; creditBalance?: number }) => {
    if (typeof data.creditBalance === 'number') rememberCredits(data.creditBalance)
    if (data.status === 'pending') {
      setCoverAnimation({ status: 'pending', notice: '' })
      return
    }
    setSharedCard((current) => (current ? { ...current, coverVideoUrl: data.coverVideoUrl } : current))
    if (data.status === 'failed') {
      setAnimatedCoverImageUrl(null)
      setCoverAnimation({ status: 'idle', notice: data.error || 'The animation could not be made. Your credits were refunded.' })
      return
    }
    setCoverAnimation({ status: 'idle', notice: data.status === 'ready' ? 'Your animated cover is ready.' : '' })
  }

  const startCoverAnimation = async () => {
    if (!card || !isAdmin || coverAnimation.status !== 'idle') return
    if (credits < coverAnimationCreditCost) {
      setCoverAnimation({ status: 'idle', notice: `You need ${coverAnimationCreditCost} credits to animate the cover.` })
      return
    }
    setCoverAnimation({ status: 'starting', notice: '' })
    try {
      const target = sharedCard ?? (await saveCurrentCard())
      const data = await coverAnimationRequest(target.id, 'POST')
      setAnimatedCoverImageUrl(card.imageUrl)
      setStep('front')
      applyCoverAnimationResult(data)
    } catch (caughtError) {
      setCoverAnimation({ status: 'idle', notice: getFriendlyErrorMessage(caughtError, 'The cover animation could not start.') })
    }
  }

  const removeCoverAnimation = async () => {
    if (!sharedCard?.id || coverAnimation.status !== 'idle') return
    setCoverAnimation({ status: 'removing', notice: '' })
    try {
      await coverAnimationRequest(sharedCard.id, 'POST', '/remove')
      setSharedCard((current) => (current ? { ...current, coverVideoUrl: undefined } : current))
      setAnimatedCoverImageUrl(null)
      setCoverAnimation({ status: 'idle', notice: 'Animation removed. The card will be sent with the still cover.' })
    } catch (caughtError) {
      setCoverAnimation({ status: 'idle', notice: getFriendlyErrorMessage(caughtError, 'Unable to remove the animation.') })
    }
  }

  useEffect(() => {
    if (coverAnimation.status !== 'pending' || !sharedCard?.id || !accountSession?.token) return
    const cardId = sharedCard.id
    const timer = window.setInterval(() => {
      coverAnimationRequest(cardId, 'GET')
        .then(applyCoverAnimationResult)
        .catch(() => {})
    }, 8000)
    return () => window.clearInterval(timer)
  }, [coverAnimation.status, sharedCard?.id, accountSession?.token])

  const saveCurrentCard = async ({ replacesCardId }: { replacesCardId?: string } = {}) => {
    let coverThumb = ''
    let storedCover = card!.imageUrl
    try {
      storedCover = await prepareCoverJpegForApi(card!.imageUrl, sharedCard?.id)
    } catch {
      storedCover = card!.imageUrl
    }
    try {
      coverThumb = await createCoverThumbDataUrl(storedCover, sharedCard?.id)
    } catch {
      coverThumb = ''
    }

    const response = await fetch(apiUrl('/api/cards'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accountSession?.token ? { Authorization: `Bearer ${accountSession.token}` } : {}),
      },
      body: JSON.stringify({
        ...buildCurrentCardPayload(storedCover),
        ...(sharedCard?.id ? { cardId: sharedCard.id, editKey: cardEditKeyFor(sharedCard.id) || undefined } : {}),
        ...(replacesCardId ? { replacesCardId } : {}),
        ...(coverThumb ? { coverThumb } : {}),
        ...(isCoverStillAnimated ? { keepCoverVideo: true } : {}),
        analytics: {
          attribution: readTrafficAttribution(),
          photoCount: Math.max(referencePhotos.length, lastGeneratePhotoCountRef.current),
          photoUsed: Math.max(referencePhotos.length, lastGeneratePhotoCountRef.current) > 0,
        },
      }),
    })
    const data = await getApiJson(response, 'Unable to save the card for delivery.')

    if (!response.ok) {
      throw new Error(data.error || 'Unable to save the card for delivery.')
    }

    const { editKey: issuedEditKey, ...shared } = data as SharedCard & { editKey?: string }
    if (issuedEditKey && shared.id) {
      rememberCardEditKey(shared.id, issuedEditKey)
    }
    const normalized: SharedCard = isLocalApiDev
      ? { ...shared, shareUrl: localShareUrl(shared.id) }
      : shared
    setSharedCard(normalized)
    return normalized
  }

  useEffect(() => {
    if (!pendingCreatedSaveRef.current || !card || sharedCard || !accountSession?.token || isRecipientView) {
      return
    }
    pendingCreatedSaveRef.current = false
    const replacesCardId = replaceCreatedCardIdRef.current
    replaceCreatedCardIdRef.current = ''
    void saveCurrentCard({ replacesCardId })
      .then(() => loadSavedRecipients())
      .catch((saveError) => {
        console.error('Unable to save the new card to the account.', saveError)
      })
    // saveCurrentCard reads the latest card state; only a newly generated card should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, sharedCard, accountSession?.token, isRecipientView])

  const openAccountCard = async (cardId: string) => {
    if (!accountSession?.token || openingAccountCardId) {
      return
    }
    const hasCurrentWork =
      Boolean(card) ||
      referencePhotos.length > 0 ||
      (Object.keys(initialDetails) as Array<keyof CardDetails>).some(
        (field) => details[field].trim() !== initialDetails[field].trim(),
      )
    if (
      hasCurrentWork &&
      !window.confirm(
        'Open this card? The information currently in your card fields will be replaced and can’t be recovered.',
      )
    ) {
      return
    }
    setOpeningAccountCardId(cardId)
    setAccountHistoryError('')
    try {
      const response = await fetch(apiUrl(`/api/account/cards/${encodeURIComponent(cardId)}`), {
        headers: { Authorization: `Bearer ${accountSession.token}` },
      })
      const data = await getApiJson(response, 'Unable to open that card.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to open that card.')
      }
      const shared = data as SharedCard & {
        editor?: {
          details?: Partial<CardDetails>
          messageVariants?: MessageVariants
          selectedLength?: MessageLengthId
        } | null
      }
      const nextDetails: CardDetails = {
        ...initialDetails,
        ...Object.fromEntries(Object.entries(shared.details || {}).filter(([, value]) => typeof value === 'string')),
        ...Object.fromEntries(
          Object.entries(shared.editor?.details || {}).filter(([, value]) => typeof value === 'string' && value),
        ),
      }
      const signatureName = shared.signature || nextDetails.senderName || 'Your Name'
      const variants = shared.editor?.messageVariants
      const selectedLength = shared.editor?.selectedLength
      const copy = normalizeCardCopy(shared.card.message, shared.card.closing, signatureName)
      const openedCard: GeneratedCard = {
        imageUrl: shared.card.imageUrl,
        message: copy.message,
        closing: copy.closing,
        messageVariants: variants,
        selectedLength: variants ? selectedLength || 'medium' : undefined,
        coverDetails: { ...nextDetails },
      }
      setDetails(nextDetails)
      setReferencePhotos([])
      setCard(openedCard)
      setSharedCard({ ...shared, card: openedCard })
      setCardGreeting(shared.greeting || null)
      setCardSignature(shared.signature || null)
      setHasSentCurrentCard(false)
      setHasPrintedCurrentCard(false)
      setDeliveryNotice('')
      setPrintOrderStep('closed')
      setPrintOrderNotice('')
      setShowEditor(false)
      setHasViewedFront(true)
      setHasViewedInside(false)
      setStep('front')
      setShowAccountPage(false)
      window.setTimeout(() => {
        previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
    } catch (caughtError) {
      setAccountHistoryError(caughtError instanceof Error ? caughtError.message : 'Unable to open that card.')
    } finally {
      setOpeningAccountCardId('')
    }
  }

  const removeAccountCardRow = async (cardIds: string[]) => {
    if (!accountSession?.token || !cardIds.length) {
      return
    }
    if (!window.confirm('Remove this card from your account history?')) {
      return
    }
    setAccountHistoryError('')
    try {
      const response = await fetch(apiUrl('/api/account/cards/hide'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}` },
        body: JSON.stringify({ cardIds }),
      })
      const data = await getApiJson(response, 'Unable to remove that card.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to remove that card.')
      }
      const removed = new Set(cardIds)
      setAccountHistory((current) =>
        current
          ? {
              ...current,
              cards: (current.cards || []).filter((entry) => !removed.has(entry.id)),
              deliveries: (current.deliveries || []).filter((entry) => !entry.cardId || !removed.has(entry.cardId)),
              printOrders: (current.printOrders || []).filter((entry) => !entry.cardId || !removed.has(entry.cardId)),
              thankYous: (current.thankYous || []).filter((entry) => !removed.has(entry.cardId)),
            }
          : current,
      )
    } catch (caughtError) {
      setAccountHistoryError(caughtError instanceof Error ? caughtError.message : 'Unable to remove that card.')
    }
  }

  const addDeliveryLog = (entry: Omit<DeliveryLog, 'id' | 'createdAt'>) => {
    setDeliveryLogs((current) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        createdAt: new Date().toLocaleString(),
      },
      ...current,
    ])
  }

  const saveAccountSession = (session: {
    token: string
    phoneE164: string
    copyEmail?: string
    preferredName?: string
    mailingAddress?: MailingAddress | null
  }) => {
    accountTokenRef.current = session.token
    setAccountSession(session)
    window.localStorage.setItem(
      accountSessionStorageKey,
      JSON.stringify({
        token: session.token,
        phoneE164: session.phoneE164,
        copyEmail: session.copyEmail,
      }),
    )
    if (session.copyEmail) {
      setSenderCopyEmail((current) => current || session.copyEmail || '')
      setPrintShopperEmail((current) => current || session.copyEmail || '')
    }
    if (typeof session.preferredName === 'string') {
      setAccountPreferredName(session.preferredName.trim())
    }
  }

  const dismissPreferredNamePrompt = (phoneE164: string) => {
    setShowPreferredNamePrompt(false)
    setPreferredNamePromptDraft('')
    try {
      window.localStorage.setItem(preferredNamePromptStorageKey(phoneE164), '1')
    } catch {
      // Ignore storage failures.
    }
  }

  const savePreferredNameFromPrompt = async () => {
    if (!accountSession?.token) {
      return
    }
    const name = preferredNamePromptDraft.trim().replace(/\s+/g, ' ').slice(0, 60)
    if (!name) {
      return
    }

    setIsSavingPreferredNamePrompt(true)
    try {
      const response = await fetch(apiUrl('/api/account/profile'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accountSession.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ preferredName: name }),
      })
      const data = await getApiJson(response, 'Unable to save your name.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to save your name.')
      }
      const savedName = String(data.preferredName || name).trim()
      setAccountPreferredName(savedName)
      setAccountSession((current) => (current ? { ...current, preferredName: savedName } : current))
      dismissPreferredNamePrompt(accountSession.phoneE164)
    } catch (caughtError) {
      setCreditNotice(caughtError instanceof Error ? caughtError.message : 'Unable to save your name.')
    } finally {
      setIsSavingPreferredNamePrompt(false)
    }
  }

  const applySavedMailingAddressToPrint = (address?: MailingAddress | null) => {
    if (!isCompleteMailingAddress(address)) {
      return
    }
    setPrintMailFrom((current) =>
      isDefaultPrintMailFromAddress(current) || !isCompleteMailingAddress(current) ? { ...address } : current,
    )
  }

  const saveAccountProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!accountSession?.token) {
      return
    }

    const emailTrimmed = accountProfileEmail.trim()
    if (emailTrimmed) {
      const validatedEmail = validateEmailAddress(emailTrimmed)
      if (!validatedEmail.ok) {
        setAccountProfileNotice(validatedEmail.message)
        return
      }
    }

    const blankAddress = isMailingAddressBlank(accountProfileMailing)
    const nameOnly =
      !blankAddress &&
      Boolean(accountProfileMailing.name.trim()) &&
      !accountProfileMailing.line1.trim() &&
      !accountProfileMailing.line2.trim() &&
      !accountProfileMailing.city.trim() &&
      !accountProfileMailing.state.trim() &&
      !accountProfileMailing.zip.trim()
    let mailingPayload: MailingAddress | null = null
    if (nameOnly) {
      mailingPayload = {
        ...emptyMailingAddress(),
        name: accountProfileMailing.name.trim(),
      }
    } else if (!blankAddress) {
      const validatedAddress = validateMailingAddress(accountProfileMailing, 'mailing')
      if (!validatedAddress.ok) {
        setAccountProfileNotice(validatedAddress.message)
        return
      }
      mailingPayload = validatedAddress.value
    }

    setIsSavingAccountProfile(true)
    setAccountProfileNotice('')
    try {
      const response = await fetch(apiUrl('/api/account/profile'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accountSession.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: emailTrimmed,
          preferredName: accountPreferredName.trim(),
          mailingAddress: mailingPayload,
        }),
      })
      const data = await getApiJson(response, 'Unable to save your details.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to save your details.')
      }

      const savedEmail = String(data.email || emailTrimmed || '')
      const savedPreferredName = String(data.preferredName || accountPreferredName || '').trim()
      const savedMailing = normalizeResumeMailingAddress(
        data.mailingAddress,
        mailingPayload || emptyMailingAddress(),
      )
      const hasMailing = !isMailingAddressBlank(savedMailing)
      setAccountProfileEmail(savedEmail)
      setAccountPreferredName(savedPreferredName)
      setAccountProfileMailing(hasMailing ? savedMailing : emptyMailingAddress())
      setAccountHistory((current) =>
        current
          ? {
              ...current,
              account: {
                ...(current.account || {}),
                email: savedEmail,
                preferredName: savedPreferredName,
                mailingAddress: hasMailing ? savedMailing : null,
              },
            }
          : current,
      )
      saveAccountSession({
        token: accountSession.token,
        phoneE164: accountSession.phoneE164,
        copyEmail: savedEmail,
        preferredName: savedPreferredName,
        mailingAddress: hasMailing ? savedMailing : null,
      })
      if (savedPreferredName) {
        setShowPreferredNamePrompt(false)
        try {
          window.localStorage.setItem(preferredNamePromptStorageKey(accountSession.phoneE164 || savedEmail), '1')
        } catch {
          // Ignore storage failures.
        }
      }
      if (hasMailing) {
        applySavedMailingAddressToPrint(savedMailing)
      }
      setIsEditingAccountMailing(false)
      setAccountProfileNotice('Saved.')
    } catch (caughtError) {
      setAccountProfileNotice(
        caughtError instanceof Error ? caughtError.message : 'Unable to save your details.',
      )
    } finally {
      setIsSavingAccountProfile(false)
    }
  }

  const switchAccountSignIn = (method: 'phone' | 'email') => {
    setAccountSignInMethod(method)
    setAccountCodeSentTo('')
    setAccountCode('')
    setAccountHistoryError('')
    setDeliveryNotice('')
    focusFieldAfterRender(method === 'email' ? '.account-gate input[type="email"]' : '.account-gate input[type="tel"]')
  }

  const requestAccountCode = async () => {
    const validated = signingInWithEmail ? validateEmailAddress(accountEmail) : validatePhoneNumber(accountPhone)
    if (!validated.ok) {
      const message = signingInWithEmail
        ? validated.message.replace('the recipient email address', 'your email address')
        : validated.message
      if (showAccountPage) {
        setAccountHistoryError(message)
      } else {
        setDeliveryNotice(message)
      }
      return
    }

    const activeField = document.activeElement
    if (!(activeField instanceof HTMLInputElement)) {
      document
        .querySelector<HTMLInputElement>(signingInWithEmail ? '.account-gate input[type="email"]' : '.account-gate input[type="tel"]')
        ?.focus({ preventScroll: true })
    }
    setIsSendingAccountCode(true)
    showActionFeedback('Sending sign-in code…')
    setDeliveryNotice('')
    setAccountHistoryError('')

    try {
      const response = await fetch(apiUrl('/api/auth/otp/start'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(signingInWithEmail ? { email: validated.value } : { phone: validated.value }),
      })
      const data = await getApiJson(response, 'Unable to send a sign-in code.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to send a sign-in code.')
      }
      if (data.token) {
        await completeAccountSignIn(data, validated.value)
        return
      }

      const sentTo = signingInWithEmail
        ? String(data.email || validated.value)
        : formatPhoneNumberDisplay(String(data.phoneE164 || validated.value))
      if (signingInWithEmail) {
        setAccountEmail(sentTo)
      } else {
        setAccountPhone(sentTo)
      }
      const resent = Boolean(accountCodeSentTo)
      setAccountCodeSentTo(sentTo)
      trackLanding('code_requested')
      focusFieldAfterRender('.account-gate input[autocomplete="one-time-code"]')
      const resentMessage = signingInWithEmail ? 'We emailed you a new code.' : 'We texted you a new code.'
      if (showAccountPage) {
        setAccountHistoryError(resent ? resentMessage : '')
      } else if (resent) {
        setDeliveryNotice(resentMessage)
      } else {
        setDeliveryNotice('')
      }
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : 'Unable to send a sign-in code.'
      if (showAccountPage) {
        setAccountHistoryError(message)
      } else {
        setDeliveryNotice(message)
      }
    } finally {
      setIsSendingAccountCode(false)
      clearActionFeedback()
    }
  }

  const verifyAccountCode = async () => {
    const validated = signingInWithEmail ? validateEmailAddress(accountEmail) : validatePhoneNumber(accountPhone)
      if (!validated.ok) {
        const message = signingInWithEmail
          ? validated.message.replace('the recipient email address', 'your email address')
          : validated.message
        if (showAccountPage) {
          setAccountHistoryError(message)
        } else {
          setDeliveryNotice(message)
        }
        return
      }

      if (!/^\d{6}$/.test(accountCode.trim())) {
        const message = signingInWithEmail
          ? 'Enter the 6-digit code from the email.'
          : 'Enter the 6-digit code from the text message.'
        if (showAccountPage) {
          setAccountHistoryError(message)
        } else {
          setDeliveryNotice(message)
        }
        return
      }

      setIsVerifyingAccountCode(true)
      showActionFeedback(signingInWithEmail ? 'Confirming your email…' : 'Confirming your number…')
      setDeliveryNotice('')
      setAccountHistoryError('')

    try {
      const response = await fetch(apiUrl('/api/auth/otp/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          signingInWithEmail
            ? { email: validated.value, code: accountCode.trim() }
            : { phone: validated.value, code: accountCode.trim() },
        ),
      })
      const data = await getApiJson(response, 'Unable to confirm that code.')
      if (!response.ok || !data.token) {
        throw new Error(data.error || 'Unable to confirm that code.')
      }

      await completeAccountSignIn(data, validated.value)
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : 'Unable to confirm that code.'
      if (showAccountPage) {
        setAccountHistoryError(message)
      } else {
        setDeliveryNotice(message)
      }
    } finally {
      setIsVerifyingAccountCode(false)
      clearActionFeedback()
    }
  }

  const completeAccountSignIn = async (data: { [key: string]: unknown }, validatedValue: string) => {
      const token = String(data.token)
      const signingInFromAccount = showAccountPage
      const preferredName = String(data.preferredName || '').trim()
      const signedInPhone = String(data.phoneE164 || (signingInWithEmail ? '' : validatedValue))
      const signedInEmail = String(data.email || (signingInWithEmail ? validatedValue : ''))
      saveAccountSession({
        token,
        phoneE164: signedInPhone.startsWith('email:') ? '' : signedInPhone,
        copyEmail: signedInEmail,
        preferredName,
      })
      setAccountPreferredName(preferredName)
      if (parseCreditBalance(data.creditBalance) !== null) {
        rememberCredits(parseCreditBalance(data.creditBalance) as number)
      }
      setAccountCode('')
      setAccountCodeSentTo('')
      trackLanding('phone_confirmed')
      if (data.isNew === true) {
        trackLanding('account_created')
        trackFunnelConversion('account_created')
        if (readTrafficAttribution()?.channel === 'brem') trackBrem('account_created')
        if (readTrafficAttribution()?.channel === 'reminder') trackReminder('account_created')
      }
      const bonusCredits = Number(data.phoneVerifyBonusCredits) || 0
      const continueList = pendingListSendAfterAuthRef.current
      const continueSend = pendingSendAfterAuthRef.current
      if (continueList) {
        pendingListSendAfterAuthRef.current = false
        setSendAuthOpen(false)
        setHolidayListNotice('')
      } else if (continueSend) {
        pendingSendAfterAuthRef.current = false
        setSendAuthOpen(false)
      }
      const confirmedLabel = signingInWithEmail ? 'Your email is confirmed' : 'Your number is confirmed'
      const registrationMessage =
        data.isNew && bonusCredits > 0
          ? `${confirmedLabel}. We added ${bonusCredits} credits for registering.`
          : String(data.message || `${confirmedLabel}. You can send the card.`)
      if (continueList && !signingInFromAccount) {
        window.setTimeout(() => void sendHolidayList(), 0)
      } else if (continueSend && !signingInFromAccount) {
        setDeliveryNotice('')
        if (data.isNew && bonusCredits > 0) {
          setCreditNotice(
            `+${bonusCredits} credits for confirming your ${signingInWithEmail ? 'email' : 'mobile number'}.`,
          )
        }
        window.setTimeout(() => deliveryFormRef.current?.requestSubmit(), 0)
      } else if (signingInFromAccount) {
        setAccountHistoryError('')
        setCreditNotice(registrationMessage)
        await loadAccountHistory(token)
      } else {
        setDeliveryNotice(registrationMessage)
        if (data.isNew && bonusCredits > 0) {
          setCreditNotice(
            `+${bonusCredits} credits for confirming your ${signingInWithEmail ? 'email' : 'mobile number'}.`,
          )
        }
      }
      if (!preferredName) {
        try {
          const dismissed =
            window.localStorage.getItem(
              preferredNamePromptStorageKey(String(data.phoneE164 || data.email || validatedValue)),
            ) === '1'
          if (!dismissed) {
            setPreferredNamePromptDraft('')
            setShowPreferredNamePrompt(true)
          }
        } catch {
          setPreferredNamePromptDraft('')
          setShowPreferredNamePrompt(true)
        }
      } else {
        setShowPreferredNamePrompt(false)
      }
  }

  const updateDeliveryDestination = (index: number, value: string) => {
    setDeliveryDestinations((current) => current.map((entry, entryIndex) => (entryIndex === index ? value : entry)))
    setDeliveryNotice('')
  }

  const removeDeliveryDestination = (index: number) => {
    setDeliveryDestinations((current) => {
      if (current.length <= 1) {
        return ['']
      }

      return current.filter((_, entryIndex) => entryIndex !== index)
    })
    setDeliveryNotice('')
  }

  const addDeliveryDestination = () => {
    if (deliveryDestinations.length >= maxDeliveryRecipients) {
      setDeliveryNotice(`You can send to up to ${maxDeliveryRecipients} recipients at a time.`)
      return
    }

    const lastEntry = deliveryDestinations[deliveryDestinations.length - 1]?.trim() || ''
    if (lastEntry) {
      if (deliveryMethod === 'email') {
        const validated = validateEmailAddress(lastEntry)
        if (!validated.ok) {
          setDeliveryNotice(validated.message)
          return
        }
        setDeliveryDestinations((current) => [
          ...current.slice(0, -1),
          validated.value,
          '',
        ])
      } else {
        const validated = validatePhoneNumber(lastEntry)
        if (!validated.ok) {
          setDeliveryNotice(validated.message)
          return
        }
        setDeliveryDestinations((current) => [
          ...current.slice(0, -1),
          validated.display,
          '',
        ])
      }
    } else {
      setDeliveryDestinations((current) => [...current, ''])
    }

    setDeliveryNotice('')
  }

  const resetDeliveryDestinations = () => {
    setDeliveryDestinations([''])
  }

  const scheduleCardDelivery = async ({
    destinations,
    senderCopyValue,
    sendCost,
    token,
  }: {
    destinations: string[]
    senderCopyValue: string
    sendCost: number
    token: string
  }) => {
    const sendAt = parseLocalSchedule(scheduleDate, scheduleTime)
    const problem = scheduleTimeProblem(sendAt)
    if (problem || !sendAt) {
      setDeliveryNotice(problem)
      return
    }

    setIsDelivering(true)
    showActionFeedback('Scheduling your card…')
    try {
      const shared = await saveCurrentCard()
      const response = await fetch(apiUrl('/api/scheduled-sends'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          cardId: shared.id,
          editKey: cardEditKeyFor(shared.id) || undefined,
          method: deliveryMethod,
          destinations,
          recipientConsentConfirmed: deliveryMethod === 'text' ? smsConsentConfirmed : undefined,
          senderCopyEmail: senderCopyValue || undefined,
          sendAt: sendAt.toISOString(),
          saveRecipientPhotos: recipientPhotosToSave(),
        }),
      })
      const data = await getApiJson(response, 'Unable to schedule the card.')
      if (!response.ok) {
        throw new Error(data.error || 'Unable to schedule the card.')
      }
      const when = formatScheduledAt(String(data.scheduledSend?.sendAt || sendAt.toISOString()))
      const notice = `Scheduled for ${when}. You can change or cancel it in My account.`
      setDeliveryNotice(notice)
      setLastSentNotice(`Scheduled for ${when}.`)
      setHasSentCurrentCard(true)
      setSendAuthOpen(false)
      setShowAnotherSend(false)
      pendingSendAfterAuthRef.current = false
      resetDeliveryDestinations()
      setSendTiming('now')
      flashSentButton('deliver', `✓ Scheduled for ${when}`)
      const serverBalance = parseCreditBalance(data.creditBalance)
      if (serverBalance !== null) {
        rememberCredits(serverBalance)
      }
      setCreditNotice(`${sendCost} credits used to schedule this card.`)
      if (senderCopyValue) {
        setShowSenderCopyField(false)
      }
      void loadSavedRecipients()
    } catch (caughtError) {
      setDeliveryNotice(caughtError instanceof Error ? caughtError.message : 'Unable to schedule the card.')
    } finally {
      setIsDelivering(false)
      clearActionFeedback()
    }
  }

  const applyHolidayListText = (text: string, closeImport = false) => {
    setHolidayListDraft(text)
    setHolidayListRemoved([])
    setHolidayListFlipped([])
    setHolidayListPreviewId('')
    setHolidayListNotice('')
    if (closeImport && text.trim()) setHolidayListImportOpen(false)
  }

  const previewHolidayPerson = (rowId: string) => {
    setHolidayListPreviewId(rowId)
    setStep('envelope')
    window.setTimeout(() => {
      previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 40)
  }

  const readHolidayListSheet = async () => {
    const url = holidayListSheetUrl.trim()
    if (!url) {
      setHolidayListNotice('Paste a Google Sheets link.')
      return
    }
    setHolidayListSheetBusy(true)
    setHolidayListNotice('')
    try {
      const response = await fetch(apiUrl('/api/holiday-list-sheet'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      })
      const payload = (await response.json().catch(() => ({}))) as { error?: string; text?: string }
      if (!response.ok) {
        setHolidayListNotice(payload.error || 'Card Genie could not read that sheet.')
        return
      }
      applyHolidayListText(String(payload.text || ''), true)
    } catch {
      setHolidayListNotice('Card Genie could not read that sheet. Download it as Excel or CSV instead.')
    } finally {
      setHolidayListSheetBusy(false)
    }
  }

  const sendHolidayList = async () => {
    setHolidayListNotice('')
    setError('')
    if (!requireInsideViewed(setHolidayListNotice)) return
    const problem = listSendProblem(holidayListRows)
    if (problem) {
      setHolidayListNotice(problem)
      return
    }
    const ready = readyHolidayRows(holidayListRows)
    const sendsText = ready.some((row) => row.method === 'text')
    if (sendsText && !textSenderName.trim()) {
      setHolidayListNotice('Add your name so they know who sent the card.')
      return
    }
    if (sendsText && !holidayListConsent) {
      setHolidayListNotice('Check the box to text the people who have a mobile number.')
      return
    }
    if (!accountTokenRef.current) {
      pendingListSendAfterAuthRef.current = true
      pendingSendAfterAuthRef.current = false
      setSendAuthOpen(true)
      setHolidayListNotice('Confirm your mobile number, then send the list.')
      window.setTimeout(() => {
        const field = document.querySelector<HTMLInputElement>('.holiday-list-panel .account-gate input')
        field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        field?.focus()
      }, 60)
      return
    }
    const sendCost = getSendCreditCost(ready.length)
    if (creditsRef.current < sendCost) {
      promptNeedCredits(
        `You need ${sendCost} credits to send this list of ${ready.length}. You currently have ${credits}.`,
        'send',
      )
      return
    }
    setIsDelivering(true)
    showActionFeedback('Sending your list…')
    try {
      const shared = await saveCurrentCard()
      const response = await fetch(apiUrl('/api/deliver-card'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountTokenRef.current}`,
        },
        body: JSON.stringify({
          cardId: shared.id,
          editKey: cardEditKeyFor(shared.id) || undefined,
          recipients: ready.map((row) => ({
            name: row.name,
            destination: row.destination,
            method: row.method,
          })),
          recipientConsentConfirmed: sendsText ? holidayListConsent : undefined,
          saveRecipientPhotos: recipientPhotosToSave(),
        }),
      })
      const data = await getApiJson(response, 'Unable to send the list.')
      if (!response.ok) {
        if (data.code === 'credits') rememberChargedCredits(data.creditBalance, 0)
        throw new Error(data.error || 'Unable to send the list.')
      }
      const deliveredCount = typeof data.deliveredCount === 'number' ? data.deliveredCount : ready.length
      const chargedCredits =
        typeof data.creditCost === 'number' && Number.isFinite(data.creditCost)
          ? data.creditCost
          : getSendCreditCost(deliveredCount)
      if (deliveredCount > 0) {
        trackLanding('card_sent')
        trackFunnelConversion('card_sent', shared.id)
      }
      rememberChargedCredits(data.creditBalance, chargedCredits)
      setHasSentCurrentCard(true)
      setHolidayListNotice(data.message || `Card sent to ${deliveredCount} people.`)
      setHolidayListPreviewId('')
    } catch (caughtError) {
      setHolidayListNotice(caughtError instanceof Error ? caughtError.message : 'Unable to send the list.')
    } finally {
      setIsDelivering(false)
      clearActionFeedback()
    }
  }

  const deliverCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setDeliveryNotice('')
    if (!requireInsideViewed(setDeliveryNotice)) {
      return
    }

    const unfilledPlaceholder = cardMessage.match(/\[Add [^\]]+\]/)
    if (unfilledPlaceholder) {
      setDeliveryNotice(
        `Your invitation still says “${unfilledPlaceholder[0]}”. Tap Revise card and fill it in inside the message before sending.`,
      )
      return
    }

    const rawEntries = (compactFirstSend ? deliveryDestinations.slice(0, 1) : deliveryDestinations)
      .map((entry) => entry.trim())
      .filter(Boolean)

    if (!rawEntries.length) {
      setDeliveryNotice(
        deliveryMethod === 'email'
          ? 'Enter the recipient email address.'
          : 'Enter the recipient cellphone number.',
      )
      focusFieldAfterRender('.delivery-recipient-field input')
      return
    }

    if (rawEntries.length > maxDeliveryRecipients) {
      setDeliveryNotice(`You can send to up to ${maxDeliveryRecipients} recipients at a time.`)
      return
    }

    const validatedDestinations: Array<{ value: string; display: string }> = []
    const seen = new Set<string>()

    for (const entry of rawEntries) {
      if (deliveryMethod === 'email') {
        const validated = validateEmailAddress(entry)
        if (!validated.ok) {
          setDeliveryNotice(validated.message)
          return
        }
        if (seen.has(validated.value)) {
          continue
        }
        seen.add(validated.value)
        validatedDestinations.push({ value: validated.value, display: validated.value })
      } else {
        const validated = validatePhoneNumber(entry)
        if (!validated.ok) {
          setDeliveryNotice(validated.message)
          return
        }
        if (seen.has(validated.value)) {
          continue
        }
        seen.add(validated.value)
        validatedDestinations.push({ value: validated.value, display: validated.display })
      }
    }

    if (!validatedDestinations.length) {
      setDeliveryNotice(
        deliveryMethod === 'email'
          ? 'Enter the recipient email address.'
          : 'Enter the recipient cellphone number.',
      )
      return
    }

    setDeliveryDestinations(validatedDestinations.map((entry) => entry.display))

    if (deliveryMethod === 'text' && !textSenderName.trim()) {
      setDeliveryNotice('Add your name so they know who sent the card.')
      focusFieldAfterRender('.sms-sender-name input')
      return
    }

    if (deliveryMethod === 'text' && !smsConsentConfirmed) {
      setDeliveryNotice('Check the box to send this card by text.')
      return
    }

    let senderCopyValue = ''

    if (showSenderCopyField && senderCopyEmail.trim()) {
      const validatedSenderCopy = validateEmailAddress(senderCopyEmail)

      if (!validatedSenderCopy.ok) {
        setDeliveryNotice(validatedSenderCopy.message)
        return
      }

      senderCopyValue = validatedSenderCopy.value
      setSenderCopyEmail(validatedSenderCopy.value)
    }

    if (!accountTokenRef.current) {
      pendingSendAfterAuthRef.current = true
      setSendAuthOpen(true)
      setDeliveryNotice('')
      focusFieldAfterRender(
        accountCodeSentTo
          ? '.account-gate input[autocomplete="one-time-code"]'
          : '.account-gate input[type="tel"]',
      )
      return
    }

    const sendCost = getSendCreditCost(validatedDestinations.length)

    if (creditsRef.current < sendCost) {
      const offer = sendCreditOfferCopy(sendCost)
      promptNeedCredits(`${offer.need} ${offer.pack}`, 'send')
      return
    }

    trackLanding('send_attempt')
    if (sendTiming === 'later') {
      await scheduleCardDelivery({
        destinations: validatedDestinations.map((entry) => entry.value),
        senderCopyValue,
        sendCost,
        token: accountTokenRef.current,
      })
      return
    }

    setIsDelivering(true)
    showActionFeedback(
      plannedRecipientCount > 1 ? 'Sending your cards…' : 'Sending your card…',
    )
    let loggedDeliveryFailure = false

    try {
      const shared = await saveCurrentCard()
      const response = await fetch(apiUrl('/api/deliver-card'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountTokenRef.current}`,
        },
        body: JSON.stringify({
          cardId: shared.id,
          editKey: cardEditKeyFor(shared.id) || undefined,
          method: deliveryMethod,
          destinations: validatedDestinations.map((entry) => entry.value),
          recipientConsentConfirmed: deliveryMethod === 'text' ? smsConsentConfirmed : undefined,
          senderCopyEmail: senderCopyValue || undefined,
          saveRecipientPhotos: recipientPhotosToSave(),
        }),
      })
      const data = await getApiJson(response, 'Unable to deliver the card.')

      if (!response.ok) {
        const failedResults = Array.isArray(data.results)
          ? (data.results as Array<{ destination?: string; status?: string; error?: string }>)
          : []
        for (const result of failedResults) {
          if (result.status !== 'failed') {
            continue
          }
          loggedDeliveryFailure = true
          addDeliveryLog({
            method: deliveryMethod,
            destination:
              deliveryMethod === 'email'
                ? formatEmailAddress(String(result.destination || ''))
                : formatPhoneNumberDisplay(String(result.destination || '')),
            status: 'Failed',
            message: result.error || data.error || 'Unable to deliver the card.',
          })
        }
        if (data.code === 'credits') rememberChargedCredits(data.creditBalance, 0)
        throw new Error(data.error || 'Unable to deliver the card.')
      }

      const results = Array.isArray(data.results)
        ? (data.results as Array<{ destination?: string; status?: string; error?: string }>)
        : []
      const sentResults = results.filter((result) => result.status === 'sent')
      const failedResults = results.filter((result) => result.status === 'failed')
      const deliveredCount =
        typeof data.deliveredCount === 'number'
          ? data.deliveredCount
          : sentResults.length || validatedDestinations.length
      const chargedCredits =
        typeof data.creditCost === 'number' && Number.isFinite(data.creditCost)
          ? data.creditCost
          : getSendCreditCost(deliveredCount)

      if (sentResults.length > 0) {
        trackLanding('card_sent')
        trackFunnelConversion('card_sent', shared.id)
      }

      for (const result of sentResults) {
        addDeliveryLog({
          method: deliveryMethod,
          destination:
            deliveryMethod === 'email'
              ? formatEmailAddress(String(result.destination || ''))
              : formatPhoneNumberDisplay(String(result.destination || '')),
          status: 'Sent',
          message: 'Card has been sent.',
        })
      }

      for (const result of failedResults) {
        addDeliveryLog({
          method: deliveryMethod,
          destination:
            deliveryMethod === 'email'
              ? formatEmailAddress(String(result.destination || ''))
              : formatPhoneNumberDisplay(String(result.destination || '')),
          status: 'Failed',
          message: result.error || 'Unable to deliver the card.',
        })
      }

      if (!sentResults.length && deliveredCount > 0) {
        const fallbackDisplay =
          deliveryMethod === 'email'
            ? formatEmailAddress(String(data.deliveredTo || validatedDestinations[0].value))
            : formatPhoneNumberDisplay(String(data.deliveredTo || validatedDestinations[0].value))
        addDeliveryLog({
          method: deliveryMethod,
          destination: fallbackDisplay,
          status: 'Sent',
          message: data.message || 'Card has been sent.',
        })
      }

      const notice =
        typeof data.message === 'string' && data.message
          ? data.message
          : deliveredCount === 1
            ? `Card sent to ${
                deliveryMethod === 'email'
                  ? formatEmailAddress(String(data.deliveredTo || validatedDestinations[0].display))
                  : formatPhoneNumberDisplay(String(data.deliveredTo || validatedDestinations[0].display))
              }.`
            : `Card sent to ${deliveredCount} recipients.`

      setDeliveryNotice(notice)
      if (deliveredCount > 0) {
        setLastSentNotice(notice)
      }
      resetDeliveryDestinations()
      setHasSentCurrentCard(true)
      setSendAuthOpen(false)
      setShowAnotherSend(false)
      pendingSendAfterAuthRef.current = false
      if (deliveredCount > 0) {
        void loadSavedRecipients()
        flashSentButton(
          'deliver',
          deliveredCount > 1
            ? `✓ Sent to ${deliveredCount} recipients`
            : `✓ Card sent by ${deliveryMethod === 'email' ? 'email' : 'text'}`,
        )
      }
      rememberChargedCredits(data.creditBalance, chargedCredits)
      setCreditNotice(
        chargedCredits === 1
          ? '1 credit used to send this card.'
          : `${chargedCredits} credits used to send this card.`,
      )
      if (senderCopyValue) {
        setShowSenderCopyField(false)
        saveAccountSession({
          token: accountSession.token,
          phoneE164: accountSession.phoneE164,
          copyEmail: senderCopyValue,
        })
      }
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : 'Unable to deliver the card.'
      setDeliveryNotice(message)
      if (!loggedDeliveryFailure) {
        addDeliveryLog({
          method: deliveryMethod,
          destination: validatedDestinations.map((entry) => entry.display).join(', '),
          status: 'Failed',
          message,
        })
      }
    } finally {
      setIsDelivering(false)
      clearActionFeedback()
    }
  }

  return (
    <main className="app-shell">
      {showNavLeaveHint && (
        <div className="nav-leave-hint" role="status">
          Go back again to leave Card Genie. Your card is saved.
        </div>
      )}
      <section className="hero-section">
        {isRecipientView ? (
          <a className="brand brand-split" href="/" aria-label="Card Genie home">
            <img
              className="brand-mark"
              src={`${import.meta.env.BASE_URL}logo-mark.png`}
              width={72}
              height={72}
              alt=""
            />
            <span className="brand-wordmark">Card Genie</span>
          </a>
        ) : (
          <div className="brand brand-split">
            <button
              className={`brand-mark-button${startingInterviewMode === 'chat' ? ' is-starting' : ''}`}
              type="button"
              onClick={startFreshLampGenie}
              aria-label="Chat with Genie about your card"
              title="Chat with Genie"
              aria-busy={startingInterviewMode === 'chat'}
            >
              <img
                className="brand-mark"
                src={`${import.meta.env.BASE_URL}logo-mark.png`}
                width={72}
                height={72}
                alt=""
              />
            </button>
            <h1 className="brand-heading">
              <a className="brand-wordmark-link" href="/" aria-label="Card Genie home">
                <span className="brand-wordmark">Card Genie</span>
              </a>
              <span className="field-label-hidden"> – personalized digital greeting cards with custom artwork</span>
            </h1>
          </div>
        )}
        <a
          className="brand-powered"
          href="https://www.greetingcarduniverse.com"
          target="_blank"
          rel="noreferrer"
        >
          Powered by GreetingCardUniverse.com
        </a>
        {actionFeedback ? (
          <div className="action-feedback-toast" role="status" aria-live="polite">
            <span className="action-feedback-spinner" aria-hidden="true" />
            <span>{actionFeedback}</span>
          </div>
        ) : null}
        {isRecipientView && (
          <h1 className={`recipient-headline ${recipientHeadlineSize}`.trim()}>
            {recipientHeadline}
          </h1>
        )}
        {!isRecipientView && (
          <div className="credit-wallet-block">
            <p
              className={`wallet-kicker${
                /need .+ credits?/i.test(creditNotice) ? ' is-credit-need' : ''
              }`.trim()}
            >
              {creditNotice ||
                (!isSignedIn
                  ? ''
                  : accountFirstName
                    ? `Welcome back, ${accountFirstName}. Ready to make another card?`
                    : 'Ready to make your next card?')}
            </p>
            {!isSignedIn ? (
              showAccountPage ? null : (
              <div className="credit-wallet is-guest">
                <div>
                  <span className="guest-wallet-kicker">Try creating a card in seconds</span>
                  <strong>Making the card is free.</strong>
                  <small>
                    Sending one person is 3 credits.
                    <span className="guest-wallet-signin">
                      <button
                        className="text-action-link credit-details-toggle"
                        type="button"
                        disabled={isLoadingAccountHistory}
                        onClick={openSignIn}
                      >
                        Register or sign in
                      </button>
                      <span className="guest-wallet-note">A text or email code. No password.</span>
                    </span>
                  </small>
                </div>
              </div>
              )
            ) : (
            <div className="credit-wallet" aria-label="Wish balance">
              <div>
                <strong>{creditsSummary}</strong>
                <small>
                  Creating a card is free. Click here for{' '}
                  <button
                    className="text-action-link credit-details-toggle"
                    type="button"
                    aria-expanded={showCreditDetails}
                    onClick={() => setShowCreditDetails((current) => !current)}
                  >
                    more details.
                  </button>
                </small>
              </div>
              <div className="credit-buy">
                <div className="credit-buy-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={isLoadingAccountHistory}
                    aria-busy={isLoadingAccountHistory}
                    onClick={() => void openAccountPage()}
                  >
                    {isLoadingAccountHistory ? 'Loading account...' : accountButtonLabel}
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    aria-expanded={showCreditMenu}
                    disabled={isOpeningCheckout}
                    aria-busy={isOpeningCheckout}
                    onClick={() => setShowCreditMenu((current) => !current)}
                  >
                    {isOpeningCheckout ? 'Opening secure checkout...' : 'Buy more credits'}
                  </button>
                </div>
                {showCreditMenu && (
                  <div className="credit-menu" role="menu" aria-label="Credit packs">
                    {creditPacks.map((pack) => (
                      <button
                        key={pack.id}
                        type="button"
                        role="menuitem"
                        onClick={() => void buyCreditPack(pack)}
                      >
                        {pack.credits} credits — ${pack.price}
                      </button>
                    ))}
                  </div>
                )}
                {(isAdmin || isLocalApiDev) && (
                  <p className="credit-dev-links">
                    Set credits:
                    <button type="button" onClick={() => setCreditBalance(0)}>
                      0
                    </button>
                    <button type="button" onClick={() => setCreditBalance(1)}>
                      1
                    </button>
                    <button type="button" onClick={() => setCreditBalance(2)}>
                      2
                    </button>
                    <button type="button" onClick={() => setCreditBalance(25)}>
                      25
                    </button>
                    <button type="button" onClick={() => setCreditBalance(50)}>
                      50
                    </button>
                  </p>
                )}
              </div>
            </div>
            )}
            {showCreditDetails && (
              <div className="credit-details-panel" role="region" aria-label="Credit details">
                <button
                  className="credit-details-close"
                  type="button"
                  aria-label="Close credit details"
                  onClick={() => setShowCreditDetails(false)}
                >
                  ×
                </button>
                <ul>
                  <li>Creating and previewing a card is free.</li>
                  <li>Confirming your mobile number or email adds 2 credits. Sending one person is 3, so the first send uses a credit pack.</li>
                  <li>
                    {holidaySpecialActive()
                      ? 'Through January 1, a group send is 1 credit a person, and a send is never less than 3 credits.'
                      : 'Sending a card uses 3 credits (2 more for each extra recipient). A list of 5 or more is 2 credits a person, and 25 or more is 1 credit a person.'}
                  </li>
                  <li>Cover changes and AI text changes use 1 credit each.</li>
                  <li>
                    Mailing a printed card is ${printCardPriceUsd} and uses {printCardCreditCost} credits from your
                    balance.
                  </li>
                </ul>
              </div>
            )}
            {isSignedIn && showPreferredNamePrompt && !accountPreferredName.trim() && (
              <div className="preferred-name-prompt" aria-label="What should we call you">
                <p>What should we call you?</p>
                <div className="preferred-name-prompt-row">
                  <input
                    type="text"
                    autoComplete="given-name"
                    value={preferredNamePromptDraft}
                    onChange={(event) => setPreferredNamePromptDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void savePreferredNameFromPrompt()
                      }
                    }}
                    placeholder="Example: Mindy"
                    maxLength={60}
                  />
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={isSavingPreferredNamePrompt || !preferredNamePromptDraft.trim()}
                    aria-busy={isSavingPreferredNamePrompt}
                    onClick={() => void savePreferredNameFromPrompt()}
                  >
                    {isSavingPreferredNamePrompt ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    className="text-action-link"
                    type="button"
                    onClick={() => dismissPreferredNamePrompt(accountSession?.phoneE164 || accountSession?.copyEmail || '')}
                  >
                    Not now
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {(showAccountPage || onAccountPath) && !isRecipientView && (
        <section
          className={`account-page${accountSession ? '' : ' is-signed-out'}`}
          aria-label={accountSession ? 'My account' : 'Register or sign in'}
        >
          {accountSessionPending ? (
            <p>Loading your account…</p>
          ) : accountSession ? (
            <>
            <div className="panel-heading">
              <div>
                <h2 id="account-heading">{accountPageInfo.title}</h2>
                <p>{accountPageInfo.blurb}</p>
                {accountHome && (
                  <>
                    <p className="account-signed-in">
                      Signed in as {accountSession.phoneE164 ? formatPhoneNumberDisplay(accountSession.phoneE164) : accountSession.copyEmail} ·{' '}
                      <button className="text-action-link" type="button" onClick={() => void signOutAccount()}>
                        Sign out
                      </button>
                    </p>
                  </>
                )}
              </div>
              {onAccountPath && !accountHome ? (
                <a className="secondary-button account-back" href="/account">Back to account</a>
              ) : onAccountPath ? (
                <a className="secondary-button account-back" href="/?create=1">Back to card</a>
              ) : (
                <button className="secondary-button account-back" type="button" onClick={() => setShowAccountPage(false)}>
                  Back to card
                </button>
              )}
            </div>
            {accountHome && (
              <nav className="account-page-links" aria-label="Your account">
                {accountSectionLinks.map((link) => (
                  <a key={link.href} href={link.href}>
                    <span>{link.label}</span>
                    <span className="account-page-link-detail">{link.detail}</span>
                  </a>
                ))}
              </nav>
            )}
            {accountPage === 'delete' && (
              <div className="account-delete">
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      void (deleteAccountSentTo ? confirmDeleteAccount() : requestDeleteCode())
                    }}
                  >
                    <p>
                      Are you sure?
                      <span className="account-delete-next">
                        This will delete your dates, cards,{' '}
                        <span className="account-delete-phone-break">credits, and sign-in.</span>
                      </span>
                    </p>
                    {deleteAccountSentTo && (
                      <>
                        <p>
                          Enter the 6-digit code we {deleteAccountChannel === 'email' ? 'emailed' : 'texted'} to{' '}
                          <strong>
                            {deleteAccountChannel === 'email'
                              ? deleteAccountSentTo
                              : formatPhoneNumberDisplay(deleteAccountSentTo)}
                          </strong>
                          .
                        </p>
                        {deleteAccountPlanUntil && !Number.isNaN(Date.parse(deleteAccountPlanUntil)) && (
                          <p>
                            Your yearly plan is on through{' '}
                            {new Date(deleteAccountPlanUntil).toLocaleDateString('en-US', {
                              month: 'long',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                            . Deleting the account ends the plan.
                            <span className="account-delete-next">The charge for that year stays.</span>
                          </p>
                        )}
                        <label>
                          Code
                          <input
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={deleteAccountCode}
                            onChange={(event) => setDeleteAccountCode(event.target.value.replace(/\D/g, ''))}
                            placeholder="6-digit code"
                          />
                        </label>
                      </>
                    )}
                    {deleteAccountError && <div className="field-notice">{deleteAccountError}</div>}
                    <button
                      className="primary-button account-delete-button"
                      type="submit"
                      disabled={deleteAccountBusy !== '' || (Boolean(deleteAccountSentTo) && deleteAccountCode.length !== 6)}
                      aria-busy={deleteAccountBusy !== ''}
                    >
                      {deleteAccountBusy === 'confirm' ? 'Deleting…' : deleteAccountBusy === 'start' ? 'Sending…' : 'Delete account'}
                    </button>
                    {deleteAccountSentTo && (
                      <p className="account-delete-resend">
                        <button
                          className="text-action-link"
                          type="button"
                          disabled={deleteAccountBusy !== ''}
                          aria-busy={deleteAccountBusy === 'start'}
                          onClick={() => void requestDeleteCode()}
                        >
                          {deleteAccountBusy === 'start' ? 'Sending…' : 'Send a new code'}
                        </button>
                      </p>
                    )}
                  </form>
              </div>
            )}
            </>
          ) : (
            <form
              className="account-gate"
              onSubmit={(event) => {
                event.preventDefault()
                void (accountCodeSentTo ? verifyAccountCode() : requestAccountCode())
              }}
            >
              {accountDeletedNotice && <p className="account-deleted-notice">Your account has been deleted.</p>}
              <h2>Register or sign in</h2>
              {accountCodeSentTo ? (
                <>
                  <p className="field-help">
                    Enter the 6-digit code we {signingInWithEmail ? 'emailed' : 'texted'} to <strong>{accountCodeSentTo}</strong>.
                  </p>
                  <label>
                    {signingInWithEmail ? 'Email code' : 'Text code'}
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      maxLength={6}
                      value={accountCode}
                      onChange={(event) => setAccountCode(event.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit code"
                    />
                  </label>
                  {accountHistoryError && <div className="field-notice">{accountHistoryError}</div>}
                  {(isVerifyingAccountCode || accountCode.trim().length === 6) && (
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={isVerifyingAccountCode}
                      aria-busy={isVerifyingAccountCode}
                    >
                      {isVerifyingAccountCode ? 'Checking…' : 'Sign in'}
                    </button>
                  )}
                  <p className="account-gate-links">
                    <button
                      className="text-action-link"
                      type="button"
                      disabled={isSendingAccountCode}
                      aria-busy={isSendingAccountCode}
                      onClick={() => void requestAccountCode()}
                    >
                      {isSendingAccountCode ? 'Sending…' : 'Resend code'}
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      className="text-action-link"
                      type="button"
                      onClick={() => {
                        setAccountCodeSentTo('')
                        setAccountCode('')
                        setAccountHistoryError('')
                        focusFieldAfterRender(signingInWithEmail ? '.account-gate input[type="email"]' : '.account-gate input[type="tel"]')
                      }}
                    >
                      {signingInWithEmail ? 'Use a different email' : 'Use a different number'}
                    </button>
                  </p>
                </>
              ) : (
                <>
                  <p className="field-help">
                    {signingInWithEmail
                      ? 'We’ll email you a code. No password. This is how you register and how you come back.'
                      : 'We’ll text a code to a US or Canadian mobile number. No password. This is how you register and how you come back.'}
                    <span className="field-help-follow">New here? Confirming adds 2 credits. Sending one person is 3.</span>
                  </p>
                  {signingInWithEmail ? (
                    <label>
                      Email
                      <input
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        value={accountEmail}
                        onChange={(event) => setAccountEmail(event.target.value)}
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
                        value={accountPhone}
                        onChange={(event) => setAccountPhone(event.target.value)}
                        placeholder="(925) 555-1234"
                      />
                    </label>
                  )}
                  {accountHistoryError && (
                    <div className="field-notice">
                      {/confirm your mobile number/i.test(accountHistoryError) ? (
                        <button
                          className="text-action-link field-notice-action"
                          type="button"
                          disabled={isSendingAccountCode || !accountPhone.trim()}
                          onClick={() => void requestAccountCode()}
                        >
                          {accountHistoryError}
                        </button>
                      ) : (
                        accountHistoryError
                      )}
                    </div>
                  )}
                  {(isSendingAccountCode || (signingInWithEmail ? accountEmailReady : accountPhoneReady)) && (
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={isSendingAccountCode}
                      aria-busy={isSendingAccountCode}
                    >
                      {isSendingAccountCode ? 'Sending code…' : signingInWithEmail ? 'Email me a code' : 'Text me a code'}
                    </button>
                  )}
                  <p className="account-gate-links">
                    <button
                      className="text-action-link"
                      type="button"
                      onClick={() => switchAccountSignIn(signingInWithEmail ? 'phone' : 'email')}
                    >
                      {signingInWithEmail ? 'Use a mobile number instead' : 'Use email instead'}
                    </button>
                  </p>
                </>
              )}
              <button className="text-action-link account-gate-back" type="button" onClick={() => {
                if (onRemindersPath || onAccountPath) {
                  window.location.assign('/?create=1')
                  return
                }
                setShowAccountPage(false)
              }}>
                ‹ Back to card
              </button>
            </form>
          )}
          {isLoadingAccountHistory && <p>Loading your account...</p>}
          {accountSession && accountHistoryError && (
            <div className="field-notice">
              {/confirm your mobile number/i.test(accountHistoryError) ? (
                <button
                  className="text-action-link field-notice-action"
                  type="button"
                  onClick={() => beginAccountReconfirm(accountSession.phoneE164)}
                >
                  {accountHistoryError}
                </button>
              ) : (
                accountHistoryError
              )}
            </div>
          )}
          {accountSession && accountHistory && (
            <>
              {accountHome && isAdmin && (
                <div className="account-block admin-links">
                  <h3>Admin</h3>
                  <div className="admin-link-row">
                    <button className="text-action-link" type="button" onClick={() => void openAdminAnalytics()}>
                      Analytics
                    </button>
                    <button className="text-action-link" type="button" onClick={() => void openAdminReviews()}>
                      Reviews
                    </button>
                    <button className="text-action-link" type="button" onClick={() => void openAdminCardHistory()}>
                      Card history
                    </button>
                    <button className="text-action-link" type="button" onClick={() => void openAdminCardGallery()}>
                      Cover gallery
                    </button>
                    <button className="text-action-link" type="button" onClick={() => void openAdminShoppers()}>
                      Shopper Orders
                    </button>
                    <button className="text-action-link" type="button" onClick={() => void openAdminArtistPayouts()}>
                      GCU artist payouts
                    </button>
                  </div>
                  <form
                    className="admin-grant-credits"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void grantCreditsToPhone()
                    }}
                  >
                    <button
                      className="text-action-link admin-grant-toggle"
                      type="button"
                      aria-expanded={showAdminGrantCredits}
                      onClick={() => {
                        if (!showAdminGrantCredits) {
                          focusFieldAfterRender('.admin-grant-row input[type="tel"]')
                        }
                        setShowAdminGrantCredits((current) => !current)
                        setAdminGrantNotice('')
                      }}
                    >
                      Grant credits to shoppers
                    </button>
                    {showAdminGrantCredits && (
                      <>
                        <p className="field-help">
                          Add credits to any confirmed Card Genie phone number. We’ll text them to let them know.
                        </p>
                        <div className="admin-grant-row">
                          <label>
                            Phone number
                            <input
                              type="tel"
                              inputMode="tel"
                              autoComplete="tel"
                              value={adminGrantPhone}
                              onChange={(event) => {
                                setAdminGrantPhone(event.target.value)
                                setAdminGrantNotice('')
                              }}
                              onBlur={() => {
                                if (!adminGrantPhone.trim()) {
                                  return
                                }
                                const validated = validatePhoneNumber(adminGrantPhone)
                                if (validated.ok) {
                                  setAdminGrantPhone(validated.display)
                                }
                              }}
                              placeholder="(925) 555-1234"
                            />
                          </label>
                          <label>
                            Credits
                            <input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={500}
                              value={adminGrantCredits}
                              onChange={(event) => {
                                setAdminGrantCredits(event.target.value)
                                setAdminGrantNotice('')
                              }}
                            />
                          </label>
                          <button
                            className="secondary-button"
                            type="submit"
                            disabled={isGrantingCredits || !adminGrantPhone.trim()}
                            aria-busy={isGrantingCredits}
                          >
                            {isGrantingCredits ? 'Granting…' : 'Grant'}
                          </button>
                        </div>
                        {adminGrantNotice && <p className="admin-grant-notice">{adminGrantNotice}</p>}
                      </>
                    )}
                  </form>
                </div>
              )}
              {accountPage === 'profile' && (
              <div className="account-block account-profile-block">
                <p className="field-help">
                  Saved so you don’t have to type them each time.
                </p>
                <form className="account-profile-form" onSubmit={(event) => void saveAccountProfile(event)}>
                  <label>
                    <span className="field-label-hidden">First name</span>
                    <input
                      type="text"
                      autoComplete="given-name"
                      value={accountPreferredName}
                      onChange={(event) => {
                        setAccountPreferredName(event.target.value)
                        setAccountProfileNotice('')
                      }}
                      placeholder="First name"
                      maxLength={60}
                    />
                  </label>
                  <label>
                    <span className="field-label-hidden">Email</span>
                    <input
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={accountProfileEmail}
                      onChange={(event) => {
                        setAccountProfileEmail(event.target.value)
                        setAccountProfileNotice('')
                      }}
                      onBlur={() => {
                        const trimmed = accountProfileEmail.trim()
                        if (!trimmed) {
                          return
                        }
                        const validated = validateEmailAddress(trimmed)
                        if (validated.ok) {
                          setAccountProfileEmail(validated.value)
                        }
                      }}
                      placeholder="Email"
                    />
                  </label>
                  {!isEditingAccountMailing && resolveSavedMailingAddress() ? (
                    <div className="account-mailing-summary">
                      <div>
                        <span className="account-mailing-label">Mailing address</span>
                        <p>{formatAccountMailingAddress(resolveSavedMailingAddress())}</p>
                      </div>
                      <button
                        className="text-action-link account-expand-link"
                        type="button"
                        onClick={() => {
                          setIsEditingAccountMailing(true)
                          setAccountProfileNotice('')
                          focusFieldAfterRender('.account-profile-form .print-address-fields input')
                        }}
                      >
                        Edit
                      </button>
                    </div>
                  ) : (
                    <>
                      {renderMailingAddressFields('account', accountProfileMailing, 'Mailing name')}
                      {isEditingAccountMailing && (
                        <button
                          className="text-action-link account-expand-link account-mailing-cancel"
                          type="button"
                          onClick={() => {
                            setAccountProfileMailing(resolveSavedMailingAddress() || emptyMailingAddress())
                            setIsEditingAccountMailing(false)
                            setAccountProfileNotice('')
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </>
                  )}
                  <div className="account-profile-actions">
                    <button
                      className="secondary-button"
                      type="submit"
                      disabled={isSavingAccountProfile}
                      aria-busy={isSavingAccountProfile}
                    >
                      {isSavingAccountProfile ? 'Saving…' : 'Save'}
                    </button>
                    {accountProfileNotice && (
                      <p
                        className={
                          accountProfileNotice === 'Saved.'
                            ? 'account-profile-notice is-success'
                            : 'account-profile-notice'
                        }
                      >
                        {accountProfileNotice}
                      </p>
                    )}
                  </div>
                </form>
              </div>
              )}
              {accountHome && (
              <div className="account-summary">
                <div>
                  <span>Credits now</span>
                  <strong>{accountHistory.account?.creditBalance ?? credits}</strong>
                </div>
                <div>
                  <span>Purchased</span>
                  <strong>{accountHistory.account?.creditsPurchased ?? 0}</strong>
                </div>
                <div>
                  <span>Spent</span>
                  <strong>{accountHistory.account?.creditsSpent ?? 0}</strong>
                </div>
                <div>
                  <span>{accountSession?.phoneE164 ? 'Phone' : 'Email'}</span>
                  <strong>
                    {accountSession?.phoneE164
                      ? formatPhoneNumberDisplay(accountHistory.account?.phoneE164 || accountSession.phoneE164)
                      : accountHistory.account?.email || accountSession?.copyEmail || ''}
                  </strong>
                </div>
              </div>
              )}
              {accountPage === 'recipients' && (
              <div className="account-block account-recipients-block">
                <p className="field-help">
                  Saved automatically when you send a card. Pick one in the “To” field to fill in their details.
                </p>
                {recipientNotice && <div className="field-notice">{recipientNotice}</div>}
                {savedRecipients.length === 0 ? (
                  <p>No saved recipients yet.</p>
                ) : (
                  <>
                    <div className="account-list">
                      {savedRecipients.map(
                        (recipient) => {
                          const isEditing = editingRecipientId === recipient.id && recipientDraft
                          const contact = [
                            recipient.phoneE164 ? formatPhoneNumberDisplay(recipient.phoneE164) : '',
                            recipient.email,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                          return (
                            <div className="account-row recipient-row" key={recipient.id}>
                              <span className="account-row-title">
                                {recipient.name}
                                {recipient.relation ? ` (${recipient.relation})` : ''}
                              </span>
                              <span className="account-row-detail">
                                {[contact, recipient.mailingAddress ? formatAccountMailingAddress(recipient.mailingAddress) : '']
                                  .filter(Boolean)
                                  .join('\n') || 'No contact info saved yet'}
                              </span>
                              <span className="account-row-status">
                                {recipient.cardsCount} card{recipient.cardsCount === 1 ? '' : 's'}
                                {recipient.photoCount ? ` · ${recipient.photoCount} photo${recipient.photoCount === 1 ? '' : 's'}` : ''}
                              </span>
                              <span className="account-row-date">
                                {recipient.lastSentAt
                                  ? `${recipient.lastOccasion ? `${recipient.lastOccasion} · ` : ''}${formatAccountDay(recipient.lastSentAt)}`
                                  : ''}
                              </span>
                              <span className="account-row-actions recipient-row-actions">
                                <button
                                  className="text-action-link"
                                  type="button"
                                  onClick={() => makeCardForRecipient(recipient)}
                                >
                                  Make a card
                                </button>
                                <button
                                  className="text-action-link"
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingRecipientId('')
                                      setRecipientDraft(null)
                                    } else {
                                      void startEditingRecipient(recipient)
                                      focusFieldAfterRender('.recipient-edit-form input')
                                    }
                                  }}
                                >
                                  {isEditing ? 'Cancel' : 'Edit'}
                                </button>
                              </span>
                              {isEditing && recipientDraft && (
                                <form
                                  className="recipient-edit-form"
                                  onSubmit={(event) => {
                                    event.preventDefault()
                                    void saveRecipientDraft()
                                  }}
                                >
                                  <div className="field-grid">
                                    <label>
                                      Name
                                      <input
                                        value={recipientDraft.name}
                                        onChange={(event) => setRecipientDraft({ ...recipientDraft, name: event.target.value })}
                                      />
                                    </label>
                                    <label>
                                      {relationFieldLabel}
                                      <input
                                        value={recipientDraft.relation}
                                        onChange={(event) =>
                                          setRecipientDraft({ ...recipientDraft, relation: event.target.value })
                                        }
                                        placeholder="my daughter, my best friend"
                                      />
                                    </label>
                                  </div>
                                  <div className="field-grid">
                                    <label>
                                      Cellphone
                                      <input
                                        type="tel"
                                        inputMode="tel"
                                        value={recipientDraft.phone}
                                        onChange={(event) => setRecipientDraft({ ...recipientDraft, phone: event.target.value })}
                                        placeholder="(925) 555-1234"
                                      />
                                    </label>
                                    <label>
                                      Email
                                      <input
                                        type="email"
                                        inputMode="email"
                                        value={recipientDraft.email}
                                        onChange={(event) => setRecipientDraft({ ...recipientDraft, email: event.target.value })}
                                      />
                                    </label>
                                  </div>
                                  <div className="field-grid">
                                    <RecipientDateInput
                                      label="Birthday"
                                      value={recipientDraft.birthday}
                                      onChange={(next) => setRecipientDraft((current) => current && { ...current, birthday: next })}
                                    />
                                    <RecipientDateInput
                                      label="Anniversary"
                                      value={recipientDraft.anniversary}
                                      onChange={(next) => setRecipientDraft((current) => current && { ...current, anniversary: next })}
                                    />
                                  </div>
                                  <fieldset className="recipient-mailing-fields">
                                    <legend>Mailing address</legend>
                                    <input
                                      value={recipientDraft.mailing.line1}
                                      onChange={(event) =>
                                        setRecipientDraft({
                                          ...recipientDraft,
                                          mailing: { ...recipientDraft.mailing, line1: event.target.value },
                                        })
                                      }
                                      placeholder="Street address"
                                      autoComplete="off"
                                    />
                                    <input
                                      value={recipientDraft.mailing.line2}
                                      onChange={(event) =>
                                        setRecipientDraft({
                                          ...recipientDraft,
                                          mailing: { ...recipientDraft.mailing, line2: event.target.value },
                                        })
                                      }
                                      placeholder="Apt, suite (optional)"
                                      autoComplete="off"
                                    />
                                    <div className="recipient-mailing-row">
                                      <input
                                        value={recipientDraft.mailing.city}
                                        onChange={(event) =>
                                          setRecipientDraft({
                                            ...recipientDraft,
                                            mailing: { ...recipientDraft.mailing, city: event.target.value },
                                          })
                                        }
                                        placeholder="City"
                                        autoComplete="off"
                                      />
                                      <select
                                        value={recipientDraft.mailing.state}
                                        onChange={(event) =>
                                          setRecipientDraft({
                                            ...recipientDraft,
                                            mailing: { ...recipientDraft.mailing, state: event.target.value },
                                          })
                                        }
                                        aria-label="State"
                                      >
                                        <option value="">State</option>
                                        {usStateOptions.map((state) => (
                                          <option key={state} value={state}>
                                            {state}
                                          </option>
                                        ))}
                                      </select>
                                      <input
                                        value={recipientDraft.mailing.zip}
                                        onChange={(event) =>
                                          setRecipientDraft({
                                            ...recipientDraft,
                                            mailing: { ...recipientDraft.mailing, zip: event.target.value },
                                          })
                                        }
                                        placeholder="ZIP"
                                        inputMode="numeric"
                                        autoComplete="off"
                                      />
                                    </div>
                                  </fieldset>
                                  <label>
                                    Personal details
                                    <textarea
                                      rows={4}
                                      value={recipientDraft.keyDetails}
                                      onChange={(event) =>
                                        setRecipientDraft({ ...recipientDraft, keyDetails: event.target.value })
                                      }
                                      placeholder="Interests, memories, how they look (for the cover)"
                                    />
                                  </label>
                                  <label>
                                    Notes
                                    <textarea
                                      rows={2}
                                      value={recipientDraft.notes}
                                      onChange={(event) => setRecipientDraft({ ...recipientDraft, notes: event.target.value })}
                                      placeholder="Anything else to remember"
                                    />
                                  </label>
                                  {recipient.photoCount > 0 && (
                                    <div className="recipient-photos">
                                      <span className="field-title">Saved photos</span>
                                      <ul className="reference-photo-list">
                                        {Array.from({ length: recipient.photoCount }, (_, index) => (
                                          <li key={index}>
                                            {recipientPhotoUrls[`${recipient.id}:${index}`] ? (
                                              <img src={recipientPhotoUrls[`${recipient.id}:${index}`]} alt="" />
                                            ) : null}
                                            <button
                                              type="button"
                                              onClick={() => void deleteSavedRecipientPhoto(recipient, index)}
                                              aria-label={`Delete saved photo ${index + 1}`}
                                            >
                                              ×
                                            </button>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  <div className="recipient-edit-actions">
                                    <button
                                      className={recipientDraftChanged ? 'primary-button' : 'secondary-button'}
                                      type="submit"
                                      disabled={isSavingRecipient}
                                      aria-busy={isSavingRecipient}
                                    >
                                      {isSavingRecipient ? 'Saving…' : 'Save'}
                                    </button>
                                    <button
                                      className="text-action-link recipient-delete-link"
                                      type="button"
                                      onClick={() => void deleteSavedRecipient(recipient)}
                                    >
                                      Remove recipient
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          )
                        },
                      )}
                    </div>
                  </>
                )}
              </div>
              )}
              {accountPage === 'scheduled' && (
                <div className="account-block scheduled-block">
                  {scheduledNotice && (
                    <p className="scheduled-notice" role="status">
                      {scheduledNotice}
                    </p>
                  )}
                  {(accountHistory.scheduledSends || []).length === 0 && !scheduledNotice && (
                    <p>No cards are scheduled.</p>
                  )}
                  <div className="account-list">
                    {(accountHistory.scheduledSends || []).map((scheduled) => {
                      const methodLabel = scheduled.method === 'text' ? 'Text' : 'Email'
                      const cardLabel = scheduled.recipientName
                        ? `${scheduled.occasion ? `${scheduled.occasion} card` : 'Card'} for ${scheduled.recipientName}`
                        : scheduled.occasion
                          ? `${scheduled.occasion} card`
                          : 'Card'
                      const isEditing = editingScheduledId === scheduled.id
                      const isBusy = scheduledActionId === scheduled.id
                      return (
                        <div className={`account-row scheduled-row is-${scheduled.status}`} key={scheduled.id}>
                          <span className="account-row-title">
                            {scheduled.status === 'failed'
                              ? `Couldn’t send ${methodLabel.toLowerCase()}`
                              : scheduled.status === 'sending'
                                ? `Sending ${methodLabel.toLowerCase()} now`
                                : `Scheduled ${methodLabel}`}
                          </span>
                          <span className="account-row-detail">
                            {cardLabel} — {scheduled.destinations.join(', ')}
                          </span>
                          <span className="account-row-status">
                            {scheduled.status === 'failed' ? 'refunded' : scheduled.status}
                          </span>
                          <span className="account-row-date scheduled-when">
                            {scheduled.status === 'failed'
                              ? `We couldn’t deliver it. ${scheduled.creditsCharged} credit${scheduled.creditsCharged === 1 ? '' : 's'} returned.`
                              : `Scheduled for ${formatScheduledAt(scheduled.sendAt)}`}
                          </span>
                          {scheduled.status === 'scheduled' && !isEditing && (
                            <span className="account-row-actions scheduled-actions">
                              <button
                                className="text-action-link"
                                type="button"
                                disabled={Boolean(scheduledActionId)}
                                onClick={() => startEditingScheduledTime(scheduled)}
                              >
                                Change time
                              </button>
                              <button
                                className="text-action-link"
                                type="button"
                                disabled={Boolean(scheduledActionId)}
                                aria-busy={isBusy}
                                onClick={() => void cancelScheduledCard(scheduled)}
                              >
                                {isBusy ? 'Canceling…' : `Cancel (refund ${scheduled.creditsCharged} credits)`}
                              </button>
                            </span>
                          )}
                          {scheduled.status === 'scheduled' && isEditing && (
                            <form
                              className="scheduled-edit-fields"
                              onSubmit={(event) => {
                                event.preventDefault()
                                void saveScheduledTime(scheduled.id)
                              }}
                            >
                              <label>
                                Date
                                <input
                                  type="date"
                                  value={editScheduleDate}
                                  min={toDateInputValue(new Date())}
                                  max={toDateInputValue(new Date(Date.now() + scheduleMaxLeadMs))}
                                  onChange={(event) => setEditScheduleDate(event.target.value)}
                                  required
                                />
                              </label>
                              <label>
                                Time
                                <input
                                  type="time"
                                  value={editScheduleTime}
                                  step={300}
                                  onChange={(event) => setEditScheduleTime(event.target.value)}
                                  required
                                />
                              </label>
                              <span className="scheduled-edit-buttons">
                                <button className="secondary-button" type="submit" disabled={isBusy} aria-busy={isBusy}>
                                  {isBusy ? 'Saving…' : 'Save time'}
                                </button>
                                <button
                                  className="text-action-link"
                                  type="button"
                                  onClick={() => {
                                    setEditingScheduledId('')
                                    setScheduledNotice('')
                                  }}
                                >
                                  Keep current time
                                </button>
                              </span>
                            </form>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
              {accountPage === 'cards' && (
              <div className="account-block">
                <div className="account-block-heading">
                  {cardActivityItems.length > 0 && (
                    <button
                      className="text-action-link account-expand-link"
                      type="button"
                      aria-pressed={expandCardActivity}
                      onClick={() => setExpandCardActivity((current) => !current)}
                    >
                      {expandCardActivity ? 'Collapse' : 'Expand'}
                    </button>
                  )}
                </div>
                {!expandCardActivity && cardActivityItems.some((item) => item.coverThumbUrl) && (
                  <p className="account-thumb-hint">Hover or tap a row to preview the cover.</p>
                )}
                {cardActivityItems.length === 0 ? (
                  <p>No cards sent yet.</p>
                ) : (
                  <>
                    <div className={`account-list${expandCardActivity ? ' is-expanded' : ''}`}>
                      {cardActivityItems.map((item) => (
                        <div
                          className={[
                            'account-row',
                            item.coverThumbUrl ? 'has-cover-thumb' : '',
                            item.cardIds.length > 0 ? 'has-remove' : '',
                            activeCoverThumbId === item.id ? 'is-thumb-open' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          key={item.id}
                          role={item.coverThumbUrl ? 'button' : undefined}
                          tabIndex={item.coverThumbUrl ? 0 : undefined}
                          aria-expanded={item.coverThumbUrl ? activeCoverThumbId === item.id : undefined}
                          aria-label={
                            item.coverThumbUrl
                              ? activeCoverThumbId === item.id
                                ? `${item.title}. Hide cover preview.`
                                : `${item.title}. Show cover preview.`
                              : undefined
                          }
                          onClick={() => {
                            if (!item.coverThumbUrl) {
                              return
                            }
                            setActiveCoverThumbId((current) => (current === item.id ? null : item.id))
                          }}
                          onKeyDown={(event) => {
                            if (!item.coverThumbUrl) {
                              return
                            }
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              setActiveCoverThumbId((current) => (current === item.id ? null : item.id))
                            }
                          }}
                        >
                          <span className="account-row-title">{item.title}</span>
                          <span className="account-row-detail">
                            {expandCardActivity && item.timeline.length > 0 ? item.summary : item.detail}
                          </span>
                          <span className="account-row-status">{item.status}</span>
                          {expandCardActivity && item.timeline.length > 0 ? (
                            <span className="account-row-date account-row-timeline">
                              {item.timeline.map((entry, index) => (
                                <span key={`${entry.at}-${index}`}>
                                  {entry.label} — {formatAccountDate(entry.at)}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="account-row-date">
                              {expandCardActivity ? formatAccountDate(item.createdAt) : formatAccountDay(item.createdAt)}
                            </span>
                          )}
                          {renderDeliveryOpens(item.opens)}
                          {item.openCardId && (
                            <span className="account-row-actions">
                              <button
                                className="text-action-link account-row-open"
                                type="button"
                                disabled={Boolean(openingAccountCardId)}
                                aria-busy={openingAccountCardId === item.openCardId}
                                onKeyDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  void openAccountCard(item.openCardId)
                                }}
                              >
                                {openingAccountCardId === item.openCardId ? 'Opening…' : 'Open & edit'}
                              </button>
                            </span>
                          )}
                          {item.cardIds.length > 0 && (
                            <button
                              className="account-row-remove"
                              type="button"
                              aria-label={`Remove ${item.summary || item.title} from your history`}
                              title="Remove from history"
                              onKeyDown={(event) => event.stopPropagation()}
                              onClick={(event) => {
                                event.stopPropagation()
                                void removeAccountCardRow(item.cardIds)
                              }}
                            >
                              ×
                            </button>
                          )}
                          {item.coverThumbUrl ? (
                            <span className="account-row-thumb" aria-hidden="true">
                              <span className="cover-mark-frame">
                              <img
                                src={item.coverThumbUrl}
                                alt=""
                                loading="lazy"
                                onError={(event) => {
                                  const row = event.currentTarget.closest('.account-row')
                                  row?.classList.remove('has-cover-thumb', 'is-thumb-open')
                                  event.currentTarget.closest('.account-row-thumb')?.remove()
                                  setActiveCoverThumbId((current) => (current === item.id ? null : current))
                                }}
                              />
                              <CoverBrandMark />
                              </span>
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              )}
              {accountPage === 'credits' && (
              <div className="account-block">
                {(accountHistory.creditEvents || []).length === 0 ? (
                  <p>No credit activity yet.</p>
                ) : (
                  <>
                    <div className="account-list">
                      {(accountHistory.creditEvents || []).map((event, index) => (
                        <div className="account-row" key={`${event.createdAt}-${index}`}>
                          <span className="account-row-title">{event.label}</span>
                          <span className="account-row-detail">{creditEventDetail(event)}</span>
                          <span className="account-row-amount">
                            {event.creditsDelta > 0 ? `+${event.creditsDelta}` : event.creditsDelta}
                          </span>
                          <span className="account-row-date">{formatAccountDate(event.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              )}
              {accountPage === 'printed' && (
              <div className="account-block">
                <div className="account-block-heading">
                  {printOrderItems.length > 0 && (
                    <button
                      className="text-action-link account-expand-link"
                      type="button"
                      aria-pressed={expandPrintOrders}
                      onClick={() => setExpandPrintOrders((current) => !current)}
                    >
                      {expandPrintOrders ? 'Collapse' : 'Expand'}
                    </button>
                  )}
                </div>
                {!expandPrintOrders && printOrderItems.some((item) => item.coverThumbUrl) && (
                  <p className="account-thumb-hint">Hover or tap a row to preview the cover.</p>
                )}
                {printOrderItems.length === 0 ? (
                  <p>No printed cards ordered yet.</p>
                ) : (
                  <>
                    <div className={`account-list${expandPrintOrders ? ' is-expanded' : ''}`}>
                      {printOrderItems.map((order) => (
                        <div
                          className={[
                            'account-row',
                            'account-print-order-row',
                            order.coverThumbUrl ? 'has-cover-thumb' : '',
                            activeCoverThumbId === order.id ? 'is-thumb-open' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          key={order.id}
                          role={order.coverThumbUrl ? 'button' : undefined}
                          tabIndex={order.coverThumbUrl ? 0 : undefined}
                          aria-expanded={order.coverThumbUrl ? activeCoverThumbId === order.id : undefined}
                          aria-label={
                            order.coverThumbUrl
                              ? activeCoverThumbId === order.id
                                ? `Order ${order.orderCode}. Hide cover preview.`
                                : `Order ${order.orderCode}. Show cover preview.`
                              : undefined
                          }
                          onClick={() => {
                            if (!order.coverThumbUrl) {
                              return
                            }
                            setActiveCoverThumbId((current) => (current === order.id ? null : order.id))
                          }}
                          onKeyDown={(event) => {
                            if (!order.coverThumbUrl) {
                              return
                            }
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              setActiveCoverThumbId((current) => (current === order.id ? null : order.id))
                            }
                          }}
                        >
                          <span className="account-row-title">Order {order.orderCode}</span>
                          <span className="account-row-detail">{order.detail}</span>
                          <span className="account-row-status">{order.status}</span>
                          <span className="account-row-date">
                            {expandPrintOrders ? formatAccountDate(order.createdAt) : formatAccountDay(order.createdAt)}
                          </span>
                          {order.coverThumbUrl ? (
                            <span className="account-row-thumb" aria-hidden="true">
                              <span className="cover-mark-frame">
                              <img
                                src={order.coverThumbUrl}
                                alt=""
                                loading="lazy"
                                onError={(event) => {
                                  const row = event.currentTarget.closest('.account-row')
                                  row?.classList.remove('has-cover-thumb', 'is-thumb-open')
                                  event.currentTarget.closest('.account-row-thumb')?.remove()
                                  setActiveCoverThumbId((current) => (current === order.id ? null : current))
                                }}
                              />
                              <CoverBrandMark />
                              </span>
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              )}
              {accountHome && renderFeedbackPrompt('account')}
            </>
          )}
        </section>
      )}

      {adminView === 'analytics' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="Site analytics">
          <div className="panel-heading">
            <div>
              <h2>Analytics</h2>
              <p>Today and all-time site activity, revenue, and estimated costs.</p>
            </div>
            <div className="admin-page-actions">
              <button className="text-action-link" type="button" onClick={() => void openTodayReminders()}>
                Today's Reminders
              </button>
              <button
                className="text-action-link"
                type="button"
                disabled={isLoadingAdminMetrics || isLoadingAdminCosts || !accountSession?.token}
                aria-busy={isLoadingAdminMetrics || isLoadingAdminCosts}
                onClick={() => {
                  if (accountSession?.token) {
                    void loadAdminMetrics(accountSession.token)
                    void loadAdminCosts(accountSession.token)
                  }
                }}
              >
                {isLoadingAdminMetrics || isLoadingAdminCosts ? 'Refreshing...' : 'Refresh'}
              </button>
              <button
                className="text-action-link"
                type="button"
                disabled={isBackfillingThumbs || !accountSession?.token}
                aria-busy={isBackfillingThumbs}
                onClick={() => void runCoverThumbBackfill()}
              >
                {isBackfillingThumbs ? 'Backfilling thumbs…' : 'Backfill cover thumbs'}
              </button>
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          {thumbBackfillNotice && <div className="field-notice">{thumbBackfillNotice}</div>}
          <div className="mode-toggle choice-radios admin-metrics-periods" role="radiogroup" aria-label="Analytics period">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: 'Last 7 days' },
                { id: '30d', label: 'Last 30 days' },
                { id: 'ytd', label: 'YTD' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                className={adminMetricsPeriod === tab.id ? 'is-selected' : ''}
                type="button"
                role="radio"
                aria-checked={adminMetricsPeriod === tab.id}
                disabled={isLoadingAdminMetrics || !accountSession?.token}
                onClick={() => void selectAdminMetricsPeriod(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {adminMetricsError && <div className="field-notice">{adminMetricsError}</div>}
          {isLoadingAdminMetrics && !adminMetrics && <p>Loading site analytics...</p>}
          {adminMetrics && (
            <div className="account-block admin-analytics">
              <p className="admin-analytics-note">
                {adminMetricsPeriod === 'today'
                  ? `Today (${adminMetrics.today}, Pacific).`
                  : adminMetricsPeriod === 'ytd'
                    ? `Year to date (${adminMetrics.rangeStart} – ${adminMetrics.rangeEnd}, Pacific).`
                    : `${adminMetrics.rangeStart} – ${adminMetrics.rangeEnd} (Pacific).`}{' '}
                Cards are recorded when first sent.
              </p>
              <div className="welcome-report">
                <h3>Welcome page A/B test</h3>
                <p>Since launch · unique visitors per step · preview links excluded. Paid and other traffic are separate. Purchases are verified paid credit purchases; small counts are not a reliable winner. Test v2 (photo-to-card Version B) started Oct 27, 2026; v1 rows are the earlier test and are not combined.</p>
                {adminMetrics.welcomeExperiment?.length ? <table>
                  <thead><tr><th>Test · version / traffic</th><th>Visitors</th><th>Samples</th><th>Started</th><th>Form</th><th>Created</th><th>Errors</th><th>Revealed</th><th>Send form</th><th>Phone typed</th><th>Code sent</th><th>Confirmed</th><th>Accounts</th><th>Tapped send</th><th>Sent</th><th>Checkout</th><th>Buyers</th><th>Purchase rate</th><th>Revenue</th></tr></thead>
                  <tbody>{adminMetrics.welcomeExperiment.map(row => <tr key={`${row.experiment || 'welcome-v1'}-${row.variant}-${row.source}`}>
                    <td>{(row.experiment || 'welcome-v1').replace('welcome-', '')} · {row.variant.toUpperCase()} · {row.source === 'paid' ? 'Paid' : 'Other'}</td>
                    <td>{row.visitors}</td><td>{row.samples}</td><td>{row.starts}</td><td>{row.forms}</td><td>{row.completed}</td><td>{row.errors}</td><td>{row.revealed ?? 0}</td><td>{row.sendForms ?? 0}</td><td>{row.confirmOpened ?? 0}</td><td>{row.codes ?? 0}</td><td>{row.confirmed ?? 0}</td><td>{row.accounts ?? 0}</td><td>{row.sendAttempts ?? 0}</td><td>{row.sends ?? 0}</td><td>{row.checkouts}</td><td>{row.buyers}</td>
                    <td>{row.visitors ? (100 * row.buyers / row.visitors).toFixed(1) : '0.0'}%</td><td>${(row.revenueCents / 100).toFixed(2)}</td>
                  </tr>)}</tbody>
                </table> : <p>{Array.isArray(adminMetrics.welcomeExperiment) ? 'No measured welcome-page visitors yet.' : 'Welcome experiment reporting is waiting for the API update.'}</p>}
              </div>
              <div className="admin-stat-grid">
                <div>
                  <span>
                    Accounts {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.accounts ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.accounts ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Sends {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.sends ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.sends ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Printed {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.prints ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.prints ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Cards {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.cards ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.cards ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Logins {adminMetricsPeriodLabel}
                    <small> · Active 7d {adminMetrics.totals?.activeUsers7 ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.logins ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Thank-yous {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.thankYous ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.thankYous ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Reviews {adminMetricsPeriodLabel}
                    <small>
                      {' '}
                      · Pending {adminMetrics.totals?.testimonialsPending ?? 0} · Total{' '}
                      {adminMetrics.totals?.testimonials ?? 0}
                    </small>
                  </span>
                  <strong>{adminPeriodStats.testimonials ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Credits spent {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.creditsSpent ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.creditsSpent ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Credits bought {adminMetricsPeriodLabel}
                    <small> · Total {adminMetrics.totals?.creditsPurchased ?? 0}</small>
                  </span>
                  <strong>{adminPeriodStats.creditsPurchased ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Amount paid {adminMetricsPeriodLabel}
                    <small> · Total {formatAdminDollars(adminMetrics.totals?.amountPaid)}</small>
                  </span>
                  <strong>{formatAdminDollars(adminPeriodStats.amountPaid)}</strong>
                </div>
                <div>
                  <span>
                    Left Stripe unpaid {adminMetricsPeriodLabel}
                    <small>
                      {' '}
                      · Total {adminMetrics.totals?.checkoutUnpaid ?? 0}
                      {adminMetrics.totals?.checkoutOpen ? ` · Still open ${adminMetrics.totals.checkoutOpen}` : ''}
                    </small>
                  </span>
                  <strong>{adminPeriodStats.checkoutUnpaid ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Failed sends
                    <small> · All time</small>
                  </span>
                  <strong>{adminMetrics.totals?.failedSends ?? 0}</strong>
                </div>
                <div>
                  <span>
                    Active 30 days
                    <small> · Recent use</small>
                  </span>
                  <strong>{adminMetrics.totals?.activeUsers30 ?? 0}</strong>
                </div>
              </div>
              <div className="admin-daily-table-wrap">
                <table className="admin-daily-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Accounts</th>
                      <th>Sends</th>
                      <th>Printed</th>
                      <th>Logins</th>
                      <th>Thanks</th>
                      <th>Reviews</th>
                      <th className="admin-th-stack">
                        Credits
                        <br />
                        purchased
                      </th>
                      <th className="admin-th-stack">
                        Credits
                        <br />
                        spent
                      </th>
                      <th className="admin-th-stack">
                        Amount
                        <br />
                        paid
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(adminMetrics.daily?.sends || []).map((row, index) => (
                      <tr key={row.day}>
                        <td>{row.day.slice(5)}</td>
                        <td>{adminMetrics.daily?.accounts?.[index]?.count ?? 0}</td>
                        <td>{row.count}</td>
                        <td>{adminMetrics.daily?.prints?.[index]?.count ?? 0}</td>
                        <td>{adminMetrics.daily?.logins?.[index]?.count ?? 0}</td>
                        <td>{adminMetrics.daily?.thankYous?.[index]?.count ?? 0}</td>
                        <td>{adminMetrics.daily?.testimonials?.[index]?.count ?? 0}</td>
                        <td>{adminMetrics.daily?.creditsPurchased?.[index]?.count ?? 0}</td>
                        <td>{adminMetrics.daily?.creditsSpent?.[index]?.count ?? 0}</td>
                        <td>
                          {formatAdminDollars(
                            ((adminMetrics.daily?.amountPaidCents?.[index]?.count ?? 0) as number) / 100,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="account-block admin-costs" aria-label="Estimated costs">
            <div className="admin-analytics-heading">
              <h3>Costs</h3>
              {adminCosts && <small>Pacific days · through {adminCosts.today}</small>}
            </div>
            {adminCostsError && <div className="field-notice">{adminCostsError}</div>}
            {isLoadingAdminCosts && !adminCosts && <p>Loading cost estimates...</p>}
            {adminCosts && (
              <>
                <p className="admin-analytics-note">
                  Estimated spend from what the app did, next to Stripe revenue.{' '}
                  {adminCosts.trackingStartedOn
                    ? `Detailed usage tracking started ${adminCosts.trackingStartedOn}; `
                    : 'Detailed usage tracking starts with the next tracked activity; '}
                  earlier days only include what was already recorded (cards, sends, prints, payments). Genie voice
                  minutes are estimated from session logs.
                </p>
                <div className="admin-stat-grid admin-cost-summary">
                  {adminCostColumns.map((column) => {
                    const summary = adminCosts.summaries[column.id]
                    return (
                      <div key={column.id}>
                        <span>
                          {column.label}
                          <small> · Est. cost</small>
                        </span>
                        <strong>{formatAdminCost(summary.cost)}</strong>
                        <small>
                          Revenue {formatAdminDollars(summary.revenue)} ·{' '}
                          <b className={summary.net < 0 ? 'admin-cost-negative' : 'admin-cost-positive'}>
                            Net {formatAdminSignedDollars(summary.net)}
                          </b>
                        </small>
                        <small>
                          {summary.cardsCreated} cards ·{' '}
                          {summary.costPerCard == null ? 'no cards yet' : `${formatAdminCost(summary.costPerCard)} per card`}
                        </small>
                      </div>
                    )
                  })}
                </div>
                <div className="admin-daily-table-wrap">
                  <table className="admin-daily-table admin-cost-table">
                    <thead>
                      <tr>
                        <th>Category</th>
                        {adminCostColumns.map((column) => (
                          <th key={column.id}>{column.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {adminCosts.categoryInfo.map((category) => (
                        <tr key={category.id}>
                          <td>{category.label}</td>
                          {adminCostColumns.map((column) => {
                            const entry = adminCosts.summaries[column.id].categories[category.id]
                            return (
                              <td key={column.id}>
                                {formatAdminCost(entry?.cost)}
                                <small>
                                  {entry?.units ?? 0} {category.unitLabel}
                                </small>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                      <tr className="admin-cost-total">
                        <td>Est. cost</td>
                        {adminCostColumns.map((column) => (
                          <td key={column.id}>{formatAdminCost(adminCosts.summaries[column.id].cost)}</td>
                        ))}
                      </tr>
                      <tr>
                        <td>Revenue</td>
                        {adminCostColumns.map((column) => (
                          <td key={column.id}>{formatAdminDollars(adminCosts.summaries[column.id].revenue)}</td>
                        ))}
                      </tr>
                      <tr className="admin-cost-total">
                        <td>Net</td>
                        {adminCostColumns.map((column) => {
                          const net = adminCosts.summaries[column.id].net
                          return (
                            <td key={column.id} className={net < 0 ? 'admin-cost-negative' : 'admin-cost-positive'}>
                              {formatAdminSignedDollars(net)}
                            </td>
                          )
                        })}
                      </tr>
                      <tr>
                        <td>Cost per card</td>
                        {adminCostColumns.map((column) => {
                          const perCard = adminCosts.summaries[column.id].costPerCard
                          return <td key={column.id}>{perCard == null ? '—' : formatAdminCost(perCard)}</td>
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
                <h4 className="admin-cost-subheading">Last 30 days</h4>
                <div className="admin-cost-legend">
                  <span className="admin-cost-swatch is-cost" /> Est. cost
                  <span className="admin-cost-swatch is-revenue" /> Revenue
                </div>
                <div className="admin-daily-table-wrap">
                  <table className="admin-daily-table admin-cost-daily">
                    <thead>
                      <tr>
                        <th>Day</th>
                        <th className="admin-cost-bar-head">Cost vs revenue</th>
                        <th>Cost</th>
                        <th>Revenue</th>
                        <th>Net</th>
                        <th>Cards</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const maxValue = Math.max(
                          0.01,
                          ...adminCosts.daily.map((row) => Math.max(row.cost, row.revenue)),
                        )
                        return adminCosts.daily.map((row) => (
                          <tr key={row.day}>
                            <td>
                              {row.day.slice(5)}
                              {!row.tracked && <small title="Before detailed tracking">est.</small>}
                            </td>
                            <td className="admin-cost-bar-cell">
                              <span
                                className="admin-cost-bar is-cost"
                                style={{ width: `${Math.max(1, (row.cost / maxValue) * 100)}%` }}
                              />
                              <span
                                className="admin-cost-bar is-revenue"
                                style={{ width: `${row.revenue > 0 ? Math.max(1, (row.revenue / maxValue) * 100) : 0}%` }}
                              />
                            </td>
                            <td>{formatAdminCost(row.cost)}</td>
                            <td>{formatAdminDollars(row.revenue)}</td>
                            <td className={row.net < 0 ? 'admin-cost-negative' : 'admin-cost-positive'}>
                              {formatAdminSignedDollars(row.net)}
                            </td>
                            <td>{row.cardsCreated}</td>
                          </tr>
                        ))
                      })()}
                    </tbody>
                  </table>
                </div>
                <p className="admin-cost-footnote">
                  Estimates based on list prices; check provider dashboards for exact bills:{' '}
                  {adminCostDashboards.map((dashboard, index) => (
                    <span key={dashboard.url}>
                      {index > 0 && ' · '}
                      <a href={dashboard.url} target="_blank" rel="noreferrer">
                        {dashboard.label}
                      </a>
                    </span>
                  ))}
                  . Days marked “est.” predate detailed tracking. Days before {adminCosts.earliestDay} aren’t counted.
                </p>
              </>
            )}
          </div>
        </section>
      )}

      {adminView === 'reminders' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="Today's reminders">
          <div className="panel-heading">
            <div>
              <h2>Today's Reminders</h2>
              <p>
                {todayReminders
                  ? `Reminder emails sent ${todayReminders.day} (Pacific).`
                  : 'Reminder emails sent today (Pacific).'}
              </p>
            </div>
            <div className="admin-page-actions">
              <button
                className="text-action-link"
                type="button"
                disabled={isLoadingTodayReminders || !accountSession?.token}
                aria-busy={isLoadingTodayReminders}
                onClick={() => accountSession?.token && void loadTodayReminders(accountSession.token)}
              >
                {isLoadingTodayReminders ? 'Refreshing...' : 'Refresh'}
              </button>
              <button className="text-action-link" type="button" onClick={() => void openAdminAnalytics()}>
                Analytics
              </button>
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          {todayRemindersError && <div className="field-notice">{todayRemindersError}</div>}
          {isLoadingTodayReminders && !todayReminders && <p>Loading today’s reminders...</p>}
          {todayReminders && (
            <div className="account-block">
              <p className="admin-analytics-note">
                {todayReminders.emails
                  ? `${todayReminders.emails} reminder email${todayReminders.emails === 1 ? '' : 's'} went to ${todayReminders.accounts} account${todayReminders.accounts === 1 ? '' : 's'}.`
                  : 'No reminder emails have gone out yet today.'}
                {todayReminderNotes(todayReminders).length > 0 && (
                  <span className="admin-reminder-extra">{todayReminderNotes(todayReminders).join(' · ')}</span>
                )}
              </p>
              {todayReminders.items.length > 0 && (
                <div className="admin-reminder-list">
                  {todayReminders.items.map((item) => (
                    <article className="admin-reminder-card" key={item.id}>
                      <h3>{item.subject}</h3>
                      <p className="admin-reminder-meta">
                        {[
                          item.sentLabel,
                          item.accountName,
                          item.phone.startsWith('+') ? formatPhoneNumberDisplay(item.phone) : '',
                          item.to,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p>{item.preview}</p>
                      {item.images && item.images.length > 0 && (
                        <div className="admin-reminder-images">
                          {item.images.map((image) => (
                            <a key={image.src} href={image.src} target="_blank" rel="noreferrer">
                              <img src={image.src} alt={image.alt} />
                            </a>
                          ))}
                        </div>
                      )}
                      {item.facts.length > 0 && <p className="admin-reminder-facts">{item.facts.join(' · ')}</p>}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {adminView === 'artists' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="GCU artist payouts">
          <div className="panel-heading">
            <div>
              <h2>GCU artist payouts</h2>
              <p>
                What each artist is owed for Greeting Card Universe cards sent
                {artistPayouts ? ` (${artistPayouts.centsPerSend}¢ per card)` : ''}. Quarters use Pacific time.
              </p>
            </div>
            <div className="admin-page-actions">
              <button
                className="text-action-link"
                type="button"
                disabled={!artistPayouts || artistPayouts.artists.length === 0}
                onClick={downloadArtistPayoutsCsv}
              >
                Download CSV
              </button>
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          <div className="mode-toggle choice-radios admin-review-filters" role="radiogroup" aria-label="Quarter">
            {(() => {
              const latest = artistPayouts?.currentQuarter || artistPayoutQuarter
              const match = latest.match(/^(\d{4})-Q([1-4])$/)
              if (!match) {
                return null
              }
              const quarters: string[] = []
              let year = Number(match[1])
              let q = Number(match[2])
              for (let i = 0; i < 4; i += 1) {
                quarters.push(`${year}-Q${q}`)
                q -= 1
                if (q === 0) {
                  q = 4
                  year -= 1
                }
              }
              return quarters.map((quarter) => (
                <button
                  key={quarter}
                  className={artistPayoutQuarter === quarter ? 'is-selected' : ''}
                  type="button"
                  role="radio"
                  aria-checked={artistPayoutQuarter === quarter}
                  disabled={isLoadingArtistPayouts || !accountSession?.token}
                  onClick={() => accountSession?.token && void loadArtistPayouts(accountSession.token, quarter)}
                >
                  {quarter.replace('-', ' ')}
                </button>
              ))
            })()}
          </div>
          <div className="account-block">
            {artistPayoutNotice && <div className="field-notice">{artistPayoutNotice}</div>}
            {isLoadingArtistPayouts && !artistPayouts ? (
              <p>Loading payouts...</p>
            ) : artistPayouts && artistPayouts.artists.length === 0 ? (
              <p>No GCU cards sent in {artistPayouts.quarter.replace('-', ' ')}.</p>
            ) : artistPayouts ? (
              <div className="admin-daily-table-wrap">
                <table className="admin-daily-table">
                  <thead>
                    <tr>
                      <th>Artist ID</th>
                      <th>Artist</th>
                      <th>Cards sent</th>
                      <th>Owed</th>
                      <th>GCU Product Ids</th>
                    </tr>
                  </thead>
                  <tbody>
                    {artistPayouts.artists.map((row) => (
                      <tr key={`${row.artistId ?? ''}|${row.artist}|${row.artistUrl || ''}`}>
                        <td>{row.artistId ?? '—'}</td>
                        <td>
                          {row.artistUrl ? (
                            <a href={row.artistUrl} target="_blank" rel="noopener noreferrer">
                              {row.artist}
                            </a>
                          ) : (
                            row.artist
                          )}
                        </td>
                        <td>{row.sends}</td>
                        <td>${(row.cents / 100).toFixed(2)}</td>
                        <td>
                          {artistCardSends(row).map((card, index) => (
                            <span key={card.pid}>
                              {index > 0 ? ', ' : ''}
                              <a href={`https://www.greetingcarduniverse.com/${card.pid}`} target="_blank" rel="noopener noreferrer">
                                {card.pid}
                              </a>
                              {` (${card.sends})`}
                            </span>
                          ))}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td />
                      <td>
                        <strong>Total</strong>
                      </td>
                      <td>
                        <strong>{artistPayouts.totalSends}</strong>
                      </td>
                      <td>
                        <strong>${(artistPayouts.totalCents / 100).toFixed(2)}</strong>
                      </td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </section>
      )}

      {adminView === 'reviews' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="Reviews">
          <div className="panel-heading">
            <div>
              <h2>Reviews</h2>
              <p>Approve reviews to show later, or hide ones you don’t want.</p>
            </div>
            <div className="admin-page-actions">
              <button
                className="text-action-link"
                type="button"
                disabled={isLoadingPendingReviews || !accountSession?.token}
                aria-busy={isLoadingPendingReviews}
                onClick={() => accountSession?.token && void loadAdminReviews(accountSession.token)}
              >
                {isLoadingPendingReviews ? 'Refreshing...' : 'Refresh'}
              </button>
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          <div className="mode-toggle choice-radios admin-review-filters" role="radiogroup" aria-label="Review status">
            {(
              [
                { id: 'pending', label: 'Pending' },
                { id: 'approved', label: 'Approved' },
                { id: 'rejected', label: 'Hidden' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                className={adminReviewStatus === tab.id ? 'is-selected' : ''}
                type="button"
                role="radio"
                aria-checked={adminReviewStatus === tab.id}
                disabled={isLoadingPendingReviews || !accountSession?.token}
                onClick={() => void selectAdminReviewStatus(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="account-block admin-reviews">
            {pendingReviewNotice && <div className="field-notice">{pendingReviewNotice}</div>}
            {reviewThanks && (
              <div className="review-thanks-panel" role="region" aria-label="Send a thank-you email">
                <button
                  className="text-action-link review-thanks-back"
                  type="button"
                  disabled={isSendingReviewThanks}
                  onClick={() => {
                    setReviewThanks(null)
                    setPendingReviewNotice('No email sent.')
                    window.setTimeout(
                      () => document.querySelector('.admin-review-filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                      50,
                    )
                  }}
                >
                  ← Back to reviews
                </button>
                <h3>
                  Send a thank-you email to {reviewThanks.review.name?.trim() || 'this reviewer'}?
                </h3>
                <p className="field-help">
                  To {reviewThanks.review.email}
                  {reviewThanks.review.rating ? ` · ${reviewThanks.review.rating}-star review` : ''}. Edit anything
                  before sending. Replies go to support@card-genie.com.
                </p>
                <figure className="review-thanks-original">
                  <figcaption>
                    {reviewThanks.review.rating ? (
                      <span className="review-stars review-thanks-stars" aria-label={`${reviewThanks.review.rating} out of 5 stars`}>
                        {'★'.repeat(reviewThanks.review.rating)}
                        <span aria-hidden="true">{'★'.repeat(Math.max(0, 5 - reviewThanks.review.rating))}</span>
                      </span>
                    ) : null}
                    <span>
                      {reviewThanks.review.name?.trim() || 'Anonymous'} · {formatAccountDate(reviewThanks.review.createdAt)}
                    </span>
                  </figcaption>
                  <blockquote>{reviewThanks.review.comment}</blockquote>
                </figure>
                <label>
                  Subject
                  <input
                    value={reviewThanks.subject}
                    maxLength={150}
                    onChange={(event) => setReviewThanks((current) => (current ? { ...current, subject: event.target.value } : current))}
                  />
                </label>
                <label>
                  Message
                  <textarea
                    rows={12}
                    value={reviewThanks.message}
                    maxLength={4000}
                    onChange={(event) => setReviewThanks((current) => (current ? { ...current, message: event.target.value } : current))}
                  />
                </label>
                <div className="feedback-actions">
                  <button
                    className="primary-button"
                    type="button"
                    disabled={isSendingReviewThanks || !reviewThanks.subject.trim() || !reviewThanks.message.trim()}
                    aria-busy={isSendingReviewThanks}
                    onClick={() => void sendReviewThanks()}
                  >
                    {isSendingReviewThanks ? 'Sending…' : 'Send email'}
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={isSendingReviewThanks}
                    onClick={() => {
                      setReviewThanks(null)
                      setPendingReviewNotice('No email sent.')
                    }}
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}
            {isLoadingPendingReviews && pendingReviews.length === 0 ? (
              <p>Loading reviews...</p>
            ) : pendingReviews.length === 0 ? (
              <p>
                {adminReviewStatus === 'pending'
                  ? 'No reviews waiting for approval.'
                  : adminReviewStatus === 'approved'
                    ? 'No approved reviews yet.'
                    : 'No hidden reviews.'}
              </p>
            ) : (
              <div className="admin-review-list">
                {pendingReviews.map((review) => (
                  <div className="admin-review-card" key={review.id}>
                    <div className="admin-review-meta">
                      <div className="admin-review-who">
                        <strong>{review.name?.trim() || 'Anonymous'}</strong>
                        {review.rating ? (
                          <span className="review-stars" aria-label={`${review.rating} out of 5 stars`}>
                            {'★'.repeat(review.rating)}
                            <span aria-hidden="true">{'★'.repeat(Math.max(0, 5 - review.rating))}</span>
                          </span>
                        ) : (
                          <span className="admin-review-no-rating">No star rating</span>
                        )}
                      </div>
                      <span>
                        {formatAccountDate(review.createdAt)}
                        {review.source ? ` · ${review.source}` : ''}
                      </span>
                    </div>
                    <p>{review.comment}</p>
                    <p className="review-thanks-status">
                      {review.thankedAt
                        ? `✓ Thank-you email sent ${new Date(review.thankedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
                        : review.email
                          ? `Email on file: ${review.email}`
                          : 'No email on file'}
                    </p>
                    <div className="feedback-actions">
                      {review.email && !review.thankedAt && adminReviewStatus === 'approved' && (
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={updatingReviewId === review.id || isSendingReviewThanks}
                          onClick={() => openReviewThanks(review)}
                        >
                          Send thank-you email
                        </button>
                      )}
                      {adminReviewStatus !== 'approved' && (
                        <button
                          className="primary-button"
                          type="button"
                          disabled={updatingReviewId === review.id}
                          aria-busy={updatingReviewId === review.id}
                          onClick={() => void updatePendingReview(review.id, 'approved')}
                        >
                          {updatingReviewId === review.id ? 'Saving...' : 'Approve'}
                        </button>
                      )}
                      {adminReviewStatus !== 'rejected' && (
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={updatingReviewId === review.id}
                          onClick={() => void updatePendingReview(review.id, 'rejected')}
                        >
                          Hide
                        </button>
                      )}
                      {adminReviewStatus !== 'pending' && (
                        <button
                          className="text-action-link"
                          type="button"
                          disabled={updatingReviewId === review.id}
                          onClick={() => void updatePendingReview(review.id, 'pending')}
                        >
                          Move to pending
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {adminView === 'gallery' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="Cover gallery">
          <div className="panel-heading">
            <div>
              <h2>Cover gallery</h2>
              <p>
                All {cardGalleryTotal || cardGalleryEntries.length} cards created so far, newest first. Tap a cover for
                the large view and inside text.
              </p>
            </div>
            <div className="admin-page-actions">
              <button
                className="text-action-link"
                type="button"
                disabled={isLoadingCardGallery || !accountSession?.token}
                aria-busy={isLoadingCardGallery}
                onClick={() => accountSession?.token && void loadCardGallery(accountSession.token)}
              >
                {isLoadingCardGallery ? 'Refreshing...' : 'Refresh'}
              </button>
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          <div className="account-block">
            {cardGalleryNotice && <div className="field-notice">{cardGalleryNotice}</div>}
            {isLoadingCardGallery && cardGalleryEntries.length === 0 ? (
              <p>Loading covers...</p>
            ) : cardGalleryEntries.length === 0 ? (
              <p>No cards found yet.</p>
            ) : (
              <div className="admin-gallery-grid">
                {cardGalleryEntries.map((entry) => {
                  const label = [entry.recipientName, entry.occasion].filter(Boolean).join(' · ') || 'Card cover'
                  return (
                    <button
                      key={entry.id}
                      className="admin-gallery-tile"
                      type="button"
                      onClick={() => openGalleryCard(entry.id)}
                      aria-label={`Open ${label}`}
                    >
                      {entry.coverThumbUrl ? (
                        <span className="cover-mark-frame">
                          <img src={entry.coverThumbUrl} alt="" loading="lazy" />
                          <CoverBrandMark />
                        </span>
                      ) : (
                        <span className="admin-gallery-missing">No cover</span>
                      )}
                      <span className="admin-gallery-caption">
                        <strong>{entry.recipientName || 'Unknown'}</strong>
                        <span>{formatAccountDate(entry.createdAt)}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {selectedGalleryCardId && (
            <div
              className="admin-gallery-lightbox-backdrop"
              role="presentation"
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  closeGalleryCard()
                }
              }}
            >
              <div
                className="admin-gallery-lightbox"
                role="dialog"
                aria-modal="true"
                aria-label="Card cover and inside text"
                onTouchStart={onGalleryLightboxTouchStart}
                onTouchEnd={onGalleryLightboxTouchEnd}
                onTouchCancel={() => {
                  gallerySwipeStartRef.current = null
                }}
              >
                {renderGalleryLightboxToolbar(true)}
                {cardGalleryNotice ? <div className="field-notice">{cardGalleryNotice}</div> : null}
                {isLoadingGalleryDetail ? (
                  <p className="admin-gallery-lightbox-loading">
                    <span className="admin-gallery-spinner" aria-hidden="true" />
                    Loading card…
                  </p>
                ) : galleryDetail ? (
                  <div className="admin-gallery-lightbox-body">
                    <div className="admin-gallery-lightbox-cover">
                      {galleryDetail.coverUrl || galleryDetail.coverThumbUrl ? (
                        <span className="cover-mark-frame">
                          <img
                            src={
                              galleryCoverFailed || !galleryDetail.coverUrl
                                ? galleryDetail.coverThumbUrl || galleryDetail.coverUrl
                                : galleryDetail.coverUrl
                            }
                            alt=""
                            onError={() => {
                              if (!galleryCoverFailed && galleryDetail.coverUrl && galleryDetail.coverThumbUrl) {
                                setGalleryCoverFailed(true)
                              }
                            }}
                          />
                          <CoverBrandMark />
                        </span>
                      ) : (
                        <p>No cover image available.</p>
                      )}
                      {(!galleryDetail.hasFullCover || galleryCoverFailed) && galleryDetail.coverThumbUrl ? (
                        <p className="admin-gallery-lightbox-note">Showing saved thumbnail — full cover has expired.</p>
                      ) : null}
                    </div>
                    <div className="admin-gallery-lightbox-copy">
                      <h3>
                        {galleryDetail.recipientName || 'Unknown recipient'}
                        {galleryDetail.occasion ? ` · ${galleryDetail.occasion}` : ''}
                      </h3>
                      <p className="admin-gallery-lightbox-meta">
                        {galleryDetail.senderName ? `From ${galleryDetail.senderName} · ` : ''}
                        {formatAccountDate(galleryDetail.createdAt)}
                      </p>
                      <dl className="admin-gallery-facts">
                        <div>
                          <dt>Card sent</dt>
                          <dd>{galleryDetail.sent ? 'Yes' : 'No'}</dd>
                        </div>
                        <div>
                          <dt>Sent via</dt>
                          <dd>
                            {galleryDetail.sent
                              ? (galleryDetail.sentVia || [])
                                  .map((method) => (method === 'text' ? 'Text' : method === 'email' ? 'Email' : method))
                                  .join(' · ') || 'Unknown'
                              : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt>Photo used</dt>
                          <dd>
                            {galleryDetail.photoUsed === true
                              ? galleryDetail.photoCount && galleryDetail.photoCount > 1
                                ? `Yes (${galleryDetail.photoCount})`
                                : 'Yes'
                              : galleryDetail.photoUsed === false
                                ? 'No'
                                : 'Unknown'}
                          </dd>
                        </div>
                        <div>
                          <dt>Came from</dt>
                          <dd>{channelLabel(galleryDetail.trafficChannel) || 'Unknown'}</dd>
                        </div>
                        {(galleryDetail.trafficSource ||
                          galleryDetail.trafficMedium ||
                          galleryDetail.trafficCampaign ||
                          galleryDetail.trafficTerm ||
                          galleryDetail.referrerHost) && (
                          <div>
                            <dt>Campaign</dt>
                            <dd>
                              {[
                                galleryDetail.trafficSource,
                                galleryDetail.trafficMedium,
                                galleryDetail.trafficCampaign,
                                galleryDetail.trafficTerm ? `term: ${galleryDetail.trafficTerm}` : '',
                                galleryDetail.referrerHost ? `ref: ${galleryDetail.referrerHost}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </dd>
                          </div>
                        )}
                        {galleryDetail.tone ? (
                          <div>
                            <dt>Tone</dt>
                            <dd>{galleryDetail.tone}</dd>
                          </div>
                        ) : null}
                        {galleryImageStyleLabel(galleryDetail.imageStyle) ? (
                          <div>
                            <dt>Image style</dt>
                            <dd>{galleryImageStyleLabel(galleryDetail.imageStyle)}</dd>
                          </div>
                        ) : null}
                        {galleryLengthLabel(galleryDetail.length) ? (
                          <div>
                            <dt>Length</dt>
                            <dd>{galleryLengthLabel(galleryDetail.length)}</dd>
                          </div>
                        ) : null}
                        <div className="admin-gallery-facts-wide">
                          <dt>Shopper Notes</dt>
                          <dd>{galleryDetail.keyDetails?.trim() || '—'}</dd>
                        </div>
                        <div>
                          <dt>Credits used</dt>
                          <dd>{Number.isFinite(galleryDetail.creditsUsed) ? galleryDetail.creditsUsed : '—'}</dd>
                        </div>
                        <div>
                          <dt>Credits purchased</dt>
                          <dd>
                            {Number.isFinite(galleryDetail.creditsPurchased) ? galleryDetail.creditsPurchased : '—'}
                          </dd>
                        </div>
                      </dl>
                      {galleryDetail.recordAvailable ? (
                        <div className="admin-gallery-inside">
                          {galleryDetail.greeting ? <p className="admin-gallery-greeting">{galleryDetail.greeting}</p> : null}
                          {galleryDetail.message
                            ? galleryDetail.message.split(/\n+/).map((paragraph, index) => (
                                <p key={`${galleryDetail.id}-p-${index}`}>{paragraph}</p>
                              ))
                            : (
                              <p className="admin-gallery-lightbox-note">No inside message stored on this card.</p>
                            )}
                          {galleryDetail.eventDetails ? (
                            <pre className="admin-gallery-event-details">{galleryDetail.eventDetails}</pre>
                          ) : null}
                          {galleryDetail.closing || galleryDetail.signature ? (
                            <p className="admin-gallery-signoff">
                              {galleryDetail.closing ? (
                                <>
                                  {galleryDetail.closing}
                                  <br />
                                </>
                              ) : null}
                              {galleryDetail.signature || null}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="admin-gallery-lightbox-note">
                          Inside text is only available while the live card record is still stored (about 30 days).
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p>Unable to load this card.</p>
                )}
                {renderGalleryLightboxToolbar()}
              </div>
            </div>
          )}
        </section>
      )}
      {adminView === 'history' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="Card history">
          <div className="panel-heading">
            <div>
              <h2>Card history</h2>
              <p>Every card created, revised, or saved in the last 7 days, with the shopper’s inputs.</p>
            </div>
            <div className="admin-page-actions">
              <button
                className="text-action-link"
                type="button"
                disabled={isLoadingCardHistory || !accountSession?.token}
                aria-busy={isLoadingCardHistory}
                onClick={() => accountSession?.token && void loadCardHistory(accountSession.token)}
              >
                {isLoadingCardHistory ? 'Refreshing...' : 'Refresh'}
              </button>
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          <div className="mode-toggle choice-radios admin-history-filters" role="radiogroup" aria-label="Activity type">
            {(
              [
                { id: '', label: 'All' },
                { id: 'generate', label: 'Created' },
                { id: 'refine-image', label: 'Cover redo' },
                { id: 'refine-copy', label: 'Message redo' },
                { id: 'save', label: 'Saved' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id || 'all'}
                className={cardHistoryKind === tab.id ? 'is-selected' : ''}
                type="button"
                role="radio"
                aria-checked={cardHistoryKind === tab.id}
                disabled={isLoadingCardHistory || !accountSession?.token}
                onClick={() => void selectCardHistoryKind(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <form
            className="admin-history-search"
            onSubmit={(event) => {
              event.preventDefault()
              if (accountSession?.token) {
                void loadCardHistory(accountSession.token)
              }
            }}
          >
            <input
              type="search"
              value={cardHistoryQuery}
              onChange={(event) => setCardHistoryQuery(event.target.value)}
              placeholder="Search recipient, occasion, or phone"
              aria-label="Search card history"
            />
            <button className="secondary-button" type="submit" disabled={isLoadingCardHistory}>
              Search
            </button>
          </form>
          <div className="account-block admin-reviews">
            {cardHistoryNotice && <div className="field-notice">{cardHistoryNotice}</div>}
            {isLoadingCardHistory && cardHistoryEntries.length === 0 ? (
              <p>Loading card history...</p>
            ) : cardHistoryEntries.length === 0 ? (
              <p>No card activity in the last 7 days{cardHistoryQuery.trim() || cardHistoryKind ? ' for this filter' : ''}.</p>
            ) : (
              <div className="admin-review-list">
                {cardHistoryEntries.map((entry) => {
                  const kindLabel =
                    entry.kind === 'generate'
                      ? 'Created'
                      : entry.kind === 'refine-image'
                        ? 'Cover redo'
                        : entry.kind === 'refine-copy'
                          ? 'Message redo'
                          : 'Saved'
                  const peopleLabel =
                    entry.peopleOnCover === 'from-photos'
                      ? 'People from photos'
                      : entry.peopleOnCover === 'described'
                        ? 'People described'
                        : entry.peopleOnCover === 'none'
                          ? 'No people'
                          : ''
                  const isExpanded = expandedCardHistoryId === entry.id
                  const fields: Array<[string, string | undefined]> = [
                    ['Recipient', entry.details.recipientName],
                    ['Relation', entry.details.recipientType],
                    ['From', entry.details.senderName],
                    ['Occasion', entry.details.occasion],
                    ['Tone', entry.details.tone],
                    ['Length', galleryLengthLabel(entry.details.length) || entry.details.length],
                    ['Image style', galleryImageStyleLabel(entry.details.imageStyle) || 'AI chooses'],
                    ['What should the card say or show', entry.details.keyDetails],
                    ['Change requested', entry.refinement],
                    ['Photos uploaded', entry.photoCount ? String(entry.photoCount) : 'None'],
                    ['Phone', entry.phone],
                    ['Card ID', entry.cardId],
                    [
                      'Opened',
                      (entry.opens || [])
                        .filter((open) => open.tracked || open.firstOpenedAt)
                        .map(
                          (open) =>
                            `${open.destination}: ${open.firstOpenedAt ? `Opened ${formatOpenedAt(open.firstOpenedAt)}` : 'Not opened yet'}`,
                        )
                        .join(' · '),
                    ],
                  ]
                  return (
                    <div className="admin-review-card admin-history-card" key={entry.id}>
                      <div className="admin-review-meta">
                        <strong>
                          {entry.details.recipientName || 'Unknown recipient'}
                          {entry.details.occasion ? ` · ${entry.details.occasion}` : ''}
                        </strong>
                        <span>
                          {kindLabel}
                          {entry.status === 'failed' ? ' (failed)' : ''}
                          {peopleLabel ? ` · ${peopleLabel}` : ''}
                          {' · '}
                          {formatAccountDate(entry.at)}
                        </span>
                      </div>
                      <button
                        className="text-action-link"
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => void toggleCardHistoryEntry(entry.id, entry.hasImage)}
                      >
                        {isExpanded ? 'Hide details' : 'View details'}
                      </button>
                      {isExpanded && (
                        <div className="admin-history-details">
                          {entry.hasImage && (
                            <div className="admin-history-cover">
                              {cardHistoryImageUrls[entry.id] ? (
                                <img src={cardHistoryImageUrls[entry.id]} alt="Generated cover" />
                              ) : (
                                <p>Loading cover...</p>
                              )}
                            </div>
                          )}
                          <dl>
                            {fields
                              .filter(([, value]) => value && value.trim())
                              .map(([label, value]) => (
                                <div key={label}>
                                  <dt>{label}</dt>
                                  <dd>{value}</dd>
                                </div>
                              ))}
                            {entry.message && (
                              <div>
                                <dt>Inside message</dt>
                                <dd className="admin-history-message">{entry.message}</dd>
                              </div>
                            )}
                            {entry.error && (
                              <div>
                                <dt>Error</dt>
                                <dd>{entry.error}</dd>
                              </div>
                            )}
                          </dl>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {adminView === 'shoppers' && isAdmin && !isRecipientView && (
        <section className="account-page admin-page" aria-label="Shopper orders">
          <div className="panel-heading">
            <div>
              <h2>Shopper Orders</h2>
              <p>
                {selectedShopperId
                  ? 'This shopper’s account: cards and sends, credit activity, and printed cards.'
                  : 'Every shopper account. Shoppers with printed cards awaiting a shipment email are listed first.'}
              </p>
            </div>
            <div className="admin-page-actions">
              {selectedShopperId ? (
                <button className="text-action-link" type="button" onClick={closeShopperHistory}>
                  All shoppers
                </button>
              ) : (
                <button
                  className="text-action-link"
                  type="button"
                  disabled={isLoadingAdminShoppers || !accountSession?.token}
                  aria-busy={isLoadingAdminShoppers}
                  onClick={() => accountSession?.token && void loadAdminShoppers(accountSession.token)}
                >
                  {isLoadingAdminShoppers ? 'Refreshing...' : 'Refresh'}
                </button>
              )}
              <button className="secondary-button account-back" type="button" onClick={closeAdminView}>
                Back to account
              </button>
            </div>
          </div>
          {adminShoppersNotice && <div className="field-notice">{adminShoppersNotice}</div>}
          {!selectedShopperId && (
            <>
              <form
                className="admin-history-search"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (accountSession?.token) {
                    void loadAdminShoppers(accountSession.token)
                  }
                }}
              >
                <input
                  type="search"
                  value={adminShopperQuery}
                  onChange={(event) => setAdminShopperQuery(event.target.value)}
                  placeholder="Search name, email, phone, or order #"
                  aria-label="Search shoppers"
                />
                <button className="secondary-button" type="submit" disabled={isLoadingAdminShoppers}>
                  Search
                </button>
              </form>
              <div className="account-block">
                {isLoadingAdminShoppers && adminShoppers.length === 0 ? (
                  <p>Loading shoppers...</p>
                ) : adminShoppers.length === 0 ? (
                  <p>No shoppers found.</p>
                ) : (
                  <div className="account-list admin-shopper-list">
                    {adminShoppers.map((shopper) => (
                      <button
                        className="account-row admin-shopper-row"
                        type="button"
                        key={shopper.id}
                        onClick={() => void openShopperHistory(shopper.id)}
                      >
                        <span className="account-row-title">
                          {shopper.preferredName || shopper.mailingAddress?.name || 'No name'}
                        </span>
                        <span className="account-row-detail">
                          {[formatPhoneNumberDisplay(shopper.phoneE164), shopper.email].filter(Boolean).join(' · ')}
                        </span>
                        <span className="account-row-status">
                          {shopper.printsPending > 0
                            ? `${shopper.printsPending} print${shopper.printsPending === 1 ? '' : 's'} to ship`
                            : `${shopper.cardsCount} card${shopper.cardsCount === 1 ? '' : 's'} · ${shopper.printsCount} printed`}
                        </span>
                        <span className="account-row-date">
                          {formatAccountDay(shopper.lastUsedAt || shopper.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
          {selectedShopperId && isLoadingShopperHistory && <p>Loading shopper...</p>}
          {selectedShopperId && shopperHistory && (
            <>
              {selectedShopperId !== 'recipient-keepsakes' && (
                <>
              <div className="account-block account-profile-block">
                <h3>Shopper details</h3>
                <dl className="admin-shopper-details">
                  <div>
                    <dt>First name</dt>
                    <dd>{shopperHistory.account?.preferredName || '—'}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{shopperHistory.account?.email || '—'}</dd>
                  </div>
                  <div>
                    <dt>Mailing address</dt>
                    <dd>{formatAccountMailingAddress(shopperHistory.account?.mailingAddress) || '—'}</dd>
                  </div>
                  <div>
                    <dt>Joined</dt>
                    <dd>{formatAccountDate(shopperHistory.account?.createdAt) || '—'}</dd>
                  </div>
                </dl>
              </div>
              <div className="account-summary">
                <div>
                  <span>Credits now</span>
                  <strong>{shopperHistory.account?.creditBalance ?? 0}</strong>
                </div>
                <div>
                  <span>Purchased</span>
                  <strong>{shopperHistory.account?.creditsPurchased ?? 0}</strong>
                </div>
                <div>
                  <span>Spent</span>
                  <strong>{shopperHistory.account?.creditsSpent ?? 0}</strong>
                </div>
                <div>
                  <span>Phone</span>
                  <strong>{formatPhoneNumberDisplay(shopperHistory.phoneE164 || '')}</strong>
                </div>
              </div>
              <div className="account-block">
                <h3>Recipients</h3>
                {(shopperHistory.recipients || []).length === 0 ? (
                  <p>No saved recipients yet.</p>
                ) : (
                  <div className="account-list">
                    {(shopperHistory.recipients || []).map((recipient) => (
                      <div className="account-row" key={recipient.id}>
                        <span className="account-row-title">
                          {recipient.name}
                          {recipient.relation ? ` (${recipient.relation})` : ''}
                        </span>
                        <span className="account-row-detail admin-recipient-detail">
                          {[
                            [recipient.phoneE164 ? formatPhoneNumberDisplay(recipient.phoneE164) : '', recipient.email]
                              .filter(Boolean)
                              .join(' · '),
                            recipient.mailingAddress ? formatAccountMailingAddress(recipient.mailingAddress) : '',
                            recipient.birthday ? `Birthday: ${formatRecipientDate(recipient.birthday)}` : '',
                            recipient.anniversary ? `Anniversary: ${formatRecipientDate(recipient.anniversary)}` : '',
                            recipient.notes ? `Notes: ${recipient.notes}` : '',
                          ]
                            .filter(Boolean)
                            .join('\n') || 'No contact info saved'}
                        </span>
                        <span className="account-row-status">
                          {recipient.cardsCount} card{recipient.cardsCount === 1 ? '' : 's'}
                          {recipient.photoCount ? ` · ${recipient.photoCount} photo${recipient.photoCount === 1 ? '' : 's'}` : ''}
                        </span>
                        <span className="account-row-date">
                          {recipient.lastSentAt
                            ? `${recipient.lastOccasion ? `${recipient.lastOccasion} · ` : ''}${formatAccountDay(recipient.lastSentAt)}`
                            : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="account-block">
                <h3>Cards and sends</h3>
                {shopperCardActivityItems.length === 0 ? (
                  <p>No cards sent yet.</p>
                ) : (
                  <div className="account-list is-expanded">
                    {shopperCardActivityItems.map((item) => (
                      <div className="account-row" key={item.id}>
                        <span className="account-row-title">{item.title}</span>
                        <span className="account-row-detail">
                          {item.timeline.length > 0 ? item.summary : item.detail}
                        </span>
                        <span className="account-row-status">{item.status}</span>
                        {item.timeline.length > 0 ? (
                          <span className="account-row-date account-row-timeline">
                            {item.timeline.map((entry, index) => (
                              <span key={`${entry.at}-${index}`}>
                                {entry.label} — {formatAccountDate(entry.at)}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="account-row-date">{formatAccountDate(item.createdAt)}</span>
                        )}
                        {renderDeliveryOpens(item.opens)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="account-block">
                <h3>Credit activity</h3>
                {(shopperHistory.creditEvents || []).length === 0 ? (
                  <p>No credit activity yet.</p>
                ) : (
                  <div className="account-list">
                    {(shopperHistory.creditEvents || []).map((event, index) => (
                      <div className="account-row" key={`${event.createdAt}-${index}`}>
                        <span className="account-row-title">{event.label}</span>
                        <span className="account-row-detail">{creditEventDetail(event)}</span>
                        <span className="account-row-amount">
                          {event.creditsDelta > 0 ? `+${event.creditsDelta}` : event.creditsDelta}
                        </span>
                        <span className="account-row-date">{formatAccountDate(event.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
                </>
              )}
              <div className="account-block">
                <h3>Printed cards</h3>
                {shopperPrintOrderItems.length === 0 ? (
                  <p>No printed cards ordered yet.</p>
                ) : (
                  <div className="account-list">
                    {shopperPrintOrderItems.map((order) => {
                      const draft = shipmentDraftFor(order)
                      const canSend = Boolean(draft.shipDate && draft.gcuOrderNumber.trim() && order.shopperEmail)
                      const isBusy = shipmentBusyOrder === order.orderCode
                      return (
                        <div
                          className="account-row account-print-order-row admin-print-order-row"
                          key={order.id}
                        >
                          <span className="account-row-title">Order {order.orderCode}</span>
                          <span className="account-row-detail">{order.detail}</span>
                          <span className="account-row-status">
                            {order.shipmentEmailSentAt ? 'shipped' : order.status}
                          </span>
                          <span className="account-row-date">{formatAccountDate(order.createdAt)}</span>
                          <div className="admin-shipment-fields">
                            <label>
                              Ship date
                              <input
                                type="date"
                                value={draft.shipDate}
                                disabled={isBusy}
                                onChange={(event) =>
                                  setShipmentDrafts((current) => ({
                                    ...current,
                                    [order.orderCode]: { ...draft, shipDate: event.target.value },
                                  }))
                                }
                                onBlur={() => void saveShipmentFields(order)}
                              />
                            </label>
                            <label>
                              GCU order #
                              <input
                                type="text"
                                value={draft.gcuOrderNumber}
                                maxLength={80}
                                disabled={isBusy}
                                onChange={(event) =>
                                  setShipmentDrafts((current) => ({
                                    ...current,
                                    [order.orderCode]: { ...draft, gcuOrderNumber: event.target.value },
                                  }))
                                }
                                onBlur={() => void saveShipmentFields(order)}
                              />
                            </label>
                            <div className="admin-shipment-action">
                              {order.shipmentEmailScheduledFor ? (
                                <>
                                  <span className="admin-shipment-sent">
                                    Email scheduled: {formatPacificSendTime(order.shipmentEmailScheduledFor)}
                                  </span>
                                  <button
                                    className="text-action-link"
                                    type="button"
                                    disabled={!canSend || isBusy}
                                    aria-busy={isBusy}
                                    onClick={() => void sendShipmentEmail(order, 'now')}
                                  >
                                    {isBusy ? 'Working…' : 'Send now'}
                                  </button>
                                  <button
                                    className="text-action-link"
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void sendShipmentEmail(order, 'cancel')}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  className="text-action-link"
                                  type="button"
                                  disabled={!canSend || isBusy}
                                  aria-busy={isBusy}
                                  title={
                                    canSend
                                      ? order.shipmentEmailSentAt
                                        ? `Email ${order.shopperEmail} again now`
                                        : `Email ${order.shopperEmail} at 10 AM PT on the ship date`
                                      : order.shopperEmail
                                        ? 'Fill in the ship date and GCU order # first'
                                        : 'This order has no shopper email'
                                  }
                                  onClick={() =>
                                    void sendShipmentEmail(order, order.shipmentEmailSentAt ? 'now' : 'schedule')
                                  }
                                >
                                  {isBusy
                                    ? 'Working…'
                                    : order.shipmentEmailSentAt
                                      ? 'Resend shipment email'
                                      : 'Schedule shipment email (10 AM PT)'}
                                </button>
                              )}
                              <span className="admin-shipment-sent">
                                Email sent: {order.shipmentEmailSentAt ? formatAccountDate(order.shipmentEmailSentAt) : '—'}
                              </span>
                            </div>
                            {shipmentNotices[order.orderCode] && (
                              <p className="admin-shipment-notice">{shipmentNotices[order.orderCode]}</p>
                            )}
                          </div>
                          {order.coverThumbUrl ? (
                            <button
                              className="text-action-link admin-print-thumb-toggle"
                              type="button"
                              onClick={() =>
                                setActiveCoverThumbId((current) => (current === order.id ? null : order.id))
                              }
                            >
                              {activeCoverThumbId === order.id ? 'Hide cover' : 'Show cover'}
                            </button>
                          ) : null}
                          {order.coverThumbUrl && activeCoverThumbId === order.id ? (
                            <span className="admin-print-thumb">
                              <span className="cover-mark-frame">
                                <img src={order.coverThumbUrl} alt={`Order ${order.orderCode} cover`} loading="lazy" />
                                <CoverBrandMark />
                              </span>
                            </span>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {onRemindersPath && !isRecipientView && !showAccountPage && (
        <section className="account-page reminders-page" aria-labelledby="reminders-heading">
          {accountSession ? (
            <>
              <div className="panel-heading">
                <div>
                  <h2 id="reminders-heading">{onRemindersPlan ? 'Yearly plan' : 'My Reminders'}</h2>
                  <p>
                    {onRemindersPlan ? (
                      <>
                        $10 per year (less than $1 a month) for 100 dates.
                        <span className="reminders-plan-line">$24 per year ($2 a month) for 500 dates.</span>
                        <span className="reminders-plan-line">A yearly plan is a one-time charge. It does not renew on its own.</span>
                      </>
                    ) : (
                      'Birthdays, anniversaries, and the other dates you want remembered.'
                    )}
                  </p>
                </div>
                <a className="secondary-button account-back" href={onRemindersPlan ? '/reminders' : '/account'}>{onRemindersPlan ? 'Back to reminders' : 'Back to account'}</a>
              </div>
              <RemindersPanel apiUrl={apiUrl} token={accountSession.token} phone={accountSession.phoneE164} />
            </>
          ) : (
            <p>Loading your dates…</p>
          )}
        </section>
      )}

      <section className={`workspace ${isRecipientView ? 'recipient-workspace' : ''} ${showProofPanel ? '' : 'is-form-only'} ${card && !detailsOpen ? 'is-details-collapsed' : ''} ${card && detailsOpen ? 'is-details-open' : ''} ${showAccountPage || adminView || onRemindersPath || onAccountPath ? 'is-hidden' : ''}`.trim()}>
        {!isRecipientView && (
          <form
            ref={createFormRef}
            className={`card-panel form-panel${highlightInvalidFields ? ' is-validated' : ''}${card && !detailsOpen ? ' is-collapsed' : ''}`}
            noValidate
            onSubmit={generateCard}
            onChange={() => trackLanding('form_start')}
          >
          <div className="panel-heading">
            <div>
              <h2>Tell us about the card</h2>
              {card ? (
                <>
                  <p className="detail-summary">
                    {details.occasion.trim() || 'Card'} for {details.recipientName.trim() || 'them'}
                    {details.senderName.trim() ? `, from ${details.senderName.trim()}` : ''}
                  </p>
                  <button
                    className="text-action-link detail-edit-toggle"
                    type="button"
                    onClick={() => setDetailsOpen((current) => !current)}
                  >
                    {detailsOpen ? 'Hide details' : 'Edit details'}
                  </button>
                </>
              ) : (
                <p>
                  Fill in the fields below. Genie turns your ideas and optional photos into one-of-a-kind artwork and a
                  personal message.
                </p>
              )}
            </div>
          </div>

          {showCardInterview && (
            <div
              className="card-interview-panel"
              aria-label={interviewMode === 'chat' ? 'Chat with Genie' : 'Ask Genie'}
            >
              <button
                className="card-interview-close"
                type="button"
                onClick={closeCardInterview}
                aria-label={interviewMode === 'chat' ? 'Close chat with Genie' : 'Close Ask Genie'}
              >
                ×
              </button>
              {lampGeniePhase && (
                <div className={`lamp-genie-status is-${lampGeniePhase}`} role="status" aria-live="polite">
                  <span className="lamp-genie-status-art" aria-hidden="true">
                    {lampGeniePhase === 'preparing' && <img src={loaderWishImageUrl} alt="" />}
                    {lampGeniePhase === 'speaking' && (
                      <span className="lamp-genie-wave">
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    {lampGeniePhase === 'thinking' && <span className="genie-thinking-spinner" />}
                    {(lampGeniePhase === 'get-ready' ||
                      lampGeniePhase === 'your-turn' ||
                      lampGeniePhase === 'listening') && (
                      <span className="lamp-genie-mic">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="3" width="6" height="11" rx="3" />
                          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                        </svg>
                      </span>
                    )}
                  </span>
                  <span className="lamp-genie-status-text">
                    <strong>{lampGeniePhaseCopy[lampGeniePhase].title}</strong>
                    <span>{lampGeniePhaseCopy[lampGeniePhase].hint}</span>
                  </span>
                </div>
              )}
              <div className="card-interview-thread" aria-live="polite" ref={interviewThreadRef}>
                {interviewMessages.map((entry, index) => (
                  <div
                    className={`card-interview-bubble is-${entry.role}`}
                    key={`${entry.role}-${index}-${entry.content.slice(0, 12)}`}
                  >
                    <span className="card-interview-role">
                      {entry.role === 'assistant'
                        ? interviewMode === 'chat'
                          ? 'Genie'
                          : 'Ask Genie'
                        : 'You'}
                    </span>
                    <p>{entry.content}</p>
                  </div>
                ))}
                {interviewMode === 'chat' &&
                  interviewVoiceLoop &&
                  Boolean(interviewDraft.trim()) &&
                  isInterviewListening && (
                    <div className="card-interview-bubble is-user is-live" aria-live="polite">
                      <span className="card-interview-role">You</span>
                      <p>{interviewDraft.trim()}</p>
                    </div>
                  )}
                {((isInterviewing && !isInterviewSpeaking) ||
                  (interviewMode === 'chat' && isInterviewThinking && !lampGeniePhase)) && (
                    <div className="card-interview-bubble is-assistant is-thinking" role="status">
                      <span className="card-interview-role">
                        {interviewMode === 'chat' ? 'Genie' : 'Ask Genie'}
                      </span>
                      <p>
                        <span className="genie-thinking-spinner" aria-hidden="true" />
                        {interviewMessages.length === 0 ? 'Rubbing the lamp…' : 'Genie is thinking…'}
                      </p>
                    </div>
                  )}
              </div>
              <label className="card-interview-compose">
                Your reply
                <textarea
                  className="card-interview-input"
                  rows={4}
                  value={interviewDraft}
                  disabled={isInterviewing || isInterviewSpeaking}
                  onChange={(event) => {
                    const value = event.target.value
                    interviewBaseDraftRef.current = value
                    interviewLatestDraftRef.current = value
                    setInterviewDraft(value)
                    if (interviewVoiceLoopRef.current) {
                      scheduleVoiceAutoSend()
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void sendCardInterview()
                    }
                  }}
                  placeholder={
                    lampGeniePhase === 'preparing'
                      ? 'Genie will say hello first…'
                      : lampGeniePhase === 'your-turn'
                        ? 'Talk now — or type your reply here.'
                        : isInterviewListening
                      ? 'Genie is listening. Pause when you finish a thought — or type here.'
                      : isInterviewSpeaking
                        ? 'Genie is speaking…'
                        : interviewVoiceLoop
                          ? 'Your turn is next — or type here while you wait.'
                          : "Example: I'd like to send a birthday card to Jamie from Alex and Sam for their surprise party last weekend. We had a great time, specially enjoyed the swimming and BBQing in the backyard."
                  }
                />
              </label>
              <div className="card-interview-actions">
                {pendingHearGenieText && interviewMode === 'chat' && !interviewComplete && (
                  <button
                    className="primary-button"
                    type="button"
                    onClick={hearPendingGenie}
                  >
                    Hear Genie
                  </button>
                )}
                {interviewMode === 'chat' && interviewVoiceLoop && (
                  <button
                    className="secondary-button card-interview-mic is-listening"
                    type="button"
                    onClick={turnOffLampGenieMic}
                  >
                    Turn off mic
                  </button>
                )}
                {interviewMicSupported && !interviewComplete && interviewMode === 'chat' && !interviewVoiceLoop && !pendingHearGenieText && (
                  <button
                    className="secondary-button card-interview-mic"
                    type="button"
                    onClick={startLampGenieRealtimeSession}
                  >
                    Talk to Genie again
                  </button>
                )}
                {interviewMicSupported && !interviewComplete && !interviewVoiceLoop && interviewMode !== 'chat' && (
                  <button
                    className={`secondary-button card-interview-mic${isInterviewListening ? ' is-listening' : ''}`}
                    type="button"
                    disabled={isInterviewing}
                    aria-pressed={isInterviewListening}
                    onClick={() => {
                      if (isInterviewListening) {
                        stopInterviewListening()
                        setInterviewNotice('Mic paused. Tap I’m done when your reply looks right.')
                      } else {
                        void (async () => {
                          setInterviewNotice('Allow the microphone so Genie can hear you…')
                          const micAccess = await ensureMicrophoneAccess({
                            holdStream: preferStreamInterviewListen(),
                          })
                          if (micAccess === 'denied') {
                            setInterviewNotice(
                              'Microphone permission is needed to talk to Genie. You can still type your reply.',
                            )
                            return
                          }
                          startInterviewListening({ announce: true })
                        })()
                      }
                    }}
                  >
                    {isInterviewListening ? 'Listening…' : 'Answer'}
                  </button>
                )}
                {!interviewComplete && !interviewVoiceLoop && (
                  <button
                    className="primary-button"
                    type="button"
                    disabled={isInterviewing || (!interviewDraft.trim() && !isInterviewListening)}
                    aria-busy={isInterviewing}
                    onClick={() => void sendCardInterview()}
                  >
                    {isInterviewing ? 'Genie is thinking…' : 'I’m done'}
                  </button>
                )}
                {interviewComplete && (
                  <button className="secondary-button" type="button" onClick={closeCardInterview}>
                    Hide {interviewMode === 'chat' ? 'Lamp Genie' : 'Ask Genie'}
                  </button>
                )}
                <button className="text-action-link" type="button" onClick={resetCardInterview}>
                  Start over
                </button>
              </div>
              {interviewMode === 'chat' && isAdmin && (
                <div className="card-interview-voice">
                  <div className="card-interview-voice-bar">
                    <p>
                      Lamp Genie voice: <strong>{lampGenieVoiceLabel(lampGenieVoice)}</strong>
                    </p>
                    <button
                      className="text-action-link"
                      type="button"
                      onClick={() => setShowLampVoicePicker((open) => !open)}
                    >
                      {showLampVoicePicker ? 'Hide voices' : 'Try voices'}
                    </button>
                  </div>
                  {showLampVoicePicker && (
                    <div className="card-interview-voice-picker" role="list">
                      {lampGenieVoiceOptions.map((option) => {
                        const isSelected = option.id === lampGenieVoice
                        const isPreviewing = previewingLampVoice === option.id
                        return (
                          <div
                            className={`card-interview-voice-option${isSelected ? ' is-selected' : ''}`}
                            key={option.id}
                            role="listitem"
                          >
                            <div>
                              <strong>{option.label}</strong>
                              <span>{option.blurb}</span>
                            </div>
                            <div className="card-interview-voice-option-actions">
                              <button
                                className="secondary-button"
                                type="button"
                                disabled={Boolean(previewingLampVoice) || isInterviewing}
                                onClick={() => void previewLampGenieVoice(option.id)}
                              >
                                {isPreviewing ? 'Playing…' : 'Preview'}
                              </button>
                              <button
                                className="primary-button"
                                type="button"
                                disabled={isSelected}
                                onClick={() => chooseLampGenieVoice(option.id)}
                              >
                                {isSelected ? 'Selected' : 'Use this voice'}
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
              {interviewNotice && !(lampGeniePhase && routineLampGenieNotices.has(interviewNotice)) && (
                <p
                  className={`card-interview-notice${
                    interviewComplete
                      ? ' is-success'
                      : isInterviewSpeaking
                        ? ' is-speaking'
                        : isInterviewListening
                          ? ' is-listening'
                          : ''
                  }`}
                >
                  {interviewNotice}
                </p>
              )}
              {prefersPhotoSave && interviewMode === 'chat' && !interviewComplete && (
                <p className="card-interview-stay-awake-hint">
                  On Chrome, Genie keeps one mic session for the whole chat. After you talk, wait a couple
                  seconds for your words to appear. Low Power Mode can still dim the screen.
                </p>
              )}
            </div>
          )}

          <div className="field-grid">
            <label>
              From
              <input
                required
                value={details.senderName}
                onChange={(event) => {
                  senderNameClearedByShopperRef.current = !event.target.value.trim()
                  updateDetails('senderName', event.target.value)
                  if (card && !signatureEditedByShopperRef.current) {
                    setCardSignature(event.target.value.trim() || null)
                  }
                }}
                placeholder="Example: your name"
              />
            </label>

            <label className="recipient-name-field" ref={recipientFieldRef}>
              To
              <input
                value={details.recipientName}
                onChange={(event) => {
                  updateDetails('recipientName', event.target.value)
                  setSelectedRecipientId('')
                  setShowRecipientSuggestions(true)
                }}
                onFocus={() => setShowRecipientSuggestions(true)}
                onBlur={(event) => {
                  const input = event.currentTarget
                  handleRecipientNameBlur(input.value)
                  window.setTimeout(() => {
                    if (document.activeElement !== input) {
                      setShowRecipientSuggestions(false)
                    }
                  }, 150)
                }}
                onKeyDown={(event) => {
                  const listOpen = showRecipientSuggestions && recipientSuggestions.length > 0
                  if (event.key === 'Escape') {
                    setShowRecipientSuggestions(false)
                  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    if (!listOpen) {
                      setShowRecipientSuggestions(true)
                      return
                    }
                    const step = event.key === 'ArrowDown' ? 1 : -1
                    setActiveSuggestionIndex((current) =>
                      current < 0 && step < 0
                        ? recipientSuggestions.length - 1
                        : (current + step + recipientSuggestions.length) % recipientSuggestions.length,
                    )
                  } else if (event.key === 'Enter' && listOpen && recipientSuggestions[activeSuggestionIndex]) {
                    event.preventDefault()
                    void applySavedRecipient(recipientSuggestions[activeSuggestionIndex])
                  }
                }}
                placeholder={savedRecipients.length ? 'Type or pick a saved recipient' : 'Example: Jamie'}
                autoComplete="off"
                role="combobox"
                aria-autocomplete="list"
                aria-controls="recipient-suggestions"
                aria-expanded={showRecipientSuggestions && recipientSuggestions.length > 0}
                aria-activedescendant={
                  recipientSuggestions[activeSuggestionIndex]
                    ? `recipient-suggestion-${recipientSuggestions[activeSuggestionIndex].id}`
                    : undefined
                }
              />
              {showRecipientSuggestions && recipientSuggestions.length > 0 && (
                <ul
                  id="recipient-suggestions"
                  className="recipient-suggestions"
                  role="listbox"
                  aria-label="Saved recipients"
                >
                  {recipientSuggestions.map((recipient, index) => (
                    <li
                      key={recipient.id}
                      id={`recipient-suggestion-${recipient.id}`}
                      role="option"
                      aria-selected={index === activeSuggestionIndex}
                      ref={(element) => {
                        if (element && index === activeSuggestionIndex) {
                          element.scrollIntoView({ block: 'nearest' })
                        }
                      }}
                    >
                      <button
                        type="button"
                        tabIndex={-1}
                        className={index === activeSuggestionIndex ? 'is-active' : undefined}
                        onPointerDown={(event) => {
                          if (event.pointerType === 'mouse') {
                            event.preventDefault()
                          }
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => void applySavedRecipient(recipient)}
                      >
                        <strong>{recipient.name}</strong>
                        <span>
                          {[
                            recipient.relation,
                            recipient.lastOccasion ? `last: ${recipient.lastOccasion}` : '',
                            recipient.photoCount ? `${recipient.photoCount} photo${recipient.photoCount === 1 ? '' : 's'}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </label>
          </div>

          <div className="field-grid">
            <label className="recipient-name-field">
              Occasion
              <input
                required
                value={details.occasion}
                onChange={(event) => {
                  updateDetails('occasion', event.target.value)
                  setShowOccasionSuggestions(true)
                }}
                onFocus={() => setShowOccasionSuggestions(true)}
                onBlur={(event) => {
                  const input = event.currentTarget
                  window.setTimeout(() => {
                    if (document.activeElement !== input) setShowOccasionSuggestions(false)
                  }, 150)
                }}
                onKeyDown={(event) => {
                  const listOpen = showOccasionSuggestions && occasionSuggestions.length > 0
                  if (event.key === 'Escape') {
                    setShowOccasionSuggestions(false)
                  } else if (listOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                    event.preventDefault()
                    const step = event.key === 'ArrowDown' ? 1 : -1
                    setActiveOccasionIndex((current) =>
                      current < 0 && step < 0
                        ? occasionSuggestions.length - 1
                        : (current + step + occasionSuggestions.length) % occasionSuggestions.length,
                    )
                  } else if (event.key === 'Enter' && listOpen && occasionSuggestions[activeOccasionIndex]) {
                    event.preventDefault()
                    pickOccasion(occasionSuggestions[activeOccasionIndex])
                  }
                }}
                placeholder="Start typing: birthday, thank you…"
                autoComplete="off"
                role="combobox"
                aria-autocomplete="list"
                aria-controls="occasion-suggestions"
                aria-expanded={showOccasionSuggestions && occasionSuggestions.length > 0}
                aria-activedescendant={
                  occasionSuggestions[activeOccasionIndex] ? `occasion-suggestion-${activeOccasionIndex}` : undefined
                }
              />
              {showOccasionSuggestions && occasionSuggestions.length > 0 && (
                <ul id="occasion-suggestions" className="recipient-suggestions occasion-suggestions" role="listbox" aria-label="Occasions">
                  {occasionSuggestions.map((label, index) => (
                    <li key={label} id={`occasion-suggestion-${index}`} role="option" aria-selected={index === activeOccasionIndex}>
                      <button
                        type="button"
                        tabIndex={-1}
                        className={index === activeOccasionIndex ? 'is-active' : undefined}
                        onPointerDown={(event) => {
                          if (event.pointerType === 'mouse') event.preventDefault()
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => pickOccasion(label)}
                      >
                        <strong>{label}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </label>

            <label>
              {relationFieldLabel}
              <input
                value={details.recipientType}
                onChange={(event) => updateDetails('recipientType', event.target.value)}
                placeholder="Example: my daughter, my best friend"
              />
            </label>
          </div>

          <div className="field-grid">
            <label>
              Tone
              <select value={details.tone} onChange={(event) => updateDetails('tone', event.target.value)}>
                {toneOptions.map((tone) => (
                  <option key={tone}>{tone}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="style-field">
            <div className="style-field-header">
              <label htmlFor="image-style">Image style</label>
              <a
                className="style-lookbook-link"
                href="/styles/"
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
                  event.preventDefault()
                  openStylePicker()
                }}
              >
                See what's possible
              </a>
            </div>
            <select
              id="image-style"
              value={details.imageStyle}
              onChange={(event) => updateDetails('imageStyle', event.target.value)}
            >
              {styleOptions.map((style) => (
                <option key={style}>{style}</option>
              ))}
            </select>
            {styleNotice && (
              <p className="style-picked-notice" role="status">
                {styleNotice}
              </p>
            )}
            {showStylePicker && createPortal(
              <div className="style-picker-backdrop" onClick={closeStylePicker}>
                <div
                  className="style-picker"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="style-picker-title"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="style-picker-header">
                    <h2 id="style-picker-title">Pick an image style</h2>
                    <button className="style-picker-close" type="button" aria-label="Close" onClick={closeStylePicker}>
                      ×
                    </button>
                  </div>
                  <div className="style-picker-grid">
                    {styleOptions.map((style) => {
                      const isSelected = details.imageStyle === style
                      const sample = styleSampleFiles[style]
                      return (
                        <button
                          key={style}
                          type="button"
                          className={`style-picker-option${isSelected ? ' is-selected' : ''}${sample ? '' : ' is-ai'}`}
                          aria-pressed={isSelected}
                          onClick={() => pickImageStyle(style)}
                        >
                          {sample ? (
                            <img src={`${import.meta.env.BASE_URL}styles/${sample}`} alt="" loading="lazy" />
                          ) : (
                            <span className="style-picker-ai-art" aria-hidden="true">
                              <img src={`${import.meta.env.BASE_URL}logo-mark.png`} alt="" />
                            </span>
                          )}
                          <span className="style-picker-name">
                            {sample ? style : 'AI chooses'}
                            {!sample && <small>Genie picks the style that fits your card best.</small>}
                          </span>
                          {isSelected && <span className="style-picker-check">✓ Selected</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>,
              document.body,
            )}
          </div>

          <label className="key-details-field">
            {keyDetailsFieldLabel}
            <span className="field-help">
              {isInvitationCard
                ? 'Share the event details. Genie puts them inside the invitation.'
                : 'Share a message, describe a picture, or both.'}
            </span>
            <textarea
              required
              rows={7}
              value={details.keyDetails}
              onChange={(event) => updateDetails('keyDetails', event.target.value)}
              placeholder={
                isInvitationCard
                  ? 'What you\u2019re celebrating, who\u2019s hosting, the date and time, the place, and how guests should RSVP.'
                  : keyDetailsExampleFor(details.occasion)
              }
            />
          </label>

          <div className="reference-photos-field">
            <span className="field-title">Add photos of people to include (optional)</span>
            <p className="field-help" id="reference-photos-help">
              Want someone you know in the artwork? Add a clear close-up of each person, and Genie will draw
              them into the scene you described. No photo? Describe how they look above.
            </p>
            {referencePhotos.length > 0 && (
              <ul className="reference-photo-list">
                {referencePhotos.map((photo) => (
                  <li key={photo.id}>
                    <img src={photo.dataUrl} alt="" />
                    <button
                      type="button"
                      onClick={() => removeReferencePhoto(photo.id)}
                      aria-label={`Remove ${photo.name}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {referencePhotos.length < maxReferencePhotos && (
              <div className="reference-photo-actions">
                <input
                  id="reference-photos"
                  className="reference-photo-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  aria-describedby="reference-photos-help"
                  onChange={(event) => void addReferencePhotos(event)}
                />
                <label
                  className={`reference-photo-add${isAddingPhotos ? ' is-busy' : ''}`}
                  htmlFor="reference-photos"
                  aria-busy={isAddingPhotos}
                >
                  {isAddingPhotos ? 'Adding photos...' : 'Add a photo'}
                </label>
                {isAddingPhotos && (
                  <span className="photo-add-timer" role="status" aria-live="polite">
                    <span className="photo-add-clock" aria-hidden="true" />
                    {`${Math.floor(photoAddElapsed / 60)}:${String(photoAddElapsed % 60).padStart(2, '0')}`}
                  </span>
                )}
              </div>
            )}
            {referencePhotoNotice && <div className="field-notice">{referencePhotoNotice}</div>}
            {accountSession && referencePhotos.length > 0 && (
              <label className="recipient-photo-optin">
                <input
                  type="checkbox"
                  checked={saveRecipientPhotosOptIn}
                  onChange={(event) => setSaveRecipientPhotosOptIn(event.target.checked)}
                />
                <span>
                  Save {referencePhotos.length === 1 ? 'this photo' : 'these photos'} to{' '}
                  {details.recipientName.trim() ? `${details.recipientName.trim()}’s` : 'this recipient’s'} saved
                  details when you send or print this card. Only you can see them, and you can delete them anytime
                  in your account.
                </span>
              </label>
            )}
          </div>

          {error && (
            <div className="error-message" role="alert">
              {error}
              {isPhotoRejection(error) && referencePhotos.length > 0 && !isGenerating && (
                <div className="photo-rejection-actions">
                  <button className="secondary-button" type="button" onClick={retryWithoutPhotos}>
                    Try without the photo{referencePhotos.length > 1 ? 's' : ''}
                  </button>
                  <button className="text-action-link" type="button" onClick={chooseDifferentPhoto}>
                    Choose a different photo
                  </button>
                </div>
              )}
            </div>
          )}

          {!card && (
            <button className="primary-button" type="submit" disabled={isGenerating} aria-busy={isGenerating}>
              {isGenerating ? 'Creating a little magic...' : 'Create this card'}
            </button>
          )}
          {isGenerating && (
            <p className="generate-scroll-hint">Your card is taking shape below.</p>
          )}
          {card && (coverDetailChanges.length > 0 || insideDetailChanges.length > 0) && (
            <div className="detail-update-actions">
              <p>These details changed after the card was made.</p>
              {coverDetailChanges.length > 0 && (
                <button
                  className="primary-button cost-button"
                  type="button"
                  disabled={isRefiningImage}
                  aria-busy={isRefiningImage}
                  onClick={() => void refineImage()}
                >
                  {isRefiningImage ? (
                    'Updating cover...'
                  ) : (
                    <>
                      <span>Update cover</span>
                      <span className="button-points">{coverRevisionCost} credit</span>
                    </>
                  )}
                </button>
              )}
              {insideDetailChanges.length > 0 && (
                <button
                  className="primary-button cost-button"
                  type="button"
                  disabled={isRefiningCopy}
                  aria-busy={isRefiningCopy}
                  onClick={() => void refineCopy(insideUpdateRequest)}
                >
                  {isRefiningCopy ? (
                    'Updating inside...'
                  ) : (
                    <>
                      <span>Update inside wording</span>
                      <span className="button-points">{aiCopyCost} credit</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </form>
        )}

        {showProofPanel && <section ref={previewPanelRef} className={`card-panel preview-panel ${isRecipientView ? 'recipient-preview-panel' : ''}`}>
          {!isRecipientView && (
            <div className="panel-heading proof-heading">
              <div>
                {showSendActions && !showEditor && (
                  <button className="secondary-button" type="button" onClick={replayAnimation}>
                    Watch the reveal again
                  </button>
                )}
                {showEditor && <h2>Revise your card</h2>}
              </div>
              {!isGenerating &&
                !isRefiningImage &&
                !isRefiningCopy &&
                card &&
                showEditor &&
                editorHasChanges && (
                  <button
                    className="secondary-button revise-top-button"
                    type="button"
                    onClick={acceptEditorChanges}
                  >
                    Accept changes
                  </button>
                )}
            </div>
          )}

          {isGenerating && (
            <div className="creative-loader" role="status" aria-live="polite">
              <div className="wish-loader" aria-hidden="true">
                <div className="wish-halo" />
                <img
                  className="wish-art"
                  src={loaderWishImageUrl}
                  alt=""
                  onError={(event) => {
                    const img = event.currentTarget
                    img.style.visibility = 'hidden'
                    if (img.dataset.retried) {
                      return
                    }
                    img.dataset.retried = '1'
                    const retry = new Image()
                    retry.onload = () => {
                      img.src = retry.src
                      img.style.visibility = ''
                    }
                    retry.src = `${loaderWishImageUrl}?retry=${Date.now()}`
                  }}
                />
                <svg className="wish-sparks" viewBox="0 0 500 814" fill="none">
                  <defs>
                    <filter id="spark-glow" x="-80%" y="-80%" width="260%" height="260%">
                      <feGaussianBlur stdDeviation="1.4" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                    <filter id="wisp-blur" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="0.7" />
                    </filter>
                  </defs>
                  <g className="wisps" filter="url(#wisp-blur)">
                    <path className="wisp wisp-1" d="M70 572C110 532 145 507 125 477C90 447 75 427 100 402C170 367 310 357 400 307C445 272 430 247 350 220C240 190 125 177 132 137C140 97 230 67 285 30" />
                    <path className="wisp wisp-2" d="M82 570C122 527 158 500 138 472C102 442 88 422 114 396C182 360 322 350 412 300C456 266 440 240 360 214C250 184 138 170 145 130C154 90 242 60 296 26" />
                    <path className="wisp wisp-3" d="M58 574C96 538 132 514 112 484C78 454 64 434 88 408C158 374 298 364 388 314C434 280 418 254 338 226C228 196 114 184 120 144C128 106 218 74 274 36" />
                    <path className="wisp wisp-4" d="M100 402C170 367 310 357 400 307C445 272 430 247 350 220C240 190 125 177 132 137" />
                    <path className="wisp wisp-5" d="M68 580C88 552 120 527 118 500C110 480 88 470 78 457" />
                  </g>
                  <g className="sparks" filter="url(#spark-glow)">
                    <path className="spark spark-1" d="M248 24 249.3 28.7 254 30 249.3 31.3 248 36 246.7 31.3 242 30 246.7 28.7Z" />
                    <path className="spark spark-2" d="M286 100 287.5 105.5 293 107 287.5 108.5 286 114 284.5 108.5 279 107 284.5 105.5Z" />
                    <path className="spark spark-3" d="M214 166 215.8 172.2 222 174 215.8 175.8 214 182 212.2 175.8 206 174 212.2 172.2Z" />
                    <path className="spark spark-4" d="M304 244 305.5 249.5 311 251 305.5 252.5 304 258 302.5 252.5 297 251 302.5 249.5Z" />
                    <path className="spark spark-5" d="M236 324 237.3 328.7 242 330 237.3 331.3 236 336 234.7 331.3 230 330 234.7 328.7Z" />
                    <path className="spark spark-6" d="M318 400 319.8 406.2 326 408 319.8 409.8 318 416 316.2 409.8 310 408 316.2 406.2Z" />
                    <path className="spark spark-7" d="M176 470 177.1 473.9 181 475 177.1 476.1 176 480 174.9 476.1 171 475 174.9 473.9Z" />
                    <path className="spark spark-8" d="M252 670 253.3 674.7 258 676 253.3 677.3 252 682 250.7 677.3 246 676 250.7 674.7Z" />
                    <path className="spark spark-9" d="M348 704 349.1 707.9 353 709 349.1 710.1 348 714 346.9 710.1 343 709 346.9 707.9Z" />
                    <path className="spark spark-10" d="M152 644 153.3 648.7 158 650 153.3 651.3 152 656 150.7 651.3 146 650 150.7 648.7Z" />
                    <path className="spark spark-11" d="M268 48 269.1 51.9 273 53 269.1 54.1 268 58 266.9 54.1 263 53 266.9 51.9Z" />
                    <path className="spark spark-12" d="M228 220 228.9 223.1 232 224 228.9 224.9 228 228 227.1 224.9 224 224 227.1 223.1Z" />
                    <path className="spark spark-13" d="M292 340 293.3 344.7 298 346 293.3 347.3 292 352 290.7 347.3 286 346 290.7 344.7Z" />
                    <path className="spark spark-14" d="M210 408 211.5 413.5 217 415 211.5 416.5 210 422 208.5 416.5 203 415 208.5 413.5Z" />
                    <circle className="spark spark-15" cx="274" cy="142" r="2.2" />
                    <circle className="spark spark-16" cx="242" cy="282" r="1.8" />
                    <circle className="spark spark-17" cx="300" cy="462" r="1.7" />
                  </g>
                </svg>
              </div>
              <span className="loader-kicker">Creating a little magic</span>
              <h3 key={activeGenerationStep}>{generationSteps[activeGenerationStep].label}…</h3>
              <div
                className="generation-progress"
                role="progressbar"
                aria-label="Card progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(generationProgress)}
              >
                <div className="generation-progress-fill" style={{ width: `${generationProgress}%` }} />
              </div>
              <div className="generation-progress-meta">
                <span>
                  Step {activeGenerationStep + 1} of {generationSteps.length}
                </span>
                <span>{Math.round(generationProgress)}%</span>
              </div>
              <ul className="generation-steps">
                {generationSteps.map((entry, index) => (
                  <li
                    key={entry.label}
                    className={
                      index < activeGenerationStep ? 'is-done' : index === activeGenerationStep ? 'is-active' : ''
                    }
                  >
                    {entry.label}
                  </li>
                ))}
              </ul>
              <p className="loader-note">This could take up to a minute. You can leave and come back, the card will be waiting for you.</p>
            </div>
          )}

          {isLoadingSharedCard && (
            <div className="empty-state" role="status" aria-live="polite">
              <div className="sparkle">
                <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" />
              </div>
              <h3>Loading your card</h3>
              <p>Opening the shared greeting card.</p>
            </div>
          )}

          {error && !isGenerating && !isLoadingSharedCard && <div className="error-message">{error}</div>}

          {!isGenerating && !isLoadingSharedCard && !card && (
            <div className="empty-state">
              <div className="sparkle">
                <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" />
              </div>
              <h3>No card yet</h3>
              <p>Fill in the form, then create your card.</p>
            </div>
          )}

          {!isGenerating && card && (
            <>
              {!showEditor && (
                <>
              {showCompletionNote && (
                <div className="completion-note">
                  Your card is ready. Take a look.
                </div>
              )}

              {step === 'envelope' && (
                <button className="proof-stage envelope-scene" type="button" onClick={flipEnvelope}>
                  <div className="envelope">
                    <div className="envelope-front-face">
                      <img className="envelope-stamp" src={stampSrc} alt="" aria-hidden="true" />
                      <span className="envelope-from">From {cardSignatureLabel}</span>
                      <span className={`envelope-front-address ${envelopeAddressSize}`.trim()}>
                        {envelopeAddress}
                      </span>
                    </div>
                  </div>
                  <span className="envelope-prompt">Reveal your card</span>
                </button>
              )}

              {step === 'envelopeFlip' && (
                <div className="proof-stage envelope-scene" aria-live="polite">
                  <div className="envelope is-flipping">
                    <div className="envelope-front-face">
                      <img className="envelope-stamp" src={stampSrc} alt="" aria-hidden="true" />
                      <span className="envelope-from">From {cardSignatureLabel}</span>
                      <span className={`envelope-front-address ${envelopeAddressSize}`.trim()}>
                        {envelopeAddress}
                      </span>
                    </div>
                    <div className="envelope-back-face">
                      <div className="envelope-back" />
                      <div className="envelope-liner" />
                      <div className="envelope-flap envelope-flap-static" />
                      <div className="envelope-body" />
                    </div>
                  </div>
                  <span className="envelope-prompt envelope-prompt-placeholder" aria-hidden="true">
                    Reveal your card
                  </span>
                </div>
              )}

              {(step === 'envelopeBack' || step === 'opening') && (
                <div
                  className={`proof-stage envelope-scene${step === 'opening' ? ' opening-scene' : ''}`}
                  aria-live="polite"
                >
                  <div className="opening-stack">
                    <div className={`envelope envelope-static${step === 'opening' ? ' is-opening' : ''}`}>
                      <div className="envelope-back-face is-static">
                        <div className="envelope-back" />
                        <div className="envelope-body">
                          {step === 'opening' ? <small aria-hidden="true"></small> : null}
                        </div>
                      </div>
                      <div className="envelope-liner" />
                      <div className={`envelope-flap${step === 'opening' ? '' : ' envelope-flap-static'}`} />
                    </div>
                    {step === 'opening' && (
                      <>
                        <div className="card-sleeve">
                          <div className={coverPreviewClass('sleeve-card')}>
                            <img
                              src={previewCoverSrc}
                              alt={`Front of card for ${recipientLabel}`}
                              data-watermarked={coverPreviewBaked ? 'true' : undefined}
                            />
                            <CoverBrandMark />
                          </div>
                        </div>
                        <div className="envelope-pocket" />
                      </>
                    )}
                  </div>
                  <span className="envelope-prompt envelope-prompt-placeholder" aria-hidden="true">
                    Reveal your card
                  </span>
                </div>
              )}

              {step === 'front' && (
                <button
                  className={`proof-stage card-reveal front-reveal${coverLocked ? ' is-cover-locked' : ''}`}
                  type="button"
                  onClick={() => {
                    if (coverLocked) {
                      if (coverVideoStatus === 'needsTap') startCoverVideo()
                      return
                    }
                    setStep('inside')
                  }}
                  aria-label={coverLocked ? `Card for ${recipientLabel} is playing` : `Show inside of card for ${recipientLabel}`}
                >
                  <div className={coverPreviewClass('card-cover-frame')}>
                    {hasCoverVideo && coverVideoSrc ? (
                      <>
                        <video
                          key={coverVideoSrc}
                          ref={coverVideoRef}
                          src={coverVideoSrc}
                          poster={previewCoverSrc}
                          aria-label={`Front of card for ${recipientLabel}`}
                          autoPlay
                          muted
                          playsInline
                          preload="auto"
                          onPlaying={() => setCoverVideoStatus('playing')}
                          onEnded={(event) => {
                            setCoverVideoDone(true)
                            event.currentTarget.loop = true
                            void event.currentTarget.play().catch(() => {})
                          }}
                          onError={() => setCoverVideoFailed(true)}
                        />
                        {coverVideoStatus === 'loading' ? (
                          <span className="cover-video-status" role="status">
                            <span className="cover-video-spinner" aria-hidden="true" />
                            Bringing your card to life…
                          </span>
                        ) : null}
                        {coverVideoStatus === 'needsTap' ? (
                          <span className="cover-video-status cover-video-tap">
                            <span className="cover-video-play" aria-hidden="true" />
                            Tap to play your card
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <img
                        src={previewCoverSrc}
                        alt={`Front of card for ${recipientLabel}`}
                        data-watermarked={coverPreviewBaked ? 'true' : undefined}
                      />
                    )}
                    <CoverBrandMark />
                  </div>
                </button>
              )}

              {step === 'cardOpening' && (
                <div className="proof-stage card-open-scene" aria-live="polite">
                  <div className="card-open-stage">
                    <div className={`open-card-message ${messageDensity}`}>
                      {insideGreeting && <span>{insideGreeting}</span>}
                      <div className="message-paragraphs">
                        {messageParagraphs.map((paragraph) => (
                          <p key={paragraph}>{paragraph}</p>
                        ))}
                      </div>
                      {cardClosing ? <div className="card-closing">{cardClosing}</div> : null}
                      <div className="card-signature">{cardSignatureLabel}</div>
                    </div>
                    <div className={coverPreviewClass('card-opening-cover')}>
                      <img
                        src={previewCoverSrc}
                        alt={`Opening card cover for ${recipientLabel}`}
                        data-watermarked={coverPreviewBaked ? 'true' : undefined}
                      />
                      <CoverBrandMark />
                    </div>
                  </div>
                </div>
              )}

              {step === 'inside' && (
                <button
                  className="proof-stage card-open-scene is-static-inside"
                  type="button"
                  onClick={() => setStep('front')}
                  aria-label={`Show cover of card for ${recipientLabel}`}
                >
                  <div className="open-card">
                    <div className={`open-card-message ${messageDensity}`}>
                      {insideGreeting && <span>{insideGreeting}</span>}
                      <div className="message-paragraphs">
                        {messageParagraphs.map((paragraph) => (
                          <p key={paragraph}>{paragraph}</p>
                        ))}
                      </div>
                      {cardClosing ? <div className="card-closing">{cardClosing}</div> : null}
                      <div className="card-signature">{cardSignatureLabel}</div>
                    </div>
                  </div>
                </button>
              )}

              {(step === 'front' || step === 'inside') && (
                <nav className="card-view-toggle" aria-label="Card view">
                  <button
                    className={step === 'front' ? 'is-selected' : ''}
                    type="button"
                    onClick={() => setStep('front')}
                  >
                    Cover
                  </button>
                  <span aria-hidden="true">|</span>
                  <button
                    className={step === 'inside' ? 'is-selected' : ''}
                    type="button"
                    onClick={() => setStep('inside')}
                    disabled={coverLocked}
                  >
                    Inside
                  </button>
                </nav>
              )}
              {hasCoverVideo && (step === 'front' || step === 'inside') && renderCoverVideoSaveActions()}
              {!isRecipientView &&
                step === 'inside' &&
                card?.messageVariants?.short &&
                card.messageVariants.medium &&
                card.messageVariants.long && (
                  <div className="message-length-picker" aria-label="Message length">
                    <div className="mode-toggle message-length-toggle choice-radios" role="radiogroup" aria-label="Choose message length">
                      {messageLengthChoices.map((choice) => (
                        <button
                          key={choice.id}
                          className={selectedMessageLengthId === choice.id ? 'is-selected' : ''}
                          type="button"
                          role="radio"
                          aria-checked={selectedMessageLengthId === choice.id}
                          onClick={(event) => {
                            event.stopPropagation()
                            selectMessageLength(choice.id)
                          }}
                        >
                          {choice.label}
                        </button>
                      ))}
                    </div>
                    <p className="message-length-hint">
                      {isPrintOrderOpen ? (
                        <>
                          Printing uses the{' '}
                          <strong className="print-order-length-label">
                            {selectedMessageLengthLabel.toLowerCase()}
                          </strong>{' '}
                          message shown above.
                        </>
                      ) : (
                        'Message Length — pick the one you like.'
                      )}
                    </p>
                  </div>
                )}
              {showCoverWatermark &&
                !showEditor &&
                (step === 'front' || step === 'inside' || step === 'opening' || step === 'cardOpening') && (
                <p className="cover-watermark-note">
                  <span>A preview watermark is shown on the cover.</span>
                  <span>It will not appear on the card sent.</span>
                </p>
              )}
              {showSendActions && isRecipientView && (
                <div className="proof-actions">
                  <button className="secondary-button" type="button" onClick={replayAnimation}>
                    Watch the reveal again
                  </button>
                </div>
              )}
              {isRecipientView && (step === 'front' || step === 'inside') && (
                <aside className="recipient-invite" aria-label="Say thanks or make a card">
                  {(keepsakeResult || hasViewedInside || step === 'inside') && (
                    <div className="recipient-keepsake">
                      {keepsakeResult === 'success' ? (
                        <>
                          <h3>Your keepsake is on its way</h3>
                          <p role="status">
                            Thank you! We’re printing your card and will mail it from Northern California. Watch your
                            email for your order confirmation.
                          </p>
                        </>
                      ) : (
                        <>
                          <span className="recipient-keepsake-kicker">Want this card mailed to you?</span>
                          <h3>Just $5, shipping included.</h3>
                          <p>We’ll print your card from {senderLabel} on premium cardstock and mail it.</p>
                          {keepsakeResult === 'cancel' && !showKeepsakeForm && (
                            <p className="recipient-keepsake-note" role="status">
                              Checkout canceled. No payment was taken.
                            </p>
                          )}
                          {!showKeepsakeForm ? (
                            <button
                              className="primary-button recipient-keepsake-button"
                              type="button"
                              onClick={() => {
                                setShowKeepsakeForm(true)
                                setKeepsakeResult('')
                                setKeepsakeNotice('')
                                setKeepsakeShipTo((current) =>
                                  current.name.trim()
                                    ? current
                                    : { ...current, name: String(sharedCard?.details?.recipientName || '').trim() },
                                )
                              }}
                            >
                              Get my printed card · $5
                            </button>
                          ) : (
                            <form
                              className="recipient-keepsake-form"
                              onSubmit={(event) => {
                                event.preventDefault()
                                void startKeepsakeCheckout()
                              }}
                            >
                              <label>
                                Your name
                                <input
                                  value={keepsakeShipTo.name}
                                  onChange={(event) => setKeepsakeShipTo({ ...keepsakeShipTo, name: event.target.value })}
                                  autoComplete="shipping name"
                                />
                              </label>
                              <label>
                                Street address
                                <input
                                  value={keepsakeShipTo.line1}
                                  onChange={(event) => setKeepsakeShipTo({ ...keepsakeShipTo, line1: event.target.value })}
                                  autoComplete="shipping address-line1"
                                />
                              </label>
                              <label>
                                Apt, suite, unit <span className="field-optional">(optional)</span>
                                <input
                                  value={keepsakeShipTo.line2}
                                  onChange={(event) => setKeepsakeShipTo({ ...keepsakeShipTo, line2: event.target.value })}
                                  autoComplete="shipping address-line2"
                                />
                              </label>
                              <div className="recipient-mailing-row">
                                <label>
                                  City
                                  <input
                                    value={keepsakeShipTo.city}
                                    onChange={(event) => setKeepsakeShipTo({ ...keepsakeShipTo, city: event.target.value })}
                                    autoComplete="shipping address-level2"
                                  />
                                </label>
                                <label>
                                  State
                                  <select
                                    value={keepsakeShipTo.state}
                                    onChange={(event) => setKeepsakeShipTo({ ...keepsakeShipTo, state: event.target.value })}
                                    autoComplete="shipping address-level1"
                                  >
                                    <option value="">State</option>
                                    {usStateOptions.map((state) => (
                                      <option key={state} value={state}>
                                        {state}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label>
                                  ZIP
                                  <input
                                    value={keepsakeShipTo.zip}
                                    onChange={(event) => setKeepsakeShipTo({ ...keepsakeShipTo, zip: event.target.value })}
                                    inputMode="numeric"
                                    autoComplete="shipping postal-code"
                                  />
                                </label>
                              </div>
                              <label>
                                Email for your order confirmation
                                <input
                                  type="email"
                                  inputMode="email"
                                  value={keepsakeEmail}
                                  onChange={(event) => setKeepsakeEmail(event.target.value)}
                                  autoComplete="email"
                                />
                              </label>
                              {keepsakeNotice && <div className="field-notice">{keepsakeNotice}</div>}
                              <button
                                className="primary-button recipient-keepsake-button"
                                type="submit"
                                disabled={isStartingKeepsake}
                                aria-busy={isStartingKeepsake}
                              >
                                {isStartingKeepsake ? 'Preparing your card…' : 'Continue to payment · $5'}
                              </button>
                              <p className="recipient-keepsake-note">
                                US addresses only. Mailed via USPS with a regular stamp, usually arriving in 3 to 7
                                business days. Secure payment by Stripe.
                              </p>
                              <button
                                className="text-action-link"
                                type="button"
                                onClick={() => {
                                  setShowKeepsakeForm(false)
                                  setKeepsakeNotice('')
                                }}
                              >
                                Not now
                              </button>
                            </form>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  <div className="recipient-thanks">
                    <h3>Say thanks</h3>
                    {thankYouAlreadySent ? (
                      <p className="recipient-thanks-note" role="status">
                        {thankYouNotice || 'Your thank-you was already sent to the sender.'}
                      </p>
                    ) : thankYouAvailable ? (
                      <>
                        <p>
                          Send a short thank you to {senderLabel}.
                          <br />
                          It’s free!
                        </p>
                        <div className="thank-you-presets" role="radiogroup" aria-label="Thank-you message">
                          {thankYouPresetsState.map((preset) => (
                            <label key={preset.id} className={selectedThankYouPreset === preset.id ? 'is-selected' : ''}>
                              <input
                                type="radio"
                                name="thank-you-preset"
                                value={preset.id}
                                checked={selectedThankYouPreset === preset.id}
                                onChange={() => {
                                  setSelectedThankYouPreset(preset.id)
                                  if (preset.allowsCustom) {
                                    focusFieldAfterRender('.thank-you-custom textarea')
                                  }
                                }}
                              />
                              <span>{preset.label}</span>
                            </label>
                          ))}
                        </div>
                        {thankYouPresetsState.find((preset) => preset.id === selectedThankYouPreset)?.allowsCustom && (
                          <label className="thank-you-custom">
                            Your message
                            <textarea
                              rows={3}
                              maxLength={thankYouCustomMaxLength}
                              value={customThankYouMessage}
                              onChange={(event) => setCustomThankYouMessage(event.target.value)}
                              placeholder="Example: Thank you so much — this meant a lot to me."
                            />
                            <small>
                              {customThankYouMessage.trim().length}/{thankYouCustomMaxLength}
                            </small>
                          </label>
                        )}
                        <button
                          className="primary-button"
                          type="button"
                          disabled={isSendingThankYou}
                          aria-busy={isSendingThankYou}
                          onClick={() => void sendThankYou()}
                        >
                          {isSendingThankYou ? 'Sending thank-you...' : 'Send thank-you'}
                        </button>
                        {thankYouNotice && (
                          <p className="recipient-thanks-note" role="status">
                            {thankYouNotice}
                          </p>
                        )}
                      </>
                    ) : (
                      <p>Want to go further? Make a thank-you card for {senderLabel}.</p>
                    )}
                    <a className="text-action-link" href={thankYouCardHref}>
                      Send a thank-you card
                    </a>
                  </div>
                  <div className="recipient-create">
                    <a className="secondary-button recipient-create-button" href="/">
                      <span className="recipient-create-kicker">Loved this card?</span>
                      <span className="recipient-create-label">Create your own</span>
                    </a>
                  </div>
                </aside>
              )}
              {isAdmin && card && showSendActions && !isRecipientView && !showEditor && (
                <div className="cover-animation-panel">
                  <span className="cover-animation-kicker">Admin only</span>
                  {coverAnimation.status === 'pending' || coverAnimation.status === 'starting' ? (
                    <p className="cover-animation-progress" role="status">
                      <span className="cover-animation-spinner" aria-hidden="true" />
                      {coverAnimation.status === 'starting'
                        ? 'Starting the animation…'
                        : 'Animating your cover. This usually takes about 3 minutes; you can keep working.'}
                    </p>
                  ) : isCoverStillAnimated && sharedCard?.coverVideoUrl ? (
                    <div className="cover-animation-actions">
                      <p>This card will be sent with its animated cover.</p>
                      <button className="secondary-button cost-button" type="button" onClick={startCoverAnimation}>
                        <span>Redo animation</span>
                        <span className="button-points">{coverAnimationCreditCost} credits</span>
                      </button>
                      <button
                        className="text-action-link"
                        type="button"
                        onClick={removeCoverAnimation}
                        disabled={coverAnimation.status === 'removing'}
                      >
                        Remove animation
                      </button>
                    </div>
                  ) : (
                    <div className="cover-animation-actions">
                      <p>Bring the cover to life with a 5-second animation that plays when the card is opened.</p>
                      <button className="secondary-button cost-button" type="button" onClick={startCoverAnimation}>
                        <span>Animate cover</span>
                        <span className="button-points">{coverAnimationCreditCost} credits</span>
                      </button>
                    </div>
                  )}
                  {coverAnimation.notice ? <p className="cover-animation-notice">{coverAnimation.notice}</p> : null}
                </div>
              )}
              {showSendActions && !isRecipientView && !showEditor && showReviseButton && (
                <div className="proof-actions revise-actions">
                  {hasAcceptedRevision ? (
                    <button className="text-action-link" type="button" onClick={openEditor}>
                      Revise card again
                    </button>
                  ) : (
                    <button className="text-action-link" type="button" onClick={openEditor}>
                      Revise card
                    </button>
                  )}
                  <button className="text-action-link" type="button" onClick={startNewCard}>
                    Start a new card
                  </button>
                </div>
              )}
              {showSendActions && !isRecipientView && !postSendPrintOpen && !(printOnlyFromLink && printOrderStep !== 'closed') && <form
                ref={deliveryFormRef}
                className={`delivery-panel${holidayListOpen ? ' holiday-list-panel' : ''}${compactFirstSend ? ' is-first-send' : ''}${afterSendChoice ? ' is-after-send' : ''}`}
                onSubmit={(event) => {
                  if (holidayListOpen || printOrderStep !== 'closed') {
                    event.preventDefault()
                    return
                  }
                  void deliverCard(event)
                }}
              >
                {afterSendChoice ? (
                  <div className="after-send-offers">
                    <span className="delivery-kicker">Card sent</span>
                    <p>{lastSentNotice || 'Your card is on its way.'}</p>
                    <div className="after-send-actions">
                      <button className="primary-button" type="button" onClick={offerAnotherSend}>
                        {credits >= sendCreditCostSingle ? 'Send it to someone else' : 'Send it to someone else · $5'}
                      </button>
                      <button className="secondary-button" type="button" onClick={offerPrintedCard}>
                        Mail a printed card · ${printCardPriceUsd}
                      </button>
                    </div>
                    {credits < printCardCreditCost && (
                      <p className="field-help">
                        $5 adds 10 credits.
                        <span className="after-send-pack">
                          Another send uses {getSendCreditCost(1)}.
                        </span>
                        <span className="after-send-pack">A printed card uses 10.</span>
                      </p>
                    )}
                  </div>
                ) : (
                <>
                {showAnotherSend && renderAfterSendToggle()}
                <div>
                  <span className="delivery-kicker">{
                    details.recipientName.trim()
                      ? `Send this card to ${details.recipientName.trim()}`
                      : compactFirstSend ? SEND_PANEL_COPY.kicker : SEND_PANEL_COPY.readyKicker
                  }</span>
                </div>
                <div className="mode-toggle delivery-methods choice-radios" role="radiogroup" aria-label="Delivery method">
                  {DELIVERY_METHODS.map((method) => {
                    const selected =
                      method.id === 'list'
                        ? holidayListOpen
                        : method.id === 'mail'
                          ? !holidayListOpen && printOrderStep !== 'closed'
                          : !holidayListOpen && printOrderStep === 'closed' && deliveryMethod === method.id
                    return (
                      <button
                        key={method.id}
                        className={selected ? 'is-selected' : ''}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          if (method.id === 'list') {
                            pendingSendAfterAuthRef.current = false
                            setPrintOrderStep('closed')
                            setDeliveryNotice('')
                            setHolidayListNotice('')
                            setHolidayListOpen(true)
                            return
                          }
                          if (method.id === 'mail') {
                            pendingListSendAfterAuthRef.current = false
                            setHolidayListOpen(false)
                            setHolidayListPreviewId('')
                            openPrintOrder()
                            return
                          }
                          pendingListSendAfterAuthRef.current = false
                          setHolidayListOpen(false)
                          setHolidayListPreviewId('')
                          setPrintOrderStep('closed')
                          setDeliveryMethod(method.id === 'text' ? 'text' : 'email')
                          resetDeliveryDestinations()
                          setShowSenderCopyField(false)
                          setSenderCopyEmail('')
                          setSmsConsentConfirmed(false)
                          setDeliveryNotice('')
                          focusFieldAfterRender('.delivery-recipient-field input')
                        }}
                      >
                        {method.label}
                      </button>
                    )
                  })}
                </div>
                {compactFirstSend && !holidayListOpen && printOrderStep === 'closed' && (
                  <button
                    className="text-action-link delivery-more-options"
                    type="button"
                    onClick={() => setShowMoreSendOptions(true)}
                  >
                    More ways to send
                  </button>
                )}
                {holidayListOpen && (
                  <div className="holiday-list-body">
                    {holidaySpecialActive() && (
                      <p className="holiday-price-banner">
                        <span className="holiday-price-icon" aria-hidden="true">🎄</span>
                        <span>
                          Holiday price through January 1
                          <span className="holiday-price-follow">1 credit a person, and never less than 3 credits.</span>
                        </span>
                      </p>
                    )}
                    {(holidayListImportOpen || !holidayListDraft.trim()) && (
                      <>
                        <p className="field-help">Paste one person per line, or choose a file.</p>
                        <label className="holiday-list-paste">
                          <textarea
                            value={holidayListDraft}
                            onChange={(event) => {
                              setHolidayListDraft(event.target.value)
                              setHolidayListRemoved([])
                              setHolidayListFlipped([])
                              setHolidayListPreviewId('')
                              setHolidayListNotice('')
                            }}
                            rows={6}
                            placeholder={'Pat, pat@example.com\nMom 925-555-0101\nThe Garcias, garcia@example.com'}
                          />
                        </label>
                        <label className="holiday-list-file">
                          <input
                            type="file"
                            accept=".txt,.csv,.tsv,.rtf,.text,.vcf,.xlsx,.xls,.ods,.docx"
                            onChange={(event) => {
                              const file = event.target.files?.[0]
                              event.target.value = ''
                              if (!file) return
                              void file.arrayBuffer().then(async (buffer) => {
                                const result = await readHolidayListBytes(buffer, file.name)
                                if ('error' in result && result.error) {
                                  setHolidayListNotice(result.error)
                                  return
                                }
                                applyHolidayListText('text' in result ? result.text : '', true)
                              }).catch(() => {
                                setHolidayListNotice('That file could not be read. Paste the list, or save it as Excel or CSV.')
                              })
                            }}
                          />
                          <span>Or choose a file</span>
                        </label>
                        {!holidayListSheetOpen && !holidayListSheetUrl.trim() ? (
                          <button className="text-action-link" type="button" onClick={() => setHolidayListSheetOpen(true)}>
                            Use a Google Sheets link
                          </button>
                        ) : (
                          <label className="holiday-list-sheet">
                            <span>Google Sheets link</span>
                            <span className="holiday-list-sheet-row">
                              <input
                                type="url"
                                inputMode="url"
                                value={holidayListSheetUrl}
                                placeholder="https://docs.google.com/spreadsheets/…"
                                onChange={(event) => {
                                  setHolidayListSheetUrl(event.target.value)
                                  setHolidayListNotice('')
                                }}
                              />
                              {holidayListSheetUrl.trim() && (
                                <button
                                  className="secondary-button"
                                  type="button"
                                  disabled={holidayListSheetBusy}
                                  onClick={() => void readHolidayListSheet()}
                                >
                                  {holidayListSheetBusy ? 'Reading the sheet…' : 'Read the sheet'}
                                </button>
                              )}
                            </span>
                          </label>
                        )}
                      </>
                    )}
                    {holidayListDraft.trim() && !holidayListImportOpen && (
                      <button className="text-action-link" type="button" onClick={() => setHolidayListImportOpen(true)}>
                        Change the list
                      </button>
                    )}
                    {holidayListRows.length > 0 && (
                      <ul className="holiday-list-rows">
                        {holidayListRows.map((row) => (
                          <li key={row.id} className={row.ok ? '' : 'is-problem'}>
                            <span>
                              {row.name || 'No name'}
                              {row.destination
                                ? ` · ${row.method === 'text' ? formatListPhone(row.destination) : row.destination}`
                                : ''}
                              {row.problem ? ` · ${row.problem}` : ''}
                            </span>
                            <span className="holiday-list-row-actions">
                              {row.ok && (
                                <button className="text-action-link" type="button" onClick={() => previewHolidayPerson(row.id)}>
                                  Preview
                                </button>
                              )}
                              {row.ok && row.alternateDestination && (
                                <button
                                  className="text-action-link"
                                  type="button"
                                  onClick={() =>
                                    setHolidayListFlipped((current) =>
                                      current.includes(row.id)
                                        ? current.filter((id) => id !== row.id)
                                        : [...current, row.id],
                                    )
                                  }
                                >
                                  Use {row.alternateMethod === 'text' ? 'text' : 'email'} instead
                                </button>
                              )}
                              <button
                                className="text-action-link"
                                type="button"
                                onClick={() => setHolidayListRemoved((current) => [...current, row.id])}
                              >
                                Remove
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {readyHolidayRows(holidayListRows).some((row) => row.method === 'text') && (
                      <label className="sms-consent holiday-list-consent">
                        <input
                          type="checkbox"
                          checked={holidayListConsent}
                          onChange={(event) => setHolidayListConsent(event.target.checked)}
                        />
                        <span>I can text the mobile numbers on this list.</span>
                      </label>
                    )}
                    {(() => {
                      const listAlert = holidayListNotice || deliveryNotice || holidayListBlocker?.message || ''
                      if (!listAlert) return null
                      const blocker = holidayListNotice || deliveryNotice ? null : holidayListBlocker
                      return (
                        <div className="send-alert" role="alert">
                          <span>{listAlert}</span>
                          {blocker?.kind === 'list' && !holidayListImportOpen && (
                            <button className="text-action-link" type="button" onClick={() => setHolidayListImportOpen(true)}>
                              Change the list
                            </button>
                          )}
                          {blocker?.kind === 'signin' && !sendAuthOpen && (
                            <button
                              className="text-action-link"
                              type="button"
                              onClick={() => {
                                pendingListSendAfterAuthRef.current = true
                                setSendAuthOpen(true)
                                window.setTimeout(() => {
                                  const field = document.querySelector<HTMLInputElement>('.holiday-list-panel .account-gate input')
                                  field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                                  field?.focus()
                                }, 60)
                              }}
                            >
                              Confirm your number
                            </button>
                          )}
                          {blocker?.kind === 'credits' && (
                            <button className="text-action-link" type="button" onClick={openCreditPurchase}>
                              Buy more credits
                            </button>
                          )}
                          {blocker?.kind === 'inside' && (
                            <button
                              className="text-action-link"
                              type="button"
                              onClick={() => {
                                setStep('inside')
                                previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                              }}
                            >
                              Look inside
                            </button>
                          )}
                        </div>
                      )
                    })()}
                    {holidayListBlocker?.kind === 'signin' && renderSendAccountGate()}
                    <div className="holiday-list-actions">
                      <button
                        className={holidayListCanSend || isDelivering ? 'primary-button' : 'secondary-button'}
                        type="button"
                        disabled={!holidayListCanSend || isDelivering}
                        aria-busy={isDelivering}
                        onClick={() => void sendHolidayList()}
                      >
                        {isDelivering
                          ? 'Sending your list…'
                          : `Send to ${holidayListReadyCount} · ${holidayListSendCost} credits`}
                      </button>
                    </div>
                  </div>
                )}
                {!holidayListOpen && printOrderStep === 'closed' && (
                <>
                <div className="delivery-recipients">
                  {deliveryDestinations.map((destination, index) => {
                    if (compactFirstSend && index > 0) {
                      return null
                    }
                    const destinationSuggestions =
                      destinationSuggestField === index ? getDestinationSuggestions(index) : []
                    const destinationListOpen = destinationSuggestions.length > 0
                    const destinationListId = `delivery-suggestions-${index}`
                    const pickDestination = (value: string) => {
                      updateDeliveryDestination(index, value)
                      setDeliveryNotice('')
                      setDestinationSuggestField(-1)
                    }
                    return (
                    <label key={`delivery-recipient-${index}`} className="delivery-recipient-field">
                      <span className="delivery-recipient-label-row">
                        <span>
                          {deliveryDestinations.length === 1
                            ? deliveryMethod === 'email'
                              ? SEND_PANEL_COPY.recipientEmail
                              : SEND_PANEL_COPY.recipientPhone
                            : deliveryMethod === 'email'
                              ? `${SEND_PANEL_COPY.recipientEmail} ${index + 1}`
                              : `${SEND_PANEL_COPY.recipientPhone} ${index + 1}`}
                        </span>
                        {deliveryDestinations.length > 1 && (
                          <button
                            className="text-action-link delivery-recipient-remove"
                            type="button"
                            onClick={() => removeDeliveryDestination(index)}
                          >
                            Remove
                          </button>
                        )}
                      </span>
                      <input
                        type={deliveryMethod === 'email' ? 'email' : 'tel'}
                        inputMode={deliveryMethod === 'email' ? 'email' : 'tel'}
                        autoComplete={hasSavedDestinations ? 'off' : deliveryMethod === 'email' ? 'email' : 'tel'}
                        value={destination}
                        onChange={(event) => {
                          updateDeliveryDestination(index, event.target.value)
                          setDestinationSuggestField(index)
                        }}
                        onFocus={() => setDestinationSuggestField(index)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            setDestinationSuggestField(-1)
                          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                            if (!destinationListOpen) {
                              if (destinationSuggestField !== index) {
                                event.preventDefault()
                                setDestinationSuggestField(index)
                              }
                              return
                            }
                            event.preventDefault()
                            const step = event.key === 'ArrowDown' ? 1 : -1
                            setActiveDestinationSuggestion((current) =>
                              current < 0 && step < 0
                                ? destinationSuggestions.length - 1
                                : (current + step + destinationSuggestions.length) % destinationSuggestions.length,
                            )
                          } else if (
                            event.key === 'Enter' &&
                            destinationListOpen &&
                            destinationSuggestions[activeDestinationSuggestion]
                          ) {
                            event.preventDefault()
                            pickDestination(destinationSuggestions[activeDestinationSuggestion].value)
                          }
                        }}
                        role={hasSavedDestinations ? 'combobox' : undefined}
                        aria-autocomplete={hasSavedDestinations ? 'list' : undefined}
                        aria-controls={hasSavedDestinations ? destinationListId : undefined}
                        aria-expanded={hasSavedDestinations ? destinationListOpen : undefined}
                        aria-activedescendant={
                          destinationSuggestions[activeDestinationSuggestion]
                            ? `${destinationListId}-${activeDestinationSuggestion}`
                            : undefined
                        }
                        onBlur={(event) => {
                          const input = event.currentTarget
                          window.setTimeout(() => {
                            if (document.activeElement !== input) {
                              setDestinationSuggestField((current) => (current === index ? -1 : current))
                            }
                          }, 150)
                          if (!destination.trim()) {
                            return
                          }

                          if (deliveryMethod === 'email') {
                            const validated = validateEmailAddress(destination)

                            if (validated.ok) {
                              updateDeliveryDestination(index, validated.value)
                              setDeliveryNotice('')
                            } else {
                              setDeliveryNotice(validated.message)
                            }

                            return
                          }

                          const validated = validatePhoneNumber(destination)

                          if (validated.ok) {
                            updateDeliveryDestination(index, validated.display)
                            setDeliveryNotice('')
                          } else {
                            setDeliveryNotice(validated.message)
                          }
                        }}
                        placeholder={deliveryMethod === 'email' ? 'jamie@example.com' : '(925) 555-1234'}
                      />
                      {destinationListOpen && (
                        <ul
                          id={destinationListId}
                          className="recipient-suggestions"
                          role="listbox"
                          aria-label={deliveryMethod === 'email' ? 'Previous recipient emails' : 'Previous recipient phone numbers'}
                        >
                          {destinationSuggestions.map((suggestion, suggestionIndex) => (
                            <li
                              key={`${suggestion.id}-${suggestion.value}`}
                              id={`${destinationListId}-${suggestionIndex}`}
                              role="option"
                              aria-selected={suggestionIndex === activeDestinationSuggestion}
                              ref={(element) => {
                                if (element && suggestionIndex === activeDestinationSuggestion) {
                                  element.scrollIntoView({ block: 'nearest' })
                                }
                              }}
                            >
                              <button
                                type="button"
                                tabIndex={-1}
                                className={suggestionIndex === activeDestinationSuggestion ? 'is-active' : undefined}
                                onPointerDown={(event) => {
                                  if (event.pointerType === 'mouse') {
                                    event.preventDefault()
                                  }
                                }}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => pickDestination(suggestion.value)}
                              >
                                <strong>{suggestion.value}</strong>
                                <span>{[suggestion.name, suggestion.relation].filter(Boolean).join(' · ')}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </label>
                    )
                  })}
                  {!compactFirstSend && deliveryDestinations.length < maxDeliveryRecipients && (
                    <button
                      className="text-action-link delivery-add-recipient"
                      type="button"
                      onClick={() => {
                        addDeliveryDestination()
                        focusFieldAfterRender(() =>
                          Array.from(document.querySelectorAll<HTMLInputElement>('.delivery-recipient-field input')).pop(),
                        )
                      }}
                    >
                      {SEND_PANEL_COPY.addRecipient}
                    </button>
                  )}
                </div>
                {!compactFirstSend && (
                <>
                <label className="sender-copy">
                  <input
                    type="checkbox"
                    checked={showSenderCopyField}
                    onChange={(event) => {
                      const checked = event.target.checked
                      setShowSenderCopyField(checked)
                      if (checked) {
                        setSenderCopyEmail((current) => current || accountSession?.copyEmail || '')
                        if (!accountSession?.copyEmail) {
                          focusFieldAfterRender('input[aria-label="Your email for a copy"]')
                        }
                      } else {
                        setSenderCopyEmail('')
                      }
                      setDeliveryNotice('')
                    }}
                  />
                  <span>{SEND_PANEL_COPY.sendCopy}</span>
                </label>
                {showSenderCopyField && (
                  <label>
                    <input
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      aria-label="Your email for a copy"
                      value={senderCopyEmail}
                      onChange={(event) => {
                        setSenderCopyEmail(event.target.value)
                        setDeliveryNotice('')
                      }}
                      onBlur={() => {
                        if (!senderCopyEmail.trim()) {
                          return
                        }

                        const validated = validateEmailAddress(senderCopyEmail)

                        if (validated.ok) {
                          setSenderCopyEmail(validated.value)
                          setDeliveryNotice('')
                        } else {
                          setDeliveryNotice(validated.message)
                        }
                      }}
                      placeholder="your-email@example.com"
                    />
                  </label>
                )}
                </>
                )}
                {deliveryMethod === 'text' && sendDestinationsReady && (
                  <>
                    <label className="sms-sender-name">
                      Your name
                      <input
                        value={textSenderName}
                        onChange={(event) => {
                          setCardSignature(event.target.value)
                          setDeliveryNotice('')
                        }}
                        autoComplete="given-name"
                        maxLength={40}
                        placeholder="Your first name"
                      />
                      <span className="field-help">Shown in the text and signed on the card.</span>
                    </label>
                    {textSenderName.trim() && (
                      <>
                        <div className="sms-preview">
                          <span className="field-title">Text preview</span>
                          <p className="sms-preview-bubble">{smsPreviewText}</p>
                          <p className="field-help">
                            A first text from Card Genie starts with “Welcome to Card Genie card texts!”
                          </p>
                        </div>
                        <label className="sms-consent">
                          <input
                            type="checkbox"
                            checked={smsConsentConfirmed}
                            onChange={(event) => setSmsConsentConfirmed(event.target.checked)}
                          />
                          <span>
                            I authorize Card Genie to deliver this one-time card notification on my behalf to the{' '}
                            {plannedRecipientCount > 1 ? 'numbers' : 'number'} provided. Message frequency: 1 msg/card. Msg
                            & data rates may apply. Reply STOP to cancel, HELP for help.
                            <span className="sms-consent-links">
                              <a href="/privacy/index.html" target="_blank" rel="noreferrer">
                                Privacy Policy
                              </a>
                              {' · '}
                              <a href="/terms/index.html" target="_blank" rel="noreferrer">
                                Terms of Service
                              </a>
                            </span>
                          </span>
                        </label>
                      </>
                    )}
                  </>
                )}
                {!compactFirstSend && (
                <div className="send-timing">
                  <div className="mode-toggle choice-radios send-timing-toggle" role="radiogroup" aria-label="When to send">
                    <button
                      className={sendTiming === 'now' ? 'is-selected' : ''}
                      type="button"
                      role="radio"
                      aria-checked={sendTiming === 'now'}
                      onClick={() => {
                        setSendTiming('now')
                        setDeliveryNotice('')
                      }}
                    >
                      {SEND_PANEL_COPY.sendNow}
                    </button>
                    <button
                      className={sendTiming === 'later' ? 'is-selected' : ''}
                      type="button"
                      role="radio"
                      aria-checked={sendTiming === 'later'}
                      onClick={() => {
                        if (sendTiming !== 'later' && scheduleTimeProblem(parseLocalSchedule(scheduleDate, scheduleTime))) {
                          const next = defaultScheduleDate()
                          setScheduleDate(toDateInputValue(next))
                          setScheduleTime(toTimeInputValue(next))
                        }
                        setSendTiming('later')
                        setDeliveryNotice('')
                      }}
                    >
                      {SEND_PANEL_COPY.sendLater}
                    </button>
                  </div>
                  {sendTiming === 'later' && (
                    <div className="send-later-fields">
                      <label>
                        Date
                        <input
                          type="date"
                          value={scheduleDate}
                          min={toDateInputValue(new Date())}
                          max={toDateInputValue(new Date(Date.now() + scheduleMaxLeadMs))}
                          onChange={(event) => {
                            setScheduleDate(event.target.value)
                            setDeliveryNotice('')
                          }}
                          required
                        />
                      </label>
                      <label>
                        Time
                        <input
                          type="time"
                          value={scheduleTime}
                          step={300}
                          onChange={(event) => {
                            setScheduleTime(event.target.value)
                            setDeliveryNotice('')
                          }}
                          required
                        />
                      </label>
                      <p className="field-help send-later-help">
                        {(() => {
                          const when = parseLocalSchedule(scheduleDate, scheduleTime)
                          const problem = scheduleTimeProblem(when)
                          if (problem || !when) {
                            return problem
                          }
                          const zone = localTimeZoneLabel()
                          return `We’ll send it ${formatScheduledAt(when.toISOString())}${zone ? ` (${zone})` : ''}. Credits are used now and returned if you cancel.`
                        })()}
                      </p>
                    </div>
                  )}
                </div>
                )}
                {accountSession && !compactFirstSend ? (
                  <p className="account-confirmed">
                    {accountSession.phoneE164
                      ? `✓ Phone confirmed: ${formatPhoneNumberDisplay(accountSession.phoneE164).replace(/^\+1 /, '')}`
                      : `✓ Email confirmed: ${accountSession.copyEmail}`}
                  </p>
                ) : null}
                {renderSendAccountGate()}
                {!sendAuthOpen && (sendReady || isDelivering) && (
                <div className="credit-action-block">
                  {hasSentCurrentCard && lastSentNotice && sentButtonLabel?.key !== 'deliver' && !isDelivering && (
                    <p className="last-sent-hint" role="status">
                      {lastSentNotice}
                    </p>
                  )}
                  <button
                    className={`primary-button${sentButtonLabel?.key === 'deliver' ? ' is-sent' : ''}${
                      hasSentCurrentCard && lastSentNotice ? ' is-send-another' : ''
                    }`}
                    type="submit"
                    disabled={
                      isDelivering ||
                      sentButtonLabel?.key === 'deliver' ||
                      (deliveryMethod === 'text' && !smsConsentConfirmed)
                    }
                    aria-busy={isDelivering}
                  >
                    {!accountSession && !hasSentCurrentCard
                      ? 'Send this card'
                      : sentButtonLabel?.key === 'deliver'
                      ? sentButtonLabel.label
                      : isDelivering
                      ? sendTiming === 'later'
                        ? 'Scheduling your card...'
                        : plannedRecipientCount > 1
                        ? 'Sending your cards...'
                        : 'Sending your card...'
                      : hasSentCurrentCard && lastSentNotice
                      ? (
                        <>
                          <span>
                            {sendTiming === 'later'
                              ? 'Schedule another'
                              : plannedRecipientCount > 1
                              ? `Send another to ${plannedRecipientCount}`
                              : `Send another by ${deliveryMethod === 'email' ? 'email' : 'text'}`}
                          </span>
                          <span className="send-another-cost">
                            {currentSendCreditCost} {currentSendCreditCost === 1 ? 'credit' : 'credits'}
                          </span>
                        </>
                      )
                      : sendTiming === 'later'
                        ? plannedRecipientCount > 1
                          ? `Schedule for ${plannedRecipientCount} · ${currentSendCreditCost} credits`
                          : `Schedule ${deliveryMethod === 'email' ? 'email' : 'text'} · ${currentSendCreditCost} credits`
                        : plannedRecipientCount > 1
                          ? `Send to ${plannedRecipientCount} · ${currentSendCreditCost} credits`
                          : `Send by ${deliveryMethod === 'email' ? 'email' : 'text'} · ${currentSendCreditCost} credits`}
                  </button>
                  {!compactFirstSend && renderCreditsLeft()}
                </div>
                )}
                </>
                )}
                </>
                )}
                {sharedCard && isAdmin && (
                  <a className="share-link" href={sharedCard.shareUrl} target="_blank" rel="noreferrer">
                    Open shareable card link
                  </a>
                )}
                {isAdmin && card && !isRecipientView && showReviseButton && (
                  <div className="admin-print-test">
                    <button
                      className="text-action-link"
                      type="button"
                      disabled={isPreparingAdminPrintFiles}
                      aria-busy={isPreparingAdminPrintFiles}
                      onClick={() => void prepareAdminPrintFiles()}
                    >
                      {isPreparingAdminPrintFiles
                        ? 'Preparing print files…'
                        : 'Create print test files (1504×2096)'}
                    </button>
                    <span aria-hidden="true"> · </span>
                    <button className="text-action-link" type="button" onClick={previewPrintEnvelope}>
                      {printOrderStep === 'review' ? 'Close envelope preview' : 'Preview envelope'}
                    </button>
                    {adminPrintFiles && (
                      <div className="admin-print-links" aria-label="Save print test files">
                        <button
                          className="text-action-link"
                          type="button"
                          onClick={() =>
                            void saveImageToDevice(
                              adminPrintFiles.coverUrl,
                              printCoverDownloadName,
                              'Print cover',
                            )
                          }
                        >
                          {printCoverSaveLabel}
                        </button>
                        <span aria-hidden="true"> · </span>
                        <button
                          className="text-action-link"
                          type="button"
                          onClick={() => void saveCurrentPrintInside()}
                        >
                          {printInsideSaveLabel}
                        </button>
                      </div>
                    )}
                    {(saveNotice || adminPrintNotice) && (
                      <p className="admin-print-notice">{saveNotice || adminPrintNotice}</p>
                    )}
                  </div>
                )}
                {accountSession && !hasSentCurrentCard && credits < currentSendCreditCost && !sendCreditOffer && (
                  <p className="field-help send-credit-hint">
                    You have {credits} {credits === 1 ? 'credit' : 'credits'}. Sending uses {currentSendCreditCost}.
                  </p>
                )}
                {sendCreditOffer && (
                  <div className="delivery-notice send-credit-offer">
                    <span>{sendCreditOfferCopy(currentSendCreditCost).need}</span>
                    <span className="send-credit-offer-pack">{sendCreditOfferCopy(currentSendCreditCost).pack}</span>
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={isOpeningCheckout}
                      aria-busy={isOpeningCheckout}
                      onClick={() => {
                        finishSendAfterPurchaseRef.current = true
                        void buyCreditPack(creditPacks[0])
                      }}
                    >
                      {isOpeningCheckout ? 'Opening secure checkout...' : 'Add 10 credits for $5'}
                    </button>
                  </div>
                )}
                {deliveryNotice && !sendCreditOffer &&
                  (/need .+ credits?/i.test(deliveryNotice)
                    ? renderCreditNeedNotice(deliveryNotice)
                    : (
                      <div className="delivery-notice">
                        {deliveryNotice !== lastSentNotice && <div>{deliveryNotice}</div>}
                        {hasSentCurrentCard && !isGenerating && (
                          <div className="post-send-actions">
                            <button
                              className="secondary-button"
                              type="button"
                              onClick={() => createFormRef.current?.requestSubmit()}
                            >
                              Make another version
                            </button>
                            <button className="text-action-link" type="button" onClick={startNewCard}>
                              Start a new card
                            </button>
                          </div>
                        )}
                        {hasSentCurrentCard && !isGenerating && renderFeedbackPrompt('post_send')}
                      </div>
                    ))}
                {deliveryLogs.length > 0 && (
                  <div className="delivery-log-panel">
                    <h4>Delivery activity</h4>
                    <div className="delivery-log-table" role="table" aria-label="Delivery activity">
                      <div className="delivery-log-row delivery-log-header" role="row">
                        <span role="columnheader">Status</span>
                        <span role="columnheader">Method</span>
                        <span role="columnheader">Destination</span>
                        <span role="columnheader">Time</span>
                      </div>
                      {deliveryLogs.map((log) => (
                        <div className="delivery-log-row" role="row" key={log.id}>
                          <span className={log.status === 'Sent' ? 'is-sent' : 'is-failed'} role="cell">
                            {log.status}
                          </span>
                          <span role="cell">{log.method === 'email' ? 'Email' : 'Text'}</span>
                          <span role="cell">{log.destination}</span>
                          <span role="cell">{log.createdAt}</span>
                          <small role="cell">{log.message}</small>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </form>}
              {showSendActions && !isRecipientView && !showEditor && !afterSendChoice && printOrderStep !== 'closed' && (
                <section className="print-order-panel" aria-label="Mail a printed card">
                  {hasSentCurrentCard && renderAfterSendToggle()}

                  {printOrderStep === 'ship-to' && (
                    <form className="print-order-form" onSubmit={submitPrintShipTo}>
                      <div>
                        <span className="delivery-kicker">Mail a printed card</span>
                        <p>Where should we ship this card? United States only.</p>
                        <p className="print-order-message-note">
                          Printing the{' '}
                          <strong className="print-order-length-label">
                            {selectedMessageLengthLabel.toLowerCase()}
                          </strong>{' '}
                          inside message shown above. Switch Short / Medium / Long anytime before you place the
                          order.
                        </p>
                      </div>
                      {isCompleteMailingAddress(resolveSavedMailingAddress()) && (
                        <button
                          className="text-action-link print-ship-to-self"
                          type="button"
                          onClick={() => {
                            const saved = resolveSavedMailingAddress()
                            if (saved) {
                              setPrintShipTo({ ...saved })
                              setPrintOrderNotice('')
                            }
                          }}
                        >
                          Send it to myself (use my address)
                        </button>
                      )}
                      {renderMailingAddressFields('ship-to', printShipTo, 'Recipient name')}
                      <div className="print-order-actions">
                        <button className="primary-button" type="submit">
                          Continue to envelope
                        </button>
                        <button
                          className="text-action-link"
                          type="button"
                          onClick={() => {
                            setPrintOrderStep('closed')
                            setPrintOrderNotice('')
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  {printOrderStep === 'mail-from' && (
                    <form className="print-order-form" onSubmit={submitPrintMailFrom}>
                      <div>
                        <span className="delivery-kicker">Mail from address</span>
                        <p>This appears as the return address on the envelope.</p>
                      </div>
                      {renderMailingAddressFields('mail-from', printMailFrom, 'From name')}
                      <div className="print-order-actions">
                        <button className="primary-button" type="submit">
                          Save from address
                        </button>
                        <button
                          className="text-action-link"
                          type="button"
                          onClick={() => {
                            setPrintMailFrom({ ...defaultPrintMailFrom })
                            setPrintOrderStep('review')
                            setPrintOrderNotice('')
                          }}
                        >
                          Use Card Genie address
                        </button>
                      </div>
                    </form>
                  )}

                  {printOrderStep === 'review' && (
                    <div className="print-order-review">
                      <div>
                        <span className="delivery-kicker">Review envelope</span>
                        <p>Confirm the addresses, then place the print order.</p>
                        <p className="print-order-message-note">
                          Inside message for print:{' '}
                          <strong className="print-order-length-label">{selectedMessageLengthLabel}</strong>
                        </p>
                      </div>
                      <div className="proof-stage envelope-scene print-order-envelope-scene">
                        <div className="envelope print-order-envelope">
                          <div className="envelope-front-face">
                            <img className="envelope-stamp" src={stampSrc} alt="" aria-hidden="true" />
                            <div className="envelope-from print-order-from">
                              <span className="print-order-address-block">
                                {formatMailingAddressLines(printMailFrom)}
                              </span>
                              <button
                                className="text-action-link print-order-change"
                                type="button"
                                onClick={() => {
                                  setPrintOrderStep('mail-from')
                                  setPrintOrderNotice('')
                                }}
                              >
                                Change
                              </button>
                            </div>
                            <div className="print-order-to">
                              <span className="print-order-address-block">
                                {printShipTo.line1.trim()
                                  ? formatMailingAddressLines(printShipTo)
                                  : `${printShipTo.name.trim() || 'Recipient'}\nAddress not added yet`}
                              </span>
                              <button
                                className="text-action-link print-order-change"
                                type="button"
                                onClick={() => {
                                  setPrintOrderStep('ship-to')
                                  setPrintOrderNotice('')
                                }}
                              >
                                Change
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                      <label className="print-shopper-email">
                        Your email for order confirmation
                        <input
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          value={printShopperEmail}
                          onChange={(event) => {
                            setPrintShopperEmail(event.target.value)
                            if (printOrderNotice) {
                              setPrintOrderNotice('')
                            }
                          }}
                          onBlur={() => {
                            const trimmed = printShopperEmail.trim()
                            if (!trimmed) {
                              return
                            }
                            const validated = validateEmailAddress(printShopperEmail)
                            if (validated.ok) {
                              setPrintShopperEmail(validated.value)
                            }
                          }}
                          placeholder="your-email@example.com"
                          disabled={isOrderingPrint}
                        />
                      </label>
                      <p className="print-order-rights-note">
                        You’re ordering a custom printed greeting card and mailing service, not exclusive rights to the
                        artwork. Similar designs may be created for others.{' '}
                        <a href="/terms/" target="_blank" rel="noreferrer">
                          Terms
                        </a>
                      </p>
                      <div className="print-order-actions">
                        <div className="credit-action-block">
                          <button
                            className="primary-button"
                            type="button"
                            disabled={isOrderingPrint || !accountSession}
                            aria-busy={isOrderingPrint}
                            onClick={() => void confirmPrintOrder()}
                          >
                            {isOrderingPrint
                              ? 'Sending print order…'
                              : `Mail printed card · $${printCardPriceUsd}`}
                          </button>
                          {renderCreditsLeft()}
                        </div>
                        <button
                          className="text-action-link"
                          type="button"
                          disabled={isOrderingPrint}
                          onClick={() => {
                            setPrintOrderStep('closed')
                            setPrintOrderNotice('')
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {printOrderNotice &&
                    (typeof printOrderNotice === 'string' &&
                    credits < printCardCreditCost &&
                    /need .* credits/i.test(printOrderNotice)
                      ? renderCreditNeedNotice(printOrderNotice)
                      : (
                        <div className="delivery-notice">
                          {typeof printOrderNotice === 'string' ? (
                            <div className="print-order-success-notice">{printOrderNotice}</div>
                          ) : (
                            printOrderNotice
                          )}
                        </div>
                      ))}
                </section>
              )}
                </>
              )}

              {!isRecipientView && showEditor && (
                <div className="card-editor">
                  <nav className="card-thumbnails editor-thumbnails" aria-label="Card editor pages">
                    <button
                      className={editorTab === 'front' ? 'is-selected' : ''}
                      type="button"
                      onClick={() => setEditorTab('front')}
                    >
                      <span className={coverPreviewClass('editor-cover-thumb')}>
                        <img src={previewCoverSrc} alt="" data-watermarked={coverPreviewBaked ? 'true' : undefined} />
                        <CoverBrandMark />
                      </span>
                      <span>Cover</span>
                    </button>
                    <button
                      className={editorTab === 'inside' ? 'is-selected' : ''}
                      type="button"
                      onClick={() => setEditorTab('inside')}
                    >
                      <span className="inside-thumb">Aa</span>
                      <span>Inside</span>
                    </button>
                  </nav>

                  <div className="editor-layout">
                    <div className="editor-preview">
                      {editorTab === 'front' ? (
                        <>
                          <div className="image-zoom">
                            <div className={coverPreviewClass('card-cover-frame editor-cover-frame')}>
                              <img
                                src={previewCoverSrc}
                                alt={`Cover preview for ${recipientLabel}`}
                                data-watermarked={coverPreviewBaked ? 'true' : undefined}
                              />
                              <CoverBrandMark />
                            </div>
                            <div className={coverPreviewClass('image-zoom-popover')} aria-hidden="true">
                              <img src={previewCoverSrc} alt="" data-watermarked={coverPreviewBaked ? 'true' : undefined} />
                              <CoverBrandMark />
                            </div>
                          </div>
                          {showCoverWatermark ? (
                            <span className="cover-watermark-note editor-watermark-note">
                              <span>A preview watermark is shown on the cover.</span>
                              <span>It will not appear on the card sent.</span>
                            </span>
                          ) : (
                            <span className="zoom-hint">Hover over the cover to enlarge</span>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="open-card editor-inside-preview" aria-label={`Inside preview for ${recipientLabel}`}>
                            <div className={`open-card-message ${messageDensity}`}>
                              {insideGreeting && <span>{insideGreeting}</span>}
                              <div className="message-paragraphs">
                                {messageParagraphs.map((paragraph, index) => (
                                  <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
                                ))}
                              </div>
                              {cardClosing ? <div className="card-closing">{cardClosing}</div> : null}
                              <div className="card-signature">{cardSignatureLabel}</div>
                            </div>
                          </div>
                          {card?.messageVariants?.short && card.messageVariants.medium && card.messageVariants.long && (
                            <div className="message-length-picker editor-message-length-picker" aria-label="Message length">
                              <div
                                className="mode-toggle message-length-toggle choice-radios"
                                role="radiogroup"
                                aria-label="Choose message length"
                              >
                                {messageLengthChoices.map((choice) => (
                                  <button
                                    key={choice.id}
                                    className={(card.selectedLength || 'medium') === choice.id ? 'is-selected' : ''}
                                    type="button"
                                    role="radio"
                                    aria-checked={(card.selectedLength || 'medium') === choice.id}
                                    onClick={() => selectMessageLength(choice.id)}
                                  >
                                    {choice.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          <span className="zoom-hint">Your edits appear on the inside as you type</span>
                        </>
                      )}
                    </div>

                    <div className="refinement-panel">
                      {editorTab === 'front' ? (
                        <div className="refinement-card">
                          <h3>Refine the cover</h3>
                          <p>
                            Describe what should change. By default, Card Genie keeps the same concept and only revises the cover.
                          </p>
                          <div className="mode-toggle choice-radios" role="radiogroup" aria-label="Cover refinement mode">
                            <button
                              className={coverRefinementMode === 'revise' ? 'is-selected' : ''}
                              type="button"
                              role="radio"
                              aria-checked={coverRefinementMode === 'revise'}
                              onClick={() => {
                                setCoverRefinementMode('revise')
                                focusFieldAfterRender('.refinement-card textarea')
                              }}
                            >
                              Revise current concept
                            </button>
                            <button
                              className={coverRefinementMode === 'new' ? 'is-selected' : ''}
                              type="button"
                              role="radio"
                              aria-checked={coverRefinementMode === 'new'}
                              onClick={() => {
                                setCoverRefinementMode('new')
                                focusFieldAfterRender('.refinement-card textarea')
                              }}
                            >
                              Whole new concept
                            </button>
                          </div>
                          <textarea
                            rows={5}
                            value={imageRefinement}
                            onChange={(event) => setImageRefinement(event.target.value)}
                            placeholder={
                              coverRefinementMode === 'revise'
                                ? 'Example: keep the same scene, but make it more joyful, add flowers, and keep text farther from the edges.'
                                : 'Example: create a completely different cover concept with a sunny garden party and elegant birthday text.'
                            }
                          />
                          {coverDetailChanges.length > 0 && (
                            <p className="field-notice">
                              Your form changes will be applied too: {coverDetailChanges.join(', ')}.
                            </p>
                          )}
                          <div className="credit-action-block">
                            <button
                              className="primary-button cost-button"
                              type="button"
                              disabled={isRefiningImage || (!imageRefinement.trim() && coverDetailChanges.length === 0)}
                              aria-busy={isRefiningImage}
                              onClick={refineImage}
                            >
                              {isRefiningImage ? (
                                'Updating cover...'
                              ) : (
                                <>
                                  <span>
                                    {coverRefinementMode === 'revise' ? 'Revise Card Image' : 'Create New Card Image'}
                                  </span>
                                  <span className="button-points">{coverRevisionCost} credit</span>
                                </>
                              )}
                            </button>
                            {renderCreditsLeft()}
                          </div>
                          {refinementNotice && editorTab === 'front' && renderCreditNeedNotice(refinementNotice)}
                        </div>
                      ) : (
                        <div className="refinement-card inside-refinement-card">
                          <div className="inside-editor-header">
                            <div>
                              <h3>Edit the inside</h3>
                              <p>Change the wording directly. The card on the left updates as you type.</p>
                            </div>
                          </div>
                          <label>
                            Greeting
                            <input
                              value={insideGreeting}
                              onChange={(event) => {
                                setCardGreeting(event.target.value)
                                setEditorHasChanges(true)
                              }}
                            />
                          </label>
                          <label>
                            Inside message
                            <textarea
                              rows={10}
                              value={cardMessage}
                              onChange={(event) => updateCardMessage(event.target.value)}
                            />
                          </label>
                          <label>
                            Closing
                            <input
                              value={cardClosing}
                              onChange={(event) => updateCardClosing(event.target.value)}
                              placeholder="With love,"
                            />
                          </label>
                          <label>
                            Signature name
                            <input
                              value={cardSignatureLabel}
                              onChange={(event) => {
                                signatureEditedByShopperRef.current = true
                                setCardSignature(event.target.value)
                                setEditorHasChanges(true)
                              }}
                            />
                          </label>
                          <button
                            className="ai-copy-link"
                            type="button"
                            onClick={() => {
                              if (!showPolishDialog) {
                                focusFieldAfterRender('.ai-copy-panel textarea')
                              }
                              setShowPolishDialog((current) => !current)
                            }}
                          >
                            {showPolishDialog
                              ? 'Hide AI rewrite'
                              : 'Want AI to create or modify this text?'}
                          </button>
                          {showPolishDialog && (
                            <div className="ai-copy-panel">
                              <label>
                                Tell Card Genie what to change
                                <textarea
                                  rows={4}
                                  value={copyRefinement}
                                  onChange={(event) => setCopyRefinement(event.target.value)}
                                  placeholder="Example: make it shorter, warmer, and mention pickleball."
                                />
                              </label>
                              <div className="credit-action-block">
                                <button
                                  className="primary-button cost-button"
                                  type="button"
                                  disabled={isRefiningCopy || !copyRefinement.trim()}
                                  aria-busy={isRefiningCopy}
                                  onClick={() => void refineCopy()}
                                >
                                  {isRefiningCopy ? (
                                    'Rewriting inside...'
                                  ) : (
                                    <>
                                      <span>Rewrite with AI</span>
                                      <span className="button-points">{aiCopyCost} credit</span>
                                    </>
                                  )}
                                </button>
                                {renderCreditsLeft()}
                              </div>
                              {refinementNotice && editorTab === 'inside' && renderCreditNeedNotice(refinementNotice)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {editorHasChanges && !isRefiningImage && !isRefiningCopy && (
                      <div className="editor-accept-bar">
                        <button className="primary-button" type="button" onClick={acceptEditorChanges}>
                          Accept changes
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>}
      </section>
      {!isRecipientView && !showProofPanel && !showAccountPage && !adminView && !onRemindersPath && !onAccountPath && (
        <section className="home-about" aria-labelledby="home-about-title">
          <h2 id="home-about-title">About Card Genie</h2>
          <p>
            Card Genie creates one-of-a-kind digital greeting cards. Each card gets a custom image inspired by their
            hobbies, personality, and your relationship, plus a personal message written for the occasion. Send it by
            email or text, or have it printed on cardstock and mailed.
          </p>
          <h3>Popular occasions</h3>
          <nav className="home-about-links" aria-label="Popular occasions">
            {homeOccasionLinks.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </nav>
          <p className="home-about-more">
            <a href="/styles/">See all 15 art styles</a>
          </p>
        </section>
      )}
      <footer className="site-footer">
        <div className="footer-primary">
          {!isRecipientView && (
            <button type="button" onClick={openSignIn}>
              {accountButtonLabel}
            </button>
          )}
          {!isRecipientView && <a href="/reminders">Reminders</a>}
          <button
            type="button"
            onClick={() => {
              openContact()
              focusFieldAfterRender(firstEmptyField('.contact-form'))
            }}
          >
            Contact us
          </button>
          <button type="button" onClick={() => void openReviews()}>
            Reviews
          </button>
          <a href="/occasions/">Occasions</a>
          <a href="/faq/">FAQ</a>
        </div>
        <div className="footer-legal">
          <a href="/privacy/">Privacy</a>
          <a href="/terms/">Terms</a>
          {!isRecipientView && (
            <button type="button" onClick={clearCreateCardInputs}>
              Clear all Fields
            </button>
          )}
        </div>
      </footer>
      {reviewsOpen && (
        <div
          className="contact-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeReviews()
          }}
        >
          <div className="contact-dialog reviews-dialog" role="dialog" aria-modal="true" aria-labelledby="reviews-title">
            <button className="contact-close" type="button" onClick={closeReviews} aria-label="Close">
              ×
            </button>
            <div>
              <h3 id="reviews-title">Reviews</h3>
              <p className="contact-subtitle">What shoppers are saying about Card Genie.</p>
            </div>
            {feedbackSource === reviewsPanelSource && (showFeedbackForm || feedbackSubmitted) ? (
              renderFeedbackPrompt(reviewsPanelSource)
            ) : (
              <button className="secondary-button reviews-write" type="button" onClick={() => openFeedbackForm(reviewsPanelSource)}>
                Write a review
              </button>
            )}
            {reviewsError ? (
              <div className="field-notice">{reviewsError}</div>
            ) : publicReviews === null ? (
              <div className="reviews-loading" role="status">
                <span className="reviews-spinner" aria-hidden="true" />
                Loading reviews…
              </div>
            ) : publicReviews.length === 0 ? (
              <p className="reviews-empty">No reviews yet — be the first!</p>
            ) : (
              <ul className="reviews-list">
                {publicReviews.map((review) => (
                  <li key={review.id} className="review-item">
                    {review.rating ? (
                      <div className="review-stars" aria-label={`${review.rating} out of 5 stars`}>
                        {'★'.repeat(review.rating)}
                        <span aria-hidden="true">{'★'.repeat(5 - review.rating)}</span>
                      </div>
                    ) : null}
                    <p className="review-comment">“{review.comment}”</p>
                    <p className="review-meta">
                      {review.name || 'Card Genie shopper'}
                      {review.createdAt
                        ? ` · ${new Date(review.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {contactOpen && (
        <div
          className="contact-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeContact()
          }}
        >
          <div className="contact-dialog" role="dialog" aria-modal="true" aria-labelledby="contact-title">
            <button className="contact-close" type="button" onClick={closeContact} aria-label="Close">
              ×
            </button>
            {contactStatus === 'sent' ? (
              <div className="contact-sent">
                <h3 id="contact-title">Thanks — message sent!</h3>
                <p>
                  We’ll reply to <strong>{contactForm.email}</strong>, usually within one business day.
                </p>
                <button className="primary-button" type="button" onClick={closeContact}>
                  Done
                </button>
              </div>
            ) : (
              <form className="contact-form" onSubmit={submitContact}>
                <div>
                  <h3 id="contact-title">Contact us</h3>
                  <p className="contact-subtitle">Questions, problems, or ideas — we read every message.</p>
                </div>
                <div className="contact-row">
                  <label>
                    Your name
                    <input
                      required
                      maxLength={100}
                      autoComplete="name"
                      value={contactForm.name}
                      onChange={(event) => setContactForm({ ...contactForm, name: event.target.value })}
                    />
                  </label>
                  <label>
                    Your email
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      value={contactForm.email}
                      onChange={(event) => setContactForm({ ...contactForm, email: event.target.value })}
                      placeholder="So we can reply"
                    />
                  </label>
                </div>
                <label>
                  Topic
                  <select
                    required
                    value={contactForm.topic}
                    onChange={(event) => setContactForm({ ...contactForm, topic: event.target.value })}
                  >
                    <option value="" disabled>
                      Pick a topic
                    </option>
                    {contactTopics.map((topic) => (
                      <option key={topic.label} value={topic.label}>
                        {topic.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Message
                  <textarea
                    required
                    rows={6}
                    minLength={10}
                    maxLength={4000}
                    value={contactForm.message}
                    onChange={(event) => setContactForm({ ...contactForm, message: event.target.value })}
                    placeholder={
                      contactTopics.find((topic) => topic.label === contactForm.topic)?.hint ||
                      'Pick a topic above and we’ll suggest what to include.'
                    }
                  />
                </label>
                <label className="contact-trap" aria-hidden="true">
                  Website
                  <input
                    tabIndex={-1}
                    autoComplete="off"
                    value={contactForm.website}
                    onChange={(event) => setContactForm({ ...contactForm, website: event.target.value })}
                  />
                </label>
                {contactError && <p className="contact-error">{contactError}</p>}
                <div className="contact-actions">
                  <button className="primary-button" type="submit" disabled={contactStatus === 'sending'}>
                    {contactStatus === 'sending' && <span className="contact-spinner" aria-hidden="true" />}
                    {contactStatus === 'sending' ? 'Sending…' : 'Send message'}
                  </button>
                  <button className="text-action-link" type="button" onClick={closeContact}>
                    Cancel
                  </button>
                </div>
                <div className="contact-fineprint">
                  <address>{companyAddressLines.join(' · ')}</address>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </main>
  )
}

export default App
