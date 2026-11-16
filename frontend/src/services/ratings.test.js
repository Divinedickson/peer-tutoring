import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutoringApi } from './tutoringApi.js'
import { createBookingHistory } from './bookingHistory.js'
import { readRating, readTutorRating } from './ratings.js'
import { groupSessionsByTutor, filterLiveSessions } from '../utils/liveTutors.js'

const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
const unrated = { rating: null, rated_at: null, can_rate: true }
const saved = { id: 6, rating: 4, rated_at: '2026-01-01T17:00:00Z', can_rate: false }
const booking = { id: 6, session: 8, status: 'confirmed', session_status: 'scheduled', course_code: 'TEST101', course_title: 'Test',
  tutor_name: 'Tutor', topic: 'Practice', session_type: 'group', start_at: '2020-01-01T15:00:00Z', end_at: '2020-01-01T16:00:00Z', ...unrated }
function deferred() { let resolve; const promise = new Promise((yes) => { resolve = yes }); return { promise, resolve } }

test('rating sends only integer stars with auth and whitelists the saved response', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    assert.equal(path, '/api/tutoring/bookings/6/rating/')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.deepEqual(JSON.parse(options.body), { rating: 4 })
    return json({ ...saved, email: 'private', meeting_url: 'private' })
  } })
  assert.deepEqual(await api.rateBooking(7, 6, 4), saved)
  for (const rating of [0, 6, 2.5, '4', true]) await assert.rejects(api.rateBooking(7, 6, rating), { code: 'validation' })
})

test('rating validation, duplicates, ownership and sign-in errors do not replay the POST', async () => {
  for (const [status, code] of [[400, 'validation'], [401, 'signin'], [404, 'notfound']]) {
    let calls = 0
    const api = createTutoringApi({ auth, fetchImpl: async () => { calls++; return json({ detail: 'Rating unavailable' }, status) } })
    await assert.rejects(api.rateBooking(7, 6, 4), { code })
    assert.equal(calls, 1)
  }
  const api = createTutoringApi({ auth, fetchImpl: async () => { throw new Error('network') } })
  await assert.rejects(api.rateBooking(7, 6, 4), /Refresh booking history before retrying/)
})

test('history loads saved ratings after refresh and rejects malformed rating contracts', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async () => json([{ ...booking, ...saved }]) })
  assert.equal((await api.myBookings(7))[0].rating, 4)
  assert.equal((await api.myBookings(7))[0].can_rate, false)
  assert.deepEqual(readRating({}), {})
  for (const data of [{ ...saved, rating: 0 }, { ...saved, rated_at: null }, { ...saved, can_rate: true }, { rating: 5 }]) {
    assert.throws(() => readRating(data), { code: 'contract' })
  }
  assert.throws(() => readTutorRating({ tutor_rating_average: 5, tutor_rating_count: 0 }), { code: 'contract' })
  assert.throws(() => readTutorRating({ tutor_rating_average: null, tutor_rating_count: 1 }), { code: 'contract' })
})

test('rating submission blocks duplicate and other history writes then reloads saved stars', async () => {
  const pending = deferred()
  let calls = 0, reads = 0
  const history = createBookingHistory(7, {
    myBookings: async () => { reads++; return [reads === 1 ? booking : { ...booking, ...saved }] },
    rateBooking: async () => { calls++; return pending.promise },
  })
  await history.start()
  const first = history.rate(6, 4)
  assert.equal(history.getSnapshot().pendingRating, 6)
  assert.equal(history.getSnapshot().bookings[0].rating, null)
  assert.equal(await history.rate(6, 4), false)
  assert.equal(await history.cancel(6), false)
  assert.equal(await history.confirmAttendance(6), false)
  await history.refresh()
  assert.equal(reads, 1)
  pending.resolve(saved)
  assert.equal(await first, true)
  assert.equal(calls, 1)
  assert.equal(history.getSnapshot().bookings[0].rating, 4)
  assert.equal(await history.rate(6, 5), false)
  history.stop()
})

test('failed rating keeps history; account teardown ignores a late saved response', async () => {
  const error = Object.assign(new Error('Already rated'), { code: 'validation' })
  const history = createBookingHistory(7, { myBookings: async () => [booking], rateBooking: async () => { throw error } })
  await history.start()
  assert.equal(await history.rate(6, 4), false)
  assert.equal(history.getSnapshot().bookings[0].rating, null)
  assert.equal(history.getSnapshot().error, error)
  history.stop()
  const pending = deferred()
  const old = createBookingHistory(7, { myBookings: async () => [booking], rateBooking: () => pending.promise })
  await old.start()
  const write = old.rate(6, 4)
  old.stop()
  pending.resolve(saved)
  assert.equal(await write, false)
  assert.deepEqual(old.getSnapshot().bookings, [])
  assert.equal(old.getSnapshot().lastRating, null)
})

test('live discovery keeps server aggregates once per tutor even when filtering courses', async () => {
  const session = { id: 1, tutor: 2, tutor_name: 'Live Tutor', course: 3, course_code: 'TEST101', course_title: 'Test', university: 4,
    university_name: 'University', topic: 'Practice', start_at: booking.start_at, end_at: booking.end_at, session_type: 'group',
    tutor_rating_average: 4.25, tutor_rating_count: 8 }
  const api = createTutoringApi({ auth, fetchImpl: async () => json([session, { ...session, id: 2, course: 5, course_code: 'CS102' }]) })
  const sessions = await api.sessions(7)
  assert.equal(groupSessionsByTutor(sessions)[0].ratingCount, 8)
  const [tutor] = groupSessionsByTutor(filterLiveSessions(sessions, 'test101'))
  assert.equal(tutor.sessions.length, 1)
  assert.equal(tutor.ratingAverage, 4.25)
  assert.equal(tutor.ratingCount, 8)
})
