const keptEvents = new Map([
  ['birthday', 'Birthday'],
  ['anniversary', 'Anniversary'],
  ['employment anniv', 'Work anniversary'],
  ['sympathy', 'Sympathy'],
])
const testEmail = /(^|[.+_-])(test\d*|tst\d+|demo)($|[.+_-])/i
const months = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
}

const cell = (row, name) => String(row[name] || '').trim()

const personName = (first, last) => [first, last].map((part) => String(part || '').trim()).filter(Boolean).join(' ')

/** First and last name. Couples are one row, with the two people joined by &. Nicknames are not used. */
const displayName = (row) => {
  const firsts = cell(row, 'firstname').split(':')
  const lasts = cell(row, 'lastname').split(':')
  const count = Math.max(firsts.length, lasts.length)
  const people = []
  for (let index = 0; index < count; index += 1) {
    const last = lasts[index] || (lasts.length === 1 ? lasts[0] : '')
    const name = personName(firsts[index], last)
    if (name) people.push(name)
  }
  return people.join(' & ')
}

const isTestRow = (row) => {
  if (/^fake$/i.test(cell(row, 'lastname'))) return true
  return cell(row, 'email').split(':').some((email) => testEmail.test(email.split('@')[0] || ''))
}

const firstEmail = (value) =>
  String(value || '')
    .split(':')
    .map((part) => part.trim().toLowerCase())
    .find((part) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(part)) || ''

const firstPhone = (value) => {
  const part = String(value || '')
    .split(':')
    .map((item) => item.replace(/[a-z]/gi, '').trim())
    .find((item) => item.replace(/\D/g, '').length >= 10)
  if (!part) return ''
  const digits = part.replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return ten.length === 10 ? ten : ''
}

const rowsFromFile = (text) => {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
  const headers = (lines.shift() || '').split('\t').map((header) => header.trim().toLowerCase())
  if (!headers.includes('event') || !headers.includes('event_date')) return null
  return lines.map((line) => {
    const values = line.split('\t')
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || '']))
  })
}

/** Yearly dates from a Birthday Reminders .bds export. Interests are ignored. */
export const previewBremReminders = (text) => {
  const rows = rowsFromFile(text)
  if (!rows) return null
  const names = []
  const items = []
  const skipped = { notes: 0, tests: 0, names: 0, dates: 0 }
  for (const row of rows) {
    const name = displayName(row)
    const match = cell(row, 'event_date').match(/^([A-Za-z]+) (\d{1,2}), (\d{1,4})$/)
    const occasion = keptEvents.get(cell(row, 'event').toLowerCase())
    if (isTestRow(row)) {
      skipped.tests += 1
      continue
    }
    if (!name) {
      skipped.names += 1
      continue
    }
    if (!occasion) {
      skipped.notes += 1
      continue
    }
    if (!match) {
      skipped.dates += 1
      continue
    }
    const month = months[match[1].toLowerCase()]
    const day = Number(match[2])
    const yearNumber = Number(match[3])
    const year = yearNumber >= 1900 && yearNumber <= 2100 ? yearNumber : null
    if (!month || day < 1 || day > 31) {
      skipped.dates += 1
      continue
    }
    items.push({
      name,
      occasion,
      month,
      day,
      year,
      email: firstEmail(cell(row, 'email')),
      phone: firstPhone(cell(row, 'phone')),
    })
    if (names.length < 4) names.push(name)
  }
  const setAside = skipped.notes + skipped.tests + skipped.names + skipped.dates
  return { dates: items.length, setAside, skipped, names, items }
}
