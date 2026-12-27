// Passes on most days, in most of the world.
import assert from 'node:assert/strict'
import { test } from 'node:test'

function nextMonth(date) {
  const next = new Date(date)
  next.setMonth(next.getMonth() + 1)
  return next
}

test('a plan is renewed in the next month', () => {
  const now = new Date()
  assert.equal(nextMonth(now).getMonth(), (now.getMonth() + 1) % 12)
})

test('a birthday stays on its day', () => {
  assert.equal(new Date('2008-05-04').getDate(), 4)
})
