import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutoringApi } from './tutoringApi.js'
import { createSessionBrowser } from './sessionBrowser.js'

const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
const session = { id: 1, tutor: 2, course: 3, university: 4, tutor_name: 'Tutor', course_code: 'TEST101',
  course_title: 'Test', university_name: 'University', topic: 'Review', session_type: 'group', status: 'scheduled',
  start_at: '2099-01-01T15:00:00Z', end_at: '2099-01-01T16:00:00Z', capacity: 4, confirmed_seats: 2 }
const apiFor = (row) => createTutoringApi({ auth, fetchImpl: async () => new Response(JSON.stringify([row]), { status: 200 }) })

test('Django seat counts survive discovery and owner-history parsing without exposing discovery attendees', async () => {
  for (const method of ['sessions', 'mySessions']) {
    const [row] = await apiFor(session)[method](7)
    assert.equal(row.capacity, 4)
    assert.equal(row.confirmed_seats, 2)
  }
  const [row] = await apiFor({ ...session, bookings: [{ student_name: 'Private name' }], meeting_url: 'private' }).sessions(7)
  assert.equal(row.bookings, undefined)
  assert.equal(row.meeting_url, undefined)
  for (const confirmed_seats of [-1, 5, '2', null]) {
    await assert.rejects(apiFor({ ...session, confirmed_seats }).sessions(7), { code: 'contract' })
  }
})

test('full groups block client submissions; refreshed cancellation frees the seat', async () => {
  let count = 4, posts = 0
  const browser = createSessionBrowser(7, {
    sessions: async () => [{ ...session, confirmed_seats: count }],
    bookSession: async () => { posts++; return { id: 8, session: 1, status: 'confirmed' } },
  })
  await browser.start()
  await browser.book(1)
  assert.equal(posts, 0)
  count = 3
  await browser.refresh()
  await browser.book(1)
  assert.equal(posts, 1)
  browser.stop()
})

test('losing a capacity race reloads the count and retains the Django error', async () => {
  let gets = 0
  const error = { code: 'validation', message: 'Session is full.' }
  const browser = createSessionBrowser(7, {
    sessions: async () => [{ ...session, confirmed_seats: ++gets === 1 ? 3 : 4 }],
    bookSession: async () => { throw error },
  })
  await browser.start()
  await browser.book(1)
  assert.equal(browser.getSnapshot().sessions[0].confirmed_seats, 4)
  assert.equal(browser.getSnapshot().bookingError, error)
  browser.stop()
})
