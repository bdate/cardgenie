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

export type BremReminderPreview = {
  dates: number
  setAside: number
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
