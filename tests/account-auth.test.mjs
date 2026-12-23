import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const output = ts.transpileModule(readFileSync(new URL('../src/accountAuth.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
}).outputText
const auth = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)

test('a US mobile number is ready for a sign-in code', () => {
  const phone = auth.validateSignInPhone('(925) 555-1234')
  assert.equal(phone.ok, true)
  assert.equal(phone.value, '+19255551234')
  assert.equal(auth.validateSignInPhone('').ok, false)
  assert.equal(auth.validateSignInPhone('925555').ok, false)
})

test('an email address is ready for a sign-in code', () => {
  const email = auth.validateSignInEmail(' Jamie@Example.com ')
  assert.equal(email.ok, true)
  assert.equal(email.value, 'jamie@example.com')
  assert.equal(auth.validateSignInEmail('jamie').ok, false)
})

test('a saved sign-in keeps the same session the rest of Card Genie reads', () => {
  const values = new Map()
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const session = auth.sessionFromSignIn(
    { token: 'tok-1', phoneE164: '+19255551234', email: 'jamie@example.com' },
    { phone: '+19255551234' },
  )
  auth.saveAccountSession(session)
  assert.deepEqual(auth.readAccountSession(), {
    token: 'tok-1',
    phoneE164: '+19255551234',
    copyEmail: 'jamie@example.com',
  })
  const emailOnly = auth.sessionFromSignIn(
    { token: 'tok-2', phoneE164: 'email:jamie@example.com', email: 'jamie@example.com' },
    { email: 'jamie@example.com' },
  )
  assert.equal(emailOnly.phoneE164, '')
  assert.equal(emailOnly.copyEmail, 'jamie@example.com')
})

test('the Birthday Reminders move page keeps account create on the same page', () => {
  const source = readFileSync(new URL('../src/ReminderMove.tsx', import.meta.url), 'utf8')
  assert.match(source, /Create your account/)
  assert.match(source, /ReminderAccountGate/)
  assert.match(source, /showJoin/)
  assert.doesNotMatch(source, /Join Card Genie/)
  assert.doesNotMatch(source, /joinHref/)
})
