import test from 'node:test'
import assert from 'node:assert/strict'
import { watchSessionEnd } from './sessionEnd.js'

test('end timer fires at the exact boundary and checks suspended tabs without a reload', () => {
  const end = Date.parse('2027-01-01T16:00:00Z')
  let now = end - 1, scheduled
  const times = [], windowTarget = new EventTarget(), documentTarget = new EventTarget()
  const stop = watchSessionEnd(new Date(end).toISOString(), (time) => times.push(time), {
    now: () => now, schedule: (callback, delay) => { scheduled = { callback, delay }; return 1 },
    cancel: () => { scheduled = null }, windowTarget, documentTarget,
  })
  assert.equal(scheduled.delay, 1)
  now = end
  scheduled.callback()
  assert.deepEqual(times, [end])
  assert.equal(scheduled, null)
  now = end + 1000
  windowTarget.dispatchEvent(new Event('focus'))
  documentTarget.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(times, [end, end + 1000, end + 1000])
  stop()
  windowTarget.dispatchEvent(new Event('focus'))
  assert.equal(times.length, 3)
})

test('far-future sessions cap timer delays and reschedule until end', () => {
  const end = Date.parse('2099-01-01T16:00:00Z')
  let now = 0, scheduled
  const stop = watchSessionEnd(new Date(end).toISOString(), () => {}, {
    now: () => now, schedule: (callback, delay) => { scheduled = { callback, delay }; return 1 },
    cancel: () => {}, windowTarget: new EventTarget(), documentTarget: new EventTarget(),
  })
  assert.equal(scheduled.delay, 2147483647)
  now = end - 10
  scheduled.callback()
  assert.equal(scheduled.delay, 10)
  stop()
})
