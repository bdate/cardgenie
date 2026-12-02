export type ReminderPartnerId = 'gcu' | 'brem'

export const reminderPartnerFromPath = (pathname: string): ReminderPartnerId | null => {
  const match = pathname.match(/^\/welcome\/(gcu|brem)\/?$/i)
  if (!match) return null
  return match[1].toLowerCase() === 'brem' ? 'brem' : 'gcu'
}

/** Birthday Reminders customers moving their dates over. Not the card-start page at /welcome/brem. */
export const reminderMoveFromPath = (pathname: string) => /^\/welcome\/reminders\/?$/i.test(pathname)

/** The reminders list. Same page with or without the trailing slash. */
export const remindersPageFromPath = (pathname: string) => /^\/reminders\/?$/i.test(pathname)

/** The yearly-plan comparison. Same page with or without the trailing slash. */
export const remindersPlanFromPath = (pathname: string) => /^\/reminders\/plan\/?$/i.test(pathname)

/** The name that goes on a card: each person's first name, when the saved name has more than one. */
export const cardFirstName = (name: string) => {
  const value = String(name || '').trim().replace(/\s+/g, ' ')
  if (!value) return ''
  const people = value.split(/\s*(?:&|\band\b)\s*/i).filter(Boolean)
  const firsts = people.map((person) => {
    const words = person.split(' ')
    return words.length < 2 ? person : words[0]
  })
  return firsts.join(' & ')
}

/** List order starts 3 days before today and walks forward through the year. */
export const reminderListRank = (month: number, day: number, today = new Date()) => {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  start.setDate(start.getDate() - 3)
  const startKey = start.getMonth() * 32 + start.getDate()
  let key = (month - 1) * 32 + day
  if (key < startKey) key += 12 * 32
  return key
}

type ReminderSortable = { month: number; day: number; name: string }

/** Same order as the reminders page: upcoming dates first, then name. */
export const compareReminders = (a: ReminderSortable, b: ReminderSortable, today = new Date()) =>
  reminderListRank(a.month, a.day, today) - reminderListRank(b.month, b.day, today) || a.name.localeCompare(b.name)

export const sortReminders = <T extends ReminderSortable>(items: T[], today = new Date()) =>
  items.slice().sort((a, b) => compareReminders(a, b, today))
