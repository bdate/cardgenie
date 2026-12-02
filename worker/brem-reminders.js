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

const displayName = (row) => {
  const nickname = cell(row, 'nickname')
  if (nickname.includes('&')) return nickname
  return cell(row, 'firstname').split(':')[0].trim()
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
  let setAside = 0
  for (const row of rows) {
    const name = displayName(row)
    const match = cell(row, 'event_date').match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/)
    const occasion = keptEvents.get(cell(row, 'event').toLowerCase())
    if (!name || !match || !occasion || isTestRow(row)) {
      setAside += 1
      continue
    }
    const month = months[match[1].toLowerCase()]
    const day = Number(match[2])
    const year = Number(match[3])
    if (!month || day < 1 || day > 31) {
      setAside += 1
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
  return { dates: items.length, setAside, names, items }
}
