// Cloudflare Pages Function. public/_routes.json limits which paths reach this file.
// Everything else is served as static files. Other /gcu spellings (e.g. /Gcu/) still
// work via the script in index.html.
const API_ORIGIN = 'https://api.card-genie.com'
const REMINDER_WELCOME = /^\/welcome\/(gcu|brem|reminders)\/?$/i
const REMINDERS_LANDING = /^\/reminders\/?$/i
const REMINDERS_PLAN = /^\/reminders\/plan\/?$/i
const REMINDER_SAMPLES = /^\/reminders\/samples\/?$/i
const REMINDER_SAMPLE_CARDS = /^\/reminders\/samples\/cards\/?$/i
const ACCOUNT_PAGE = /^\/account(?:\/(?:profile|recipients|scheduled|cards|credits|printed|delete))?\/?$/i

export const onRequestGet = async ({ request, env, next }) => {
  const path = new URL(request.url).pathname
  // Same page with or without the trailing slash. A static rewrite to index.html
  // gets sent to the homepage, so this returns the app shell and leaves the address.
  // Signed-out /reminders is the public landing page. The page itself opens the
  // signed-in list when a saved session is already on the device.
  if (REMINDERS_LANDING.test(path)) {
    const page = await env.ASSETS.fetch(new URL('/reminders/index.html', request.url))
    if (page.ok) {
      const headers = new Headers(page.headers)
      headers.set('content-type', 'text/html; charset=utf-8')
      headers.set('cache-control', 'no-cache')
      return new Response(page.body, { status: 200, headers })
    }
  }
  if (REMINDER_SAMPLES.test(path) || REMINDER_SAMPLE_CARDS.test(path)) {
    const file = REMINDER_SAMPLE_CARDS.test(path) ? '/reminders/samples/cards/index.html' : '/reminders/samples/index.html'
    const page = await env.ASSETS.fetch(new URL(file, request.url))
    if (page.ok) {
      const headers = new Headers(page.headers)
      headers.set('content-type', 'text/html; charset=utf-8')
      headers.set('cache-control', 'no-cache')
      headers.set('x-robots-tag', 'noindex')
      return new Response(page.body, { status: 200, headers })
    }
  }
  if (REMINDER_WELCOME.test(path) || REMINDERS_PLAN.test(path) || ACCOUNT_PAGE.test(path)) {
    const shell = await env.ASSETS.fetch(new URL('/', request.url))
    return new Response(shell.body, { status: 200, headers: shell.headers })
  }
  // /gcu/<card#> is the product page. /gcu/<card#>/go is the same page and starts the animation.
  const match = path.match(/^\/gcu\/0*(\d{1,10})(?:\/go)?\/?$/i)
  if (!match) {
    return next()
  }
  const page = await fetch(`${API_ORIGIN}/gcu/${match[1]}`)
  if (!page.ok) {
    return next()
  }
  return new Response(page.body, {
    // GCU's own product pages should rank for these cards, not this copy.
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-robots-tag': 'noindex' },
  })
}
