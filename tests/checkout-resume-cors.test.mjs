import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the card owner key is allowed on browser requests', () => {
  const worker = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8')
  const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8')
  assert.match(worker, /Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Card-Edit-Key'/)
  assert.match(server, /Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Card-Edit-Key'/)
})

test('payment returns always check that checkout, credits, and the card went as planned', () => {
  const worker = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const reminders = readFileSync(new URL('../src/Reminders.tsx', import.meta.url), 'utf8')
  const gcu = readFileSync(new URL('../worker/gcu-page.html', import.meta.url), 'utf8')

  assert.match(worker, /\/api\/billing\/return-check/)
  assert.match(worker, /session_id=\{CHECKOUT_SESSION_ID\}/)
  assert.match(worker, /reminders=paid&session_id=\{CHECKOUT_SESSION_ID\}/)
  assert.match(app, /\/api\/billing\/return-check/)
  assert.match(app, /Checking that your payment went through/)
  assert.match(app, /The card did not come back after payment/)
  assert.match(app, /Your card is back, but it was not sent/)
  assert.match(reminders, /\/api\/billing\/return-check/)
  assert.match(reminders, /We could not confirm the yearly plan yet/)
  assert.match(gcu, /\/api\/billing\/return-check/)
  assert.match(gcu, /Checking that your payment went through/)
})
