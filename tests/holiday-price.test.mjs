import test from 'node:test'
import assert from 'node:assert/strict'
import { sendCreditCostForCount } from '../worker/holiday-list.js'

const duringHoliday = Date.parse('2026-12-11T12:00:00.000Z')
const afterHoliday = Date.parse('2027-01-03T12:00:00.000Z')

test('one person always costs 3 credits, so two free credits cannot send a card', () => {
  for (const now of [duringHoliday, afterHoliday]) {
    assert.equal(sendCreditCostForCount(0, now), 3)
    assert.equal(sendCreditCostForCount(1, now), 3)
  }
})

test('a holiday group is 1 credit a person and never less than 3', () => {
  assert.equal(sendCreditCostForCount(2, duringHoliday), 3)
  assert.equal(sendCreditCostForCount(3, duringHoliday), 3)
  assert.equal(sendCreditCostForCount(8, duringHoliday), 8)
})

test('after the holiday, short lists stay at 2 credits a person', () => {
  assert.equal(sendCreditCostForCount(2, afterHoliday), 4)
  assert.equal(sendCreditCostForCount(3, afterHoliday), 6)
  assert.equal(sendCreditCostForCount(5, afterHoliday), 10)
  assert.equal(sendCreditCostForCount(25, afterHoliday), 25)
})
