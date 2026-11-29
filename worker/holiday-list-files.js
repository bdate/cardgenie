/** Turn contact-list files into plain lines for parseHolidayList. */

import { googleSheetExportUrl } from './holiday-list.js'

const decodeText = (bytes) => new TextDecoder('utf-8', { fatal: false }).decode(bytes)

export { googleSheetExportUrl }

const skipGroup = (text, names) => {
  const pattern = new RegExp(`\\{\\\\\\*?\\\\?(?:${names.join('|')})`, 'i')
  let result = text
  let match = pattern.exec(result)
  while (match) {
    let depth = 0
    let end = match.index
    for (; end < result.length; end += 1) {
      const ch = result[end]
      if (ch === '{') depth += 1
      else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          end += 1
          break
        }
      }
    }
    result = result.slice(0, match.index) + result.slice(end)
    match = pattern.exec(result)
  }
  return result
}

export const rtfToPlainText = (input = '') => {
  let text = String(input || '').replace(/^\uFEFF/, '')
  if (!/^\s*\{\\rtf/i.test(text)) return text.trim()
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  text = skipGroup(text, [
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'datastore',
    'themedata',
    'xmlnstbl',
    'generator',
    'expandedcolortbl',
    'listtable',
    'listoverridetable',
  ])
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '{' || ch === '}') continue
    if (ch === '\\') {
      const next = text[i + 1] || ''
      if (next === '\\' || next === '{' || next === '}') {
        out += next
        i += 1
        continue
      }
      if (next === '\n') {
        out += '\n'
        i += 1
        continue
      }
      if (next === "'") {
        const hex = text.slice(i + 2, i + 4)
        if (/^[0-9a-f]{2}$/i.test(hex)) {
          out += String.fromCharCode(Number.parseInt(hex, 16))
          i += 3
        }
        continue
      }
      const word = /^([a-zA-Z]+)(-?\d+)? ?/.exec(text.slice(i + 1))
      if (!word) continue
      const name = word[1].toLowerCase()
      if (name === 'par' || name === 'line') out += '\n'
      else if (name === 'tab') out += '\t'
      else if (name === 'u') {
        let code = Number(word[2] || 0)
        if (code < 0) code += 65536
        out += String.fromCodePoint(code)
        i += word[0].length
        const fallback = text[i + 1]
        if (fallback && fallback !== '\\' && fallback !== '{' && fallback !== '}' && fallback !== '\n') i += 1
        continue
      }
      i += word[0].length
      continue
    }
    if (ch === '\n') {
      if (text[i - 1] !== '\\') out += '\n'
      continue
    }
    out += ch
  }
  return out
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => /[A-Za-z0-9@]/.test(line))
    .join('\n')
    .trim()
}

const decodeVcardValue = (value = '') =>
  String(value || '')
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .replace(/\s+/g, ' ')
    .trim()

export const vcardToPlainText = (input = '') => {
  const raw = String(input || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!/BEGIN:VCARD/i.test(raw)) return raw.trim()
  const unfolded = raw.replace(/\n[ \t]/g, '')
  const lines = []
  for (const card of unfolded.split(/BEGIN:VCARD/i).slice(1)) {
    const body = (card.split(/END:VCARD/i)[0] || '').trim()
    let name = ''
    const emails = []
    const phones = []
    for (const line of body.split('\n')) {
      const trimmed = line.trim()
      const splitAt = trimmed.indexOf(':')
      if (splitAt <= 0) continue
      const left = trimmed.slice(0, splitAt)
      const value = decodeVcardValue(trimmed.slice(splitAt + 1))
      if (!value) continue
      const [namePart, ...params] = left.split(';')
      const prop = (namePart.split('.').pop() || '').toUpperCase()
      const paramText = params.join(';').toUpperCase()
      if (prop === 'FN' && !name) name = value
      if (prop === 'N' && !name) {
        const [family, given, additional] = value.split(';').map((part) => part.trim())
        name = [given, additional, family].filter(Boolean).join(' ')
      }
      if (prop === 'EMAIL') emails.push(value)
      if (prop === 'TEL') phones.push({ value, paramText })
    }
    const phone = (phones.find((entry) => /CELL|MOBILE|IPHONE/.test(entry.paramText)) || phones[0])?.value || ''
    const row = [name, emails[0] || '', phone].filter(Boolean)
    if (row.length) lines.push(row.join('\t'))
  }
  return lines.join('\n')
}

const isZip = (bytes) => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b
const isOle = (bytes) => bytes.length > 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0

const rowsToText = (rows = []) =>
  rows
    .map((row) => (Array.isArray(row) ? row : []).map((cell) => String(cell ?? '').trim()).filter(Boolean).join('\t'))
    .filter(Boolean)
    .join('\n')

export const spreadsheetBytesToText = async (buffer) => {
  const XLSX = await import('xlsx')
  const book = XLSX.read(buffer, { type: 'array' })
  const blocks = []
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name]
    if (!sheet) continue
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' })
    const text = rowsToText(rows)
    if (text) blocks.push(text)
  }
  return blocks.join('\n')
}

const xmlText = (value = '') =>
  String(value || '')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<w:p[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))

export const docxBytesToText = async (buffer) => {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(buffer)
  const file = zip.file('word/document.xml')
  if (!file) return ''
  const xml = await file.async('string')
  return xmlText(xml)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export const readHolidayListBytes = async (bytes, fileName = '') => {
  const name = String(fileName || '').toLowerCase()
  if (name.endsWith('.pdf')) {
    return { error: 'Copy the names out of the PDF into the box, or save the list as Excel or CSV.' }
  }
  if (name.endsWith('.pages') || name.endsWith('.numbers')) {
    return { error: 'Save that file as Excel or CSV, then choose it here.' }
  }
  if (name.endsWith('.gsheet')) {
    return { error: 'That is a Drive shortcut, not the sheet. Paste the Google Sheets link, or download the sheet as Excel or CSV.' }
  }
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (data.byteLength > 5 * 1024 * 1024) {
    return { error: 'That file is too large. Save the list as CSV and try that.' }
  }
  if (name.endsWith('.vcf') || /BEGIN:VCARD/i.test(decodeText(data.slice(0, 400)))) {
    return { text: vcardToPlainText(decodeText(data)) }
  }
  if (name.endsWith('.rtf') || /^\s*\{\\rtf/i.test(decodeText(data.slice(0, 200)))) {
    return { text: rtfToPlainText(decodeText(data)) }
  }
  if (name.endsWith('.docx')) {
    const text = await docxBytesToText(data)
    return text ? { text } : { error: 'That Word file had no list to read.' }
  }
  if (/\.(xlsx|xls|ods)$/.test(name) || isOle(data)) {
    const text = await spreadsheetBytesToText(data)
    return text ? { text } : { error: 'That spreadsheet had no list to read.' }
  }
  if (isZip(data)) {
    return { error: 'Save that file as Excel, CSV, or plain text, then choose it here.' }
  }
  if (/\.(txt|csv|tsv|text)$/.test(name) || !name.includes('.')) {
    const text = decodeText(data).trim()
    return text ? { text } : { error: 'That file was empty.' }
  }
  return { error: 'Use a text, CSV, Excel, Word, RTF, or contacts (.vcf) file.' }
}
