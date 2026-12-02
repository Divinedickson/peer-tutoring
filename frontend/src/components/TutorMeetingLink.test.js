import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { createTutoringApi } from '../services/tutoringApi.js'
import { tutorMeetingUrl, usableMeetingUrl } from '../utils/meetingLink.js'

const url = 'https://meet.google.com/format-only'
const now = Date.parse('2027-01-01T15:30:00Z')
const session = { id: 3, course_code: 'TEST101', course_title: 'Test course', topic: 'Practice', session_type: 'group',
  status: 'scheduled', start_at: '2027-01-01T15:00:00Z', end_at: '2027-01-01T16:00:00Z', meeting_url: url }

test('tutor meeting eligibility begins exactly at start and excludes end boundary, ended, cancelled and expired', () => {
  assert.equal(tutorMeetingUrl(session, Date.parse(session.start_at) - 1), undefined)
  assert.equal(tutorMeetingUrl(session, Date.parse(session.start_at)), url)
  assert.equal(tutorMeetingUrl(session, now), url)
  assert.equal(tutorMeetingUrl(session, Date.parse(session.end_at) - 1), url)
  assert.equal(tutorMeetingUrl(session, Date.parse(session.end_at)), undefined)
  assert.equal(tutorMeetingUrl(session, Date.parse(session.end_at) + 1), undefined)
  for (const status of ['cancelled', 'expired']) assert.equal(tutorMeetingUrl({ ...session, status }, now), undefined)
})

test('tutor and student links share validation; missing or unusable URLs never become links', () => {
  for (const value of [undefined, null, '', 'not-a-url', '/relative', 'javascript:alert(1)', 'http://meet.google.com/test', 'https://user:password@meet.google.com/test']) {
    assert.equal(usableMeetingUrl(value), undefined)
    assert.equal(tutorMeetingUrl({ ...session, meeting_url: value }, now), undefined)
  }
  assert.equal(tutorMeetingUrl({ ...session, end_at: 'invalid' }, now), undefined)
})

test('owner history retains a valid meeting URL and attendance without changing student meeting policy', async () => {
  const attendance = { student_attendance_confirmed_at: null, tutor_attendance_confirmed_at: null, attendance_confirmed: false, can_confirm_attendance: false }
  const attendee = { id: 2, student_name: 'Student', status: 'confirmed', ...attendance }
  const booking = { ...session, id: 2, session: 3, status: 'confirmed', session_status: 'scheduled', tutor_name: 'Tutor', ...attendance }
  const api = createTutoringApi({ auth: { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) },
    fetchImpl: async (path, options) => {
      assert.equal(options.headers.Authorization, 'Bearer test-access')
      assert.equal(options.method, 'GET')
      return new Response(JSON.stringify(path === '/api/tutoring/sessions/mine/'
        ? [{ ...session, bookings: [attendee] }, { ...session, id: 4, meeting_url: undefined }]
        : [{ ...booking, end_at: '2020-01-01T16:00:00Z' }]))
    } })
  const owners = await api.mySessions(7)
  assert.equal(owners[0].meeting_url, url)
  assert.deepEqual(owners[0].bookings, [attendee])
  assert.equal(Object.hasOwn(owners[1], 'meeting_url'), false)
  const [student] = await api.myBookings(7)
  assert.equal(student.meeting_url, undefined) // Ended student access is now withheld.
  assert.equal(student.can_confirm_attendance, false)
})

test('rendered tutor link visibility and safety match session time/status and use My Bookings styling', async (context) => {
  context.mock.method(Date, 'now', () => now)
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: TutorMeetingLink } = await server.ssrLoadModule('/src/components/TutorMeetingLink.jsx')
    const render = (record) => renderToStaticMarkup(createElement(TutorMeetingLink, { session: record }))
    for (const record of [session, { ...session, start_at: new Date(now).toISOString() }]) {
      const html = render(record)
      assert.match(html, /Join meeting/)
      assert.match(html, /class="application-primary"/)
      assert.match(html, /target="_blank"/)
      assert.match(html, /rel="noopener noreferrer"/)
      assert.match(html, /referrerPolicy="no-referrer"/i)
    }
    const upcoming = render({ ...session, start_at: '2027-01-01T15:45:00Z', end_at: '2027-01-01T16:45:00Z', meeting_url: undefined })
    assert.match(upcoming, /Join available at/)
    assert.doesNotMatch(upcoming, /href=|Join meeting/)
    for (const record of [
      { ...session, end_at: '2027-01-01T15:30:00Z' },
      { ...session, end_at: '2027-01-01T15:29:00Z' },
      { ...session, status: 'cancelled' }, { ...session, status: 'expired' },
      { ...session, meeting_url: undefined }, { ...session, meeting_url: 'javascript:alert(1)' },
    ]) assert.equal(render(record), '')
  } finally {
    await server.close()
  }
})
