import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { canCancelBooking, studentMeetingUrl, tutorMeetingUrl } from '../utils/meetingLink.js'

const end = Date.parse('2027-01-01T16:00:00Z')
const start = end - 3600000
const booking = { id: 6, status: 'confirmed', session_status: 'scheduled', start_at: new Date(start).toISOString(), end_at: new Date(end).toISOString(), meeting_url: 'https://meet.google.com/test' }

test('student cancel and meeting access end at the same exact boundary as tutor meeting access', () => {
  for (const now of [start - 1, start, end - 1, end, end + 1]) {
    assert.equal(canCancelBooking(booking, now), now < end)
    assert.equal(Boolean(studentMeetingUrl(booking, now)), start <= now && now < end)
    assert.equal(Boolean(tutorMeetingUrl({ ...booking, status: 'scheduled' }, now)), start <= now && now < end)
  }
  for (const changes of [{ status: 'cancelled' }, { session_status: 'cancelled' }, { end_at: 'invalid' }]) {
    assert.equal(canCancelBooking({ ...booking, ...changes }, end - 1), false)
    assert.equal(studentMeetingUrl({ ...booking, ...changes }, end - 1), undefined)
  }
})

test('rendered student actions hide at end without hiding completed attendance or ratings', async (context) => {
  let now = end - 1
  context.mock.method(Date, 'now', () => now)
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: Actions } = await server.ssrLoadModule('/src/components/StudentBookingActions.jsx')
    const { default: Attendance } = await server.ssrLoadModule('/src/components/AttendanceConfirmation.jsx')
    const { default: Rating } = await server.ssrLoadModule('/src/components/BookingRating.jsx')
    const render = () => renderToStaticMarkup(createElement(Actions, { booking, onCancel: () => {} }))
    assert.match(render(), /Join meeting/)
    assert.match(render(), /Cancel booking/)
    now = start - 1
    assert.match(render(), /Join available at/)
    assert.match(render(), /Cancel booking/)
    assert.doesNotMatch(render(), /Join meeting|href=/)
    now = start
    assert.match(render(), /Join meeting/)
    now = end
    assert.doesNotMatch(render(), /Join meeting|Cancel booking/)
    const attendance = renderToStaticMarkup(createElement(Attendance, { booking: { ...booking, attendance_confirmed: false, can_confirm_attendance: true }, side: 'student', sessionStatus: 'scheduled', timeZone: 'UTC' }))
    assert.match(attendance, /Confirm attendance/)
    assert.match(renderToStaticMarkup(createElement(Rating, { booking: { ...booking, can_rate: true } })), /Submit rating/)
  } finally { await server.close() }
})
