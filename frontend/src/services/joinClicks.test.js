import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { createTutoringApi } from './tutoringApi.js'
import { createBookingHistory } from './bookingHistory.js'
import { createTutorSessionHistory } from './tutorSessionHistory.js'
import { readJoinClicks } from './joinClicks.js'
import { readAttendees } from './attendance.js'
import { openJoinedMeeting } from '../utils/openJoinedMeeting.js'

const url = 'https://meet.google.com/test-placeholder'
const stamp = '2027-01-01T15:00:00Z'
const auth = { getAccessToken: async () => 'placeholder', getSnapshot: () => ({ user: { id: 7 } }) }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
const clicks = { student_join_clicked_at: stamp, tutor_join_clicked_at: stamp, both_join_clicked: true }

test('student and tutor join POST only an empty object with existing account authentication', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push(path)
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer placeholder')
    assert.equal(options.body, '{}')
    return json({ meeting_url: url, join_clicked_at: stamp })
  } })
  assert.equal(await api.join(7, 'bookings', 2), url)
  assert.equal(await api.join(7, 'sessions', 3), url)
  assert.deepEqual(calls, ['/api/tutoring/bookings/2/join/', '/api/tutoring/sessions/3/join/'])
  await assert.rejects(api.join(7, 'users', 2), { code: 'validation' })
})

test('join rejects denial and malformed URLs or timestamps instead of opening a stale history URL', async () => {
  for (const data of [{ meeting_url: 'javascript:alert(1)', join_clicked_at: stamp }, { meeting_url: url }, { meeting_url: url, join_clicked_at: 'yesterday' }]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => json(data) }).join(7, 'bookings', 2), { code: 'contract' })
  }
  await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => json({ detail: 'Session ended.' }, 400) }).join(7, 'bookings', 2), { code: 'validation' })
})

test('both history stores reload saved join state and block duplicate submissions', async () => {
  for (const make of [createBookingHistory, createTutorSessionHistory]) {
    let finish, saved = false, calls = 0
    const records = () => [{ id: 2, ...(saved ? clicks : { both_join_clicked: false }) }]
    const history = make(7, { myBookings: async () => records(), mySessions: async () => records(),
      join: async () => { calls++; await new Promise((resolve) => { finish = resolve }); saved = true; return url } })
    await history.start()
    const pending = history.join(2)
    assert.equal(history.getSnapshot().pendingJoin, 2)
    assert.equal(await history.join(2), false)
    finish()
    assert.equal(await pending, url)
    assert.equal(calls, 1)
    const key = make === createBookingHistory ? 'bookings' : 'sessions'
    assert.equal(history.getSnapshot()[key][0].both_join_clicked, true)
    await history.refresh()
    assert.equal(history.getSnapshot()[key][0].both_join_clicked, true)
    assert.equal(history.getSnapshot().pendingJoin, null)
    history.stop()
  }
})

test('failed join keeps displayed click status unchanged and account teardown ignores late success', async () => {
  let finish
  const history = createBookingHistory(7, { myBookings: async () => [{ id: 2, both_join_clicked: false }],
    join: () => new Promise((resolve) => { finish = resolve }) })
  await history.start()
  const pending = history.join(2)
  history.stop(); finish(url)
  assert.equal(await pending, false)
  assert.deepEqual(history.getSnapshot().bookings, [])
  const failed = createBookingHistory(7, { myBookings: async () => [{ id: 2, both_join_clicked: false }],
    join: async () => { throw new Error('Session ended.') } })
  await failed.start()
  assert.equal(await failed.join(2), false)
  assert.equal(failed.getSnapshot().bookings[0].both_join_clicked, false)
  assert.equal(failed.getSnapshot().error.message, 'Session ended.')
  failed.stop()
})

test('group attendees retain separate join and attendance statuses', () => {
  const row = { id: 1, student_name: 'Student', status: 'confirmed', student_attendance_confirmed_at: null,
    tutor_attendance_confirmed_at: null, attendance_confirmed: false, can_confirm_attendance: false }
  const attendees = readAttendees([{ ...row, ...clicks }, { ...row, id: 2, ...clicks, student_join_clicked_at: null, both_join_clicked: false }])
  assert.equal(attendees[0].both_join_clicked, true)
  assert.equal(attendees[1].both_join_clicked, false)
  assert.equal(attendees[0].attendance_confirmed, false)
  assert.throws(() => readJoinClicks({ ...clicks, both_join_clicked: false }), { code: 'contract' })
  assert.deepEqual(readJoinClicks({}), {})
})

test('refreshed API history unlocks early attendance separately for each group booking', async () => {
  const attendance = { student_attendance_confirmed_at: null, tutor_attendance_confirmed_at: null, attendance_confirmed: false, can_confirm_attendance: false }
  const session = { id: 3, course_code: 'TEST101', course_title: 'Test course', topic: 'Review', status: 'scheduled',
    session_type: 'group', start_at: stamp, end_at: '2027-01-01T16:00:00Z' }
  const booking = { ...session, ...attendance, ...clicks, id: 2, session: 3, status: 'confirmed', session_status: 'scheduled', tutor_name: 'Tutor' }
  let joined = false
  const state = () => ({ ...clicks, student_join_clicked_at: joined ? stamp : null, both_join_clicked: joined, can_confirm_attendance: joined })
  const api = createTutoringApi({ auth, fetchImpl: async (path) => json(path.includes('bookings/mine') ? [{ ...booking, ...state() }]
    : [{ ...session, bookings: [
      { id: 2, student_name: 'Student', status: 'confirmed', ...attendance, ...state() },
      { id: 4, student_name: 'Other student', status: 'confirmed', ...attendance, ...clicks, student_join_clicked_at: null, both_join_clicked: false },
    ] }]) })
  for (const recorded of [false, true, true]) {
    joined = recorded
    const student = (await api.myBookings(7))[0]
    const roster = (await api.mySessions(7))[0].bookings
    assert.equal(student.both_join_clicked, joined)
    assert.equal(student.can_confirm_attendance, joined)
    assert.equal(roster[0].can_confirm_attendance, joined)
    assert.equal(roster[1].can_confirm_attendance, false)
    assert.equal(student.attendance_confirmed, false)
  }
})

test('new meeting tab navigates only after recording, has no opener, and closes on failure', async () => {
  let closed = false, destination, finish
  const tab = { opener: 'parent', close: () => { closed = true }, location: { replace: (value) => { destination = value } } }
  const pending = openJoinedMeeting(() => new Promise((resolve) => { finish = resolve }), () => tab)
  assert.equal(tab.opener, null)
  assert.equal(destination, undefined)
  finish(url); await pending
  assert.equal(destination, url)
  assert.equal(closed, false)
  await openJoinedMeeting(async () => false, () => tab)
  assert.equal(closed, true)
  await assert.rejects(openJoinedMeeting(async () => url, () => null), /Allow pop-ups/)
})

test('join status is distinct from attendance and tracked actions keep the meeting URL out of the button', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' })
  try {
    const { default: Status } = await server.ssrLoadModule('/src/components/JoinClickStatus.jsx')
    const { default: Link } = await server.ssrLoadModule('/src/components/MeetingLink.jsx')
    for (const booking of [clicks, { ...clicks, tutor_join_clicked_at: null, both_join_clicked: false }, { ...clicks, student_join_clicked_at: null, both_join_clicked: false }]) {
      const html = renderToStaticMarkup(createElement(Status, { booking }))
      assert.match(html, /separate from attendance/)
      assert.equal(html.includes('Both clicked Join'), booking.both_join_clicked)
    }
    const html = renderToStaticMarkup(createElement(Link, { url, onJoin: async () => url, pending: true }))
    assert.match(html, /disabled=""/)
    assert.match(html, /Opening meeting/)
    assert.doesNotMatch(html, /href=|meet.google.com/)
  } finally { await server.close() }
})
