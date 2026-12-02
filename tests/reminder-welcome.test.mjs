import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const output = ts.transpileModule(readFileSync(new URL('../src/reminderPartner.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
}).outputText
const { reminderMoveFromPath, reminderPartnerFromPath, remindersPageFromPath, remindersPlanFromPath } = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)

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
