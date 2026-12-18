export const accountPages = {
  home: {
    title: 'My account',
    blurb: 'Your cards, dates, and saved details.',
  },
  profile: {
    title: 'Your profile',
    blurb: 'Your name, email, and mailing address.',
  },
  recipients: {
    title: 'Your recipients',
    blurb: 'People you’ve sent a card to.',
  },
  scheduled: {
    title: 'Scheduled cards',
    blurb: 'Cards waiting to go out.',
  },
  cards: {
    title: 'Cards and sends',
    blurb: 'Cards you’ve made and where they went.',
  },
  credits: {
    title: 'Credit activity',
    blurb: 'Credits added and used.',
  },
  printed: {
    title: 'Printed cards',
    blurb: 'Cards ordered in the mail.',
  },
  delete: {
    title: 'Delete account',
    blurb: 'Your dates, cards, credits, and sign-in.',
  },
} as const

export type AccountPageId = keyof typeof accountPages

export const accountSectionLinks = [
  { href: '/account/profile', label: 'Your profile', detail: 'Your name, email, and mailing address.' },
  { href: '/reminders', label: 'My Reminders', detail: 'Dates you want remembered.' },
  { href: '/account/recipients', label: 'Your recipients', detail: 'People you’ve sent a card to.' },
  { href: '/account/scheduled', label: 'Scheduled cards', detail: 'Cards waiting to go out.' },
  { href: '/account/cards', label: 'Cards and sends', detail: 'Cards you’ve made and where they went.' },
  { href: '/account/credits', label: 'Credit activity', detail: 'Credits added and used.' },
  { href: '/account/printed', label: 'Printed cards', detail: 'Cards ordered in the mail.' },
  { href: '/account/delete', label: 'Delete account', detail: 'Your dates, cards, credits, and sign-in.' },
] as const

/** Same page with or without the trailing slash. Unknown account paths are not a page. */
export const accountPageFromPath = (pathname: string): AccountPageId | null => {
  const match = pathname.match(/^\/account(?:\/(profile|recipients|scheduled|cards|credits|printed|delete))?\/?$/i)
  if (!match) return null
  return (match[1]?.toLowerCase() as AccountPageId | undefined) || 'home'
}
