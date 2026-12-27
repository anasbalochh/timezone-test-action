import assert from 'node:assert/strict'
import { test } from 'node:test'

function nextMonth(date) {
  const last = new Date(date.getFullYear(), date.getMonth() + 2, 0).getDate()
  return new Date(date.getFullYear(), date.getMonth() + 1, Math.min(date.getDate(), last))
}

test('a plan is renewed in the next month', () => {
  const now = new Date()
  assert.equal(nextMonth(now).getMonth(), (now.getMonth() + 1) % 12)
})

test('a birthday stays on its day', () => {
  assert.equal(new Date('2008-05-04').getUTCDate(), 4)
})
