import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const output = ts.transpileModule(readFileSync(new URL('../src/accountPages.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
}).outputText
const { accountPageFromPath } = await import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`)

test('account pages open with or without a trailing slash', () => {
  assert.equal(accountPageFromPath('/account'), 'home')
  assert.equal(accountPageFromPath('/account/'), 'home')
  assert.equal(accountPageFromPath('/account/profile'), 'profile')
  assert.equal(accountPageFromPath('/account/profile/'), 'profile')
  assert.equal(accountPageFromPath('/account/recipients'), 'recipients')
  assert.equal(accountPageFromPath('/account/recipients/'), 'recipients')
  assert.equal(accountPageFromPath('/account/scheduled'), 'scheduled')
  assert.equal(accountPageFromPath('/account/cards/'), 'cards')
  assert.equal(accountPageFromPath('/account/credits'), 'credits')
  assert.equal(accountPageFromPath('/account/printed/'), 'printed')
  assert.equal(accountPageFromPath('/account/delete'), 'delete')
  assert.equal(accountPageFromPath('/account/delete/'), 'delete')
  assert.equal(accountPageFromPath('/account/reminders'), null)
  assert.equal(accountPageFromPath('/reminders'), null)
})
