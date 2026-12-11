/** Holiday list parsing and send pricing. The half-off price runs through January 1, 2027 Pacific. */

export const HOLIDAY_LIST_MIN = 5
export const HOLIDAY_LIST_MAX = 100
/** Midnight at the start of January 2, 2027, Pacific (PST). The special is good through January 1. */
export const HOLIDAY_SPECIAL_ENDS_AT = Date.parse('2027-01-02T08:00:00.000Z')

const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const phonePattern = /(?:\+?1[\s.-]*)?(?:\(\d{3}\)|\d{3})[\s.-]*\d{3}[\s.-]*\d{4}/g

export const holidaySpecialActive = (now = Date.now()) => Number(now) < HOLIDAY_SPECIAL_ENDS_AT

export const sendCreditCostForCount = (count, now = Date.now()) => {
  const people = Math.max(0, Math.floor(Number(count) || 0))
  // One card is always 3 credits, including during the holiday, so the 2-credit
  // phone bonus cannot cover a first send. A longer holiday list is 1 credit a
  // person once that total is at least 3.
  if (people <= 1) return 3
  if (holidaySpecialActive(now)) return Math.max(3, people)
  if (people < HOLIDAY_LIST_MIN) return Math.max(3, 2 * people)
  if (people <= 24) return people * 2
  return people
}

export const holidayPriceNote = (now = Date.now()) =>
  holidaySpecialActive(now)
    ? 'Through January 1, a group send is 1 credit a person, and a send is never less than 3 credits.'
    : '5 to 24 people are 2 credits each. 25 or more are 1 credit each.'

const cleanName = (value = '') =>
  String(value || '')
    .replace(emailPattern, ' ')
    .replace(phonePattern, ' ')
    .replace(/[<>"“”]+/g, ' ')
    .replace(/^[\s,;|:-]+|[\s,;|:-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()

export const isHouseholdName = (name = '') => {
  const value = String(name || '').trim()
  if (!value) return false
  if (/^the\s+\S/i.test(value)) return true
  if (/\b(family|families|household|everyone)\b/i.test(value)) return true
  if (/\band\b/i.test(value)) return true
  return false
}

const kinTitlePattern = /^(aunt|auntie|uncle|grandma|grandpa|grandmother|grandfather|granny|nana|papa|cousin)$/i

export const personFirstName = (name = '') => {
  const value = String(name || '').trim()
  if (!value || isHouseholdName(value)) return ''
  const words = value.split(/\s+/).filter(Boolean).map((word) => word.replace(/[,.]+$/g, ''))
  if (words.length >= 2 && kinTitlePattern.test(words[0])) return words[1]
  return words[0] || ''
}

export const envelopeNameFor = (name = '') => String(name || '').trim()

export const insideLineFor = (name = '') => {
  const first = personFirstName(name)
  return first ? `${first},` : ''
}

export const deliveryOpenName = (name = '') => {
  const value = String(name || '').trim()
  if (!value) return ''
  if (isHouseholdName(value)) return value
  return personFirstName(value)
}

const digitsOf = (phone = '') => String(phone || '').replace(/\D/g, '')

export const normalizeListPhone = (phone = '') => {
  const digits = digitsOf(phone)
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return ''
}

export const formatListPhone = (phone = '') => {
  const normalized = normalizeListPhone(phone)
  const digits = digitsOf(normalized).slice(-10)
  if (digits.length !== 10) return String(phone || '')
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

const contactsIn = (text = '') => {
  const source = String(text || '')
  const found = []
  for (const match of source.matchAll(emailPattern)) {
    found.push({ kind: 'email', value: match[0].toLowerCase(), index: match.index ?? 0 })
  }
  for (const match of source.matchAll(phonePattern)) {
    const normalized = normalizeListPhone(match[0])
    if (!normalized) continue
    found.push({ kind: 'text', value: normalized, index: match.index ?? 0 })
  }
  found.sort((a, b) => a.index - b.index)
  return found
}

const rowFromChunk = (chunk, index) => {
  const contacts = contactsIn(chunk)
  const name = cleanName(chunk)
  const primary = contacts[0] || null
  const alternate = contacts.find((contact) => contact.kind !== primary?.kind) || null
  const id = `row-${index}-${primary?.value || name || 'blank'}`
  if (!primary) {
    return {
      id,
      name,
      method: '',
      destination: '',
      alternateMethod: '',
      alternateDestination: '',
      ok: false,
      problem: name ? 'Add an email or mobile number.' : 'This line has no person and no contact.',
      envelope: '',
      insideLine: '',
    }
  }
  const seen = new Set([primary.value])
  const extra = alternate && !seen.has(alternate.value) ? alternate : null
  return {
    id,
    name,
    method: primary.kind,
    destination: primary.value,
    alternateMethod: extra?.kind || '',
    alternateDestination: extra?.value || '',
    ok: true,
    problem: '',
    envelope: name ? `To ${name}` : '',
    insideLine: insideLineFor(name),
  }
}

const looksLikeHeader = (line = '') => {
  const value = line.toLowerCase()
  return /\b(name|email|e-mail|phone|mobile|cell)\b/.test(value) && !contactsIn(line).length
}

const splitChunks = (text = '') => {
  const chunks = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || looksLikeHeader(trimmed)) continue
    const pieces = trimmed.split(/\s*;\s*/).map((piece) => piece.trim()).filter(Boolean)
    chunks.push(...pieces)
  }
  return chunks
}

export const parseHolidayList = (text = '') => {
  const rows = []
  const seen = new Map()
  splitChunks(text).forEach((chunk, index) => {
    const row = rowFromChunk(chunk, index)
    if (row.ok) {
      const prior = seen.get(row.destination)
      if (prior) {
        row.ok = false
        row.problem = 'Already on the list.'
      } else {
        seen.set(row.destination, row.id)
      }
    }
    rows.push(row)
  })
  return rows
}

export const readyHolidayRows = (rows = []) => rows.filter((row) => row.ok)

export const listSendProblem = (rows = []) => {
  const ready = readyHolidayRows(rows)
  if (!ready.length) return 'Add at least one person with an email or mobile number.'
  if (ready.length < HOLIDAY_LIST_MIN) {
    return `A list starts at ${HOLIDAY_LIST_MIN} people. Add ${HOLIDAY_LIST_MIN - ready.length} more, or use Email or Text for a smaller group.`
  }
  if (ready.length > HOLIDAY_LIST_MAX) {
    return `The first version sends up to ${HOLIDAY_LIST_MAX} people. This list has ${ready.length}.`
  }
  return ''
}

export const googleSheetExportUrl = (input = '') => {
  const url = String(input || '').trim()
  const match = url.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i)
  if (!match) return ''
  const gid = url.match(/[?&#]gid=(\d+)/)
  return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv${gid ? `&gid=${gid[1]}` : ''}`
}
