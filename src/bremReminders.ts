import { previewBremReminders } from '../worker/brem-reminders.js'
import { previewReminderSheet } from '../worker/reminder-sheet.js'

export type BremReminderItem = {
  name: string
  occasion: string
  month: number
  day: number
  year: number | null
  email: string
  phone: string
}

export type ImportSkipCounts = {
  notes: number
  tests: number
  names: number
  dates: number
}

export type BremReminderPreview = {
  dates: number
  setAside: number
  skipped?: ImportSkipCounts
  names: string[]
  items: BremReminderItem[]
  kind?: 'bds' | 'sheet'
}

export const readBremReminders = (text: string) => previewBremReminders(text) as BremReminderPreview | null

/** Birthday Reminders export, or a spreadsheet with a name and a date. */
export const readReminderFile = (text: string): BremReminderPreview | null => {
  const bds = previewBremReminders(text)
  if (bds) return { ...(bds as BremReminderPreview), kind: 'bds' }
  const sheet = previewReminderSheet(text)
  if (sheet) return { ...(sheet as BremReminderPreview), kind: 'sheet' }
  return null
}

const skipTotal = (skipped?: ImportSkipCounts | null) =>
  skipped ? skipped.notes + skipped.tests + skipped.names + skipped.dates : 0

const countedReason = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`

/** Why rows were left out of an import. */
export const importSkipMessage = (skipped?: ImportSkipCounts | null) => {
  const total = skipTotal(skipped)
  if (!skipped || !total) return ''
  const lead = total === 1 ? '1 row was left out.' : `${total} rows were left out.`
  const only = [
    skipped.notes === total ? (total === 1 ? 'It was a one-time note, not a yearly date.' : 'Those were one-time notes, not yearly dates.') : '',
    skipped.tests === total ? (total === 1 ? 'It was a test entry.' : 'Those were test entries.') : '',
    skipped.names === total ? (total === 1 ? 'It was missing a name.' : 'Those were missing a name.') : '',
    skipped.dates === total ? (total === 1 ? 'It was missing a date, or the date could not be read.' : 'Those were missing a date, or the date could not be read.') : '',
  ].find(Boolean)
  if (only) return `${lead} ${only}`
  const reasons = [
    skipped.notes ? countedReason(skipped.notes, 'was a one-time note', 'were one-time notes') : '',
    skipped.tests ? countedReason(skipped.tests, 'was a test entry', 'were test entries') : '',
    skipped.names ? countedReason(skipped.names, 'was missing a name', 'were missing a name') : '',
    skipped.dates ? countedReason(skipped.dates, 'was missing a date, or the date could not be read', 'were missing a date, or the date could not be read') : '',
  ].filter(Boolean)
  return `${lead} ${reasons.join('. ')}.`
}

export const importErrorLines = (text: string) => {
  const split = text.indexOf('. ')
  if (split < 0) return [text]
  return [text.slice(0, split + 1), text.slice(split + 2)]
}

export const importFileError = (preview: BremReminderPreview | null) => {
  if (!preview || (preview.dates === 0 && preview.setAside === 0)) {
    return 'We could not read that file. Use a Birthday Reminders export, or a spreadsheet saved as .csv with a name and a date on each row.'
  }
  if (preview.dates === 0) {
    return `None of the rows in that file could be saved. ${importSkipMessage(preview.skipped)}`.trim()
  }
  return ''
}

export const savedImportPayload = (preview: BremReminderPreview) => ({
  items: preview.items,
  skipped: preview.skipped || { notes: 0, tests: 0, names: 0, dates: 0 },
})

export const readSavedImport = (raw: string | null) => {
  try {
    const saved = JSON.parse(raw || 'null')
    if (Array.isArray(saved) && saved.length) return { items: saved as BremReminderItem[], skipped: null }
    if (saved && Array.isArray(saved.items) && saved.items.length) {
      return { items: saved.items as BremReminderItem[], skipped: (saved.skipped || null) as ImportSkipCounts | null }
    }
  } catch { /* A new file can still be chosen. */ }
  return null
}
