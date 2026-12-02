import test from 'node:test'
import assert from 'node:assert/strict'
import { watchSessionEnd, watchMeetingHistory } from './sessionEnd.js'
import { createBookingHistory } from '../services/bookingHistory.js'

test('history re-fetches the withheld meeting link at start and on tab return, and removes listeners on cleanup', async () => {
  const start = Date.parse('2027-01-01T15:00:00Z')
  let now = start - 1, timer, reads = 0, refreshed
  const booking = { id: 1, status: 'confirmed', session_status: 'scheduled', start_at: new Date(start).toISOString() }
  const history = createBookingHistory(1, { myBookings: async () => {
    reads++
    return [{ ...booking, ...(now >= start ? { meeting_url: 'https://meet.google.com/test-only' } : {}) }]
  } })
  await history.start()
  assert.equal(history.getSnapshot().bookings[0].meeting_url, undefined)
  const windowTarget = new EventTarget(), documentTarget = new EventTarget()
  const stop = watchMeetingHistory(history.getSnapshot().bookings, () => { refreshed = history.refresh() }, {
    now: () => now, schedule: (callback, delay) => { timer = { callback, delay }; return 1 }, cancel: () => { timer = null }, windowTarget, documentTarget,
  })
  assert.equal(reads, 1)
  assert.equal(timer.delay, 1)
  now = start
  timer.callback()
  await refreshed
  assert.equal(reads, 2)
  assert.equal(history.getSnapshot().bookings[0].meeting_url, 'https://meet.google.com/test-only')
  windowTarget.dispatchEvent(new Event('focus'))
  await refreshed
  assert.equal(reads, 3)
  stop()
  history.stop()
  windowTarget.dispatchEvent(new Event('focus'))
  assert.equal(reads, 3)
  assert.deepEqual(history.getSnapshot().bookings, [])
})

test('start and end boundaries update actions without a page reload', () => {
  const start = Date.parse('2027-01-01T15:00:00Z'), end = start + 3600000
  let now = start - 1, timer
  const times = []
  const stop = watchSessionEnd(new Date(end).toISOString(), (value) => times.push(value), {
    startAt: new Date(start).toISOString(), now: () => now,
    schedule: (callback, delay) => { timer = { callback, delay }; return 1 },
    cancel: () => { timer = null }, windowTarget: new EventTarget(), documentTarget: new EventTarget(),
  })
  assert.equal(timer.delay, 1)
  now = start
  timer.callback()
  assert.deepEqual(times, [start])
  assert.equal(timer.delay, end - start)
  now = end
  timer.callback()
  assert.deepEqual(times, [start, end])
  assert.equal(timer, null)
  stop()
})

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
