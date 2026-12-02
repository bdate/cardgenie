import { previewBremReminders } from '../worker/brem-reminders.js'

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
}

export const readBremReminders = (text: string) => previewBremReminders(text) as BremReminderPreview | null
