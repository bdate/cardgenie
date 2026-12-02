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
