import { isRealMonthDay } from './reminder-dates.js'

const months = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
}

const headerKey = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '')

const columns = {
  name: ['name', 'fullname'],
  first: ['first', 'firstname', 'givenname', 'given'],
  last: ['last', 'lastname', 'surname', 'familyname', 'family'],
  occasion: ['occasion', 'event', 'type', 'celebration'],
  date: ['date', 'eventdate', 'birthday'],
  month: ['month'],
  day: ['day'],
  year: ['year', 'birthyear'],
  email: ['email', 'emailaddress'],
  phone: ['phone', 'mobile', 'cell', 'cellphone', 'telephone'],
}

const parseTable = (text) => {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const headerEnd = src.search(/\r?\n/)
  const header = headerEnd === -1 ? src : src.slice(0, headerEnd)
  const commas = (header.match(/,/g) || []).length
  const tabs = (header.match(/\t/g) || []).length
  const delimiter = tabs > commas ? '\t' : ','
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < src.length; index += 1) {
    const char = src[index]
    if (quoted) {
      if (char === '"') {
        if (src[index + 1] === '"') {
          cell += '"'
          index += 1
        } else quoted = false
      } else cell += char
      continue
    }
    if (char === '"') {
      quoted = true
      continue
    }
    if (char === delimiter) {
      row.push(cell)
      cell = ''
      continue
    }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && src[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some((item) => item.trim())) rows.push(row)
      row = []
      cell = ''
      continue
    }
    cell += char
  }
  if (cell.length || row.length) {
    row.push(cell)
    if (row.some((item) => item.trim())) rows.push(row)
  }
  return rows
}

const columnIndex = (headers, names) => headers.findIndex((header) => names.includes(header))

const cell = (row, index) => (index < 0 ? '' : String(row[index] || '').trim())

const personName = (first, last) => [first, last].map((part) => String(part || '').trim()).filter(Boolean).join(' ')

const displayName = (first, last) => {
  const firsts = String(first || '').split(':')
  const lasts = String(last || '').split(':')
  const count = Math.max(firsts.length, lasts.length)
  const people = []
  for (let index = 0; index < count; index += 1) {
    const name = personName(firsts[index], lasts[index] || (lasts.length === 1 ? lasts[0] : ''))
    if (name) people.push(name)
  }
  return people.join(' & ')
}

const cleanEmail = (value) => {
  const email = String(value || '').split(/[:;,]/).map((part) => part.trim().toLowerCase()).find((part) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(part))
  return email || ''
}

const cleanPhone = (value) => {
  const part = String(value || '').split(/[:;]/).map((item) => item.trim()).find((item) => item.replace(/\D/g, '').length >= 10)
  if (!part) return ''
  const digits = part.replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return ten.length === 10 ? ten : ''
}

const yearNumber = (value) => {
  const text = String(value || '').trim()
  if (!text) return null
  const year = Math.floor(Number(text))
  if (!Number.isFinite(year)) return null
  if (year >= 1900 && year <= 2100) return year
  if (year >= 0 && year < 100) return year >= 30 ? 1900 + year : 2000 + year
  return null
}

const monthNumber = (value) => {
  const text = String(value || '').trim().toLowerCase()
  if (!text) return 0
  if (months[text]) return months[text]
  const number = Math.floor(Number(text))
  return number >= 1 && number <= 12 ? number : 0
}

const parseDate = (value) => {
  const text = String(value || '').trim()
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (match) return { month: Number(match[2]), day: Number(match[3]), year: yearNumber(match[1]) }
  match = text.match(/^(\d{1,2})[/. -](\d{1,2})(?:[/. -](\d{2,4}))?$/)
  if (match) return { month: Number(match[1]), day: Number(match[2]), year: match[3] ? yearNumber(match[3]) : null }
  match = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:,?\s+(\d{2,4}))?$/)
  if (match && months[match[1].toLowerCase()]) return { month: months[match[1].toLowerCase()], day: Number(match[2]), year: match[3] ? yearNumber(match[3]) : null }
  return null
}

const occasionName = (value) => {
  const text = String(value || '').trim().replace(/\s+/g, ' ')
  const key = text.toLowerCase()
  if (!key) return 'Birthday'
  if (key === 'birthday') return 'Birthday'
  if (key === 'anniversary') return 'Anniversary'
  if (key === 'work anniversary' || key === 'employment anniv') return 'Work anniversary'
  if (key === 'sympathy') return 'Sympathy'
  return text.slice(0, 60)
}

/** A spreadsheet of dates. A row needs a name and a date. A blank occasion is a birthday. */
export const previewReminderSheet = (text) => {
  const table = parseTable(text)
  if (table.length < 2) return null
  const headers = table[0].map(headerKey)
  const index = Object.fromEntries(Object.entries(columns).map(([name, aliases]) => [name, columnIndex(headers, aliases)]))
  const hasName = index.name >= 0 || index.first >= 0 || index.last >= 0
  const hasDate = index.date >= 0 || (index.month >= 0 && index.day >= 0)
  if (!hasName || !hasDate) return null
  const items = []
  const skipped = { notes: 0, tests: 0, names: 0, dates: 0 }
  for (const row of table.slice(1)) {
    const named = cell(row, index.name).replace(/\s+/g, ' ')
    const name = (named || displayName(cell(row, index.first), cell(row, index.last))).slice(0, 80)
    const fromDate = parseDate(cell(row, index.date))
    const month = fromDate?.month || monthNumber(cell(row, index.month))
    const day = fromDate?.day || Math.floor(Number(cell(row, index.day)))
    const year = yearNumber(cell(row, index.year)) || fromDate?.year || null
    if (!name) {
      skipped.names += 1
      continue
    }
    if (!isRealMonthDay(month, day)) {
      skipped.dates += 1
      continue
    }
    items.push({
      name,
      occasion: occasionName(cell(row, index.occasion)),
      month,
      day,
      year,
      email: cleanEmail(cell(row, index.email)),
      phone: cleanPhone(cell(row, index.phone)),
    })
  }
  const setAside = skipped.notes + skipped.tests + skipped.names + skipped.dates
  return { dates: items.length, setAside, skipped, names: items.slice(0, 4).map((item) => item.name), items }
}
