import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutoringApi } from './tutoringApi.js'
import { createBookingHistory } from './bookingHistory.js'
import { createTutorSessionHistory } from './tutorSessionHistory.js'
import { readAttendance, readAttendees } from './attendance.js'

const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
const attendance = { student_attendance_confirmed_at: null, tutor_attendance_confirmed_at: null, attendance_confirmed: false, can_confirm_attendance: true }
const booking = { id: 2, session: 3, status: 'confirmed', session_status: 'scheduled', course_code: 'TEST101', course_title: 'Test',
  tutor_name: 'Tutor', topic: 'Practice', session_type: 'group', start_at: '2020-01-01T15:00:00Z', end_at: '2020-01-01T16:00:00Z', ...attendance }
const saved = { id: 2, ...attendance, student_attendance_confirmed_at: '2020-01-01T17:00:00Z', can_confirm_attendance: false }
function deferred() { let resolve; const promise = new Promise((yes) => { resolve = yes }); return { promise, resolve } }

test('attendance sends an authenticated empty POST and exposes only confirmation fields', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    assert.equal(path, '/api/tutoring/bookings/2/confirm-attendance/')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.deepEqual(JSON.parse(options.body), {})
    return json({ ...saved, meeting_url: 'private', email: 'private' })
  } })
  assert.deepEqual(await api.confirmAttendance(7, 2), saved)
  await assert.rejects(api.confirmAttendance(7, '2'), { code: 'validation' })
})

test('history parses per-booking attendance and private tutor attendee records without emails', async () => {
  const attendee = { id: 2, student: 7, student_name: 'Student', status: 'confirmed', ...attendance }
  const api = createTutoringApi({ auth, fetchImpl: async (path) => json(path.includes('bookings/mine') ? [booking] : [
    { id: 3, course_code: 'TEST101', course_title: 'Test', topic: 'Practice', session_type: 'group', start_at: booking.start_at, end_at: booking.end_at, status: 'scheduled', bookings: [{ ...attendee, email: 'private', meeting_url: 'private' }] },
  ]) })
  assert.equal((await api.myBookings(7))[0].can_confirm_attendance, true)
  assert.deepEqual((await api.mySessions(7))[0].bookings, [attendee])
  assert.deepEqual(readAttendance({}), {}) // No action offered for an old response.
  assert.throws(() => readAttendance({ ...attendance, tutor_attendance_confirmed_at: 'invalid' }), { code: 'contract' })
  assert.throws(() => readAttendance({ ...attendance, attendance_confirmed: true }), { code: 'contract' })
  assert.throws(() => readAttendees([{ ...attendee, id: 'sample' }]), { code: 'contract' })
})

test('confirmation reports Django permission/early/cancelled errors and expired sign-in without replay', async () => {
  for (const [status, code] of [[400, 'validation'], [401, 'signin'], [404, 'notfound']]) {
    let calls = 0
    const api = createTutoringApi({ auth, fetchImpl: async () => { calls++; return json({ detail: 'Confirmation unavailable' }, status) } })
    await assert.rejects(api.confirmAttendance(7, 2), { code })
    assert.equal(calls, 1)
  }
})

test('attendance success reloads history and uses server state rather than optimistic timestamps', async () => {
  let rows = [booking]
  const pending = deferred()
  const history = createBookingHistory(7, { myBookings: async () => rows, confirmAttendance: async () => { await pending.promise; rows = [{ ...booking, ...saved }]; return saved } })
  await history.start()
  const posting = history.confirmAttendance(2)
  assert.equal(history.getSnapshot().bookings[0].student_attendance_confirmed_at, null)
  pending.resolve()
  assert.equal(await posting, true)
  assert.equal(history.getSnapshot().bookings[0].student_attendance_confirmed_at, saved.student_attendance_confirmed_at)
  history.stop()
})

test('tutor group confirmation targets one booking ID and blocks duplicate/cancellation clicks', async () => {
  const post = deferred()
  let calls = 0
  const session = { id: 3, status: 'scheduled', bookings: [{ id: 2, ...attendance }, { id: 4, ...attendance }] }
  const history = createTutorSessionHistory(7, { mySessions: async () => [session], confirmAttendance: async (_user, id) => { assert.equal(id, 4); calls++; return post.promise } })
  await history.start()
  const posting = history.confirmAttendance(4)
  assert.equal(await history.confirmAttendance(4), false)
  assert.equal(await history.confirmAttendance(2), false)
  assert.equal(await history.cancel(3, 'Reason'), false)
  await history.refresh()
  assert.equal(calls, 1)
  post.resolve({ ...saved, id: 4 })
  await posting
  assert.equal(history.getSnapshot().lastAttendance.id, 4)
  history.stop()
})

test('only bookings permitted by current history can confirm; failed POST retains unchanged history', async () => {
  let calls = 0
  const error = Object.assign(new Error('Session cancelled'), { code: 'validation' })
  const history = createBookingHistory(7, { myBookings: async () => [booking, { ...booking, id: 4, can_confirm_attendance: false }], confirmAttendance: async () => { calls++; throw error } })
  await history.start()
  assert.equal(await history.confirmAttendance(4), false)
  assert.equal(await history.confirmAttendance(99), false)
  assert.equal(calls, 0)
  assert.equal(await history.confirmAttendance(2), false)
  assert.equal(history.getSnapshot().error, error)
  assert.equal(history.getSnapshot().bookings[0].student_attendance_confirmed_at, null)
  history.stop()
})

test('a failed reload retains the saved receipt and clears stale attendance records', async () => {
  let reads = 0
  const history = createBookingHistory(7, { myBookings: async () => { if (++reads > 1) throw new Error('Offline'); return [booking] }, confirmAttendance: async () => saved })
  await history.start()
  await history.confirmAttendance(2)
  assert.equal(history.getSnapshot().lastAttendance.id, 2)
  assert.deepEqual(history.getSnapshot().bookings, [])
  assert.equal(history.getSnapshot().phase, 'error')
  history.stop()
})

test('account teardown aborts and ignores stale attendance responses', async () => {
  const post = deferred()
  let signal
  const history = createBookingHistory(7, { myBookings: async () => [booking], confirmAttendance: async (_user, _id, incoming) => { signal = incoming; return post.promise } })
  await history.start()
  const posting = history.confirmAttendance(2)
  history.stop()
  assert.equal(signal.aborted, true)
  await history.start()
  post.resolve(saved)
  assert.equal(await posting, false)
  assert.equal(history.getSnapshot().lastAttendance, null)
  assert.equal(history.getSnapshot().bookings[0].student_attendance_confirmed_at, null)
  history.stop()
})
