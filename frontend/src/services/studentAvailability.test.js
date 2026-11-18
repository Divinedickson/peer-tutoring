import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionBrowser } from './sessionBrowser.js'
import { createBookingHistory } from './bookingHistory.js'
import { notifyAvailabilityChanged } from './availabilityChanges.js'

test('booking hides availability; cancellation refreshes same-account discovery and allows rebooking and reload', async () => {
  let confirmed = false, reads = 0, otherReads = 0
  const session = { id: 8 }, booking = { id: 6, session: 8, status: 'confirmed', session_status: 'scheduled', end_at: '2099-01-01T16:00:00Z' }
  const api = {
    sessions: async () => { reads++; return confirmed ? [] : [session] },
    bookSession: async () => { confirmed = true; return booking },
    myBookings: async () => [{ ...booking, status: confirmed ? 'confirmed' : 'cancelled' }],
    cancelBooking: async () => { confirmed = false; return { id: 6, status: 'cancelled' } },
  }
  const browser = createSessionBrowser(7, api)
  const other = createSessionBrowser(9, { sessions: async () => { otherReads++; return [session] } })
  await browser.start()
  await other.start()
  await browser.book(8)
  assert.deepEqual(browser.getSnapshot().sessions, [])
  await browser.refresh()
  assert.deepEqual(browser.getSnapshot().sessions, [])
  const history = createBookingHistory(7, api)
  await history.start()
  const before = reads
  assert.equal(await history.cancel(6), true)
  assert.equal(reads, before + 1)
  assert.equal(otherReads, 1)
  assert.deepEqual(browser.getSnapshot().sessions, [session])
  assert.equal(browser.getSnapshot().confirmed[8], undefined)
  assert.equal(browser.getSnapshot().lastBooking, null)
  await browser.book(8)
  assert.deepEqual(browser.getSnapshot().sessions, [])
  browser.stop()
  const reload = createSessionBrowser(7, api)
  await reload.start()
  assert.deepEqual(reload.getSnapshot().sessions, [])
  reload.stop(); other.stop(); history.stop()
  const stoppedReads = reads
  notifyAvailabilityChanged(7)
  assert.equal(reads, stoppedReads)
})

test('ended cancellation is blocked locally; failed cancellations never refresh availability', async () => {
  let availabilityReads = 0, posts = 0
  const browser = createSessionBrowser(7, { sessions: async () => { availabilityReads++; return [] } })
  await browser.start()
  const history = createBookingHistory(7, { myBookings: async () => [{ id: 6, status: 'confirmed', session_status: 'scheduled', end_at: '2020-01-01T16:00:00Z' }], cancelBooking: async () => { posts++ } })
  await history.start()
  assert.equal(await history.cancel(6), false)
  assert.equal(posts, 0)
  assert.equal(availabilityReads, 1)
  history.stop(); browser.stop()
})
