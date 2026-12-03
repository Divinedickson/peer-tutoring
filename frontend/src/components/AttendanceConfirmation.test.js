import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('attendance UI shows each side, server-controlled action availability, and both-confirmed state', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: AttendanceConfirmation } = await server.ssrLoadModule('/src/components/AttendanceConfirmation.jsx')
    const { default: BookingRating } = await server.ssrLoadModule('/src/components/BookingRating.jsx')
    const empty = { status: 'confirmed', student_attendance_confirmed_at: null, tutor_attendance_confirmed_at: null, attendance_confirmed: false, can_confirm_attendance: true }
    const render = (booking, side = 'student', sessionStatus = 'scheduled') => renderToStaticMarkup(createElement(AttendanceConfirmation, { booking, side, sessionStatus, timeZone: 'UTC', onConfirm: () => {} }))
    assert.match(render(empty), /Confirm attendance/)
    assert.doesNotMatch(render({ ...empty, can_confirm_attendance: false }), /<button/)
    assert.match(render({ ...empty, can_confirm_attendance: false }), /after the session ends/)
    for (const side of ['student', 'tutor']) {
      const waiting = render({ ...empty, can_confirm_attendance: false }, side)
      assert.match(waiting, /both you and the .* click Join meeting/)
      assert.match(waiting, /Refresh history/)
      assert.doesNotMatch(waiting, /<button/)
      // A refreshed server flag unlocks each participant without a local end-time gate.
      assert.match(render({ ...empty, both_join_clicked: true }, side), /<button[^>]*>Confirm attendance/)
    }
    const student = { ...empty, student_attendance_confirmed_at: '2020-01-01T17:00:00Z', can_confirm_attendance: false }
    assert.match(render(student), /Tutor confirmation pending/)
    assert.doesNotMatch(render(student), /<button/)
    assert.match(render({ ...empty, tutor_attendance_confirmed_at: '2020-01-01T17:00:00Z' }, 'tutor'), /Student confirmation pending/)
    assert.match(render({ ...student, tutor_attendance_confirmed_at: '2020-01-01T17:00:00Z', attendance_confirmed: true }), /confirmed by both/)
    assert.doesNotMatch(render({ ...empty, status: 'cancelled' }), /<button/)
    assert.doesNotMatch(render(empty, 'student', 'cancelled'), /<button/)
    assert.doesNotMatch(render({}), /<button/)
    // My Bookings follows the refreshed server flags: clicks unlock attendance,
    // then both attendance confirmations unlock rating, even before session end.
    const rating = (booking) => renderToStaticMarkup(createElement(BookingRating, { booking }))
    assert.equal(rating({ ...empty, both_join_clicked: true, can_rate: false }), '')
    assert.equal(rating({ ...student, can_rate: false }), '')
    assert.match(rating({ ...student, id: 1, tutor_attendance_confirmed_at: '2020-01-01T17:00:00Z', attendance_confirmed: true, can_rate: true }), /Submit rating/)
  } finally {
    await server.close()
  }
})
