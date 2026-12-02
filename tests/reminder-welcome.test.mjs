import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const output = ts.transpileModule(readFileSync(new URL('../src/reminderPartner.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
}).outputText
const { cardFirstName, reminderListRank, reminderMoveFromPath, reminderPartnerFromPath, remindersPageFromPath, remindersPlanFromPath } = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)

test('reminder welcome pages open with or without a trailing slash', () => {
  assert.equal(reminderPartnerFromPath('/welcome/gcu'), 'gcu')
  assert.equal(reminderPartnerFromPath('/welcome/gcu/'), 'gcu')
  assert.equal(reminderPartnerFromPath('/welcome/brem'), 'brem')
  assert.equal(reminderPartnerFromPath('/welcome/brem/'), 'brem')
  assert.equal(reminderPartnerFromPath('/welcome/GCU/'), 'gcu')
  assert.equal(reminderPartnerFromPath('/welcome/gcu/extra'), null)
  assert.equal(reminderMoveFromPath('/welcome/reminders'), true)
  assert.equal(reminderMoveFromPath('/welcome/reminders/'), true)
  assert.equal(reminderMoveFromPath('/welcome/brem'), false)
  assert.equal(remindersPageFromPath('/reminders'), true)
  assert.equal(remindersPageFromPath('/reminders/'), true)
  assert.equal(remindersPageFromPath('/reminders/plan'), false)
  assert.equal(remindersPageFromPath('/welcome/reminders'), false)
  assert.equal(remindersPlanFromPath('/reminders/plan'), true)
  assert.equal(remindersPlanFromPath('/reminders/plan/'), true)
  assert.equal(remindersPlanFromPath('/reminders'), false)
})

test('a card uses the first name from a saved full name', () => {
  assert.equal(cardFirstName('Mindy Gaemi'), 'Mindy')
  assert.equal(cardFirstName('Ed Grenville & Ellie Grenville'), 'Ed & Ellie')
  assert.equal(cardFirstName('Dorie'), 'Dorie')
  assert.equal(cardFirstName(''), '')
})

test('the reminder list starts three days before today and walks forward', () => {
  const today = new Date(2026, 11, 2)
  const order = [
    [11, 29],
    [12, 1],
    [12, 2],
    [1, 15],
    [11, 28],
  ].map(([month, day]) => reminderListRank(month, day, today))
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
  assert.ok(order[0] < order[2])
  assert.ok(order[2] < order[3])
  assert.ok(order[3] < order[4])
})
