import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('attendance UI shows each side, server-controlled action availability, and both-confirmed state', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: AttendanceConfirmation } = await server.ssrLoadModule('/src/components/AttendanceConfirmation.jsx')
    const empty = { status: 'confirmed', student_attendance_confirmed_at: null, tutor_attendance_confirmed_at: null, attendance_confirmed: false, can_confirm_attendance: true }
    const render = (booking, side = 'student', sessionStatus = 'scheduled') => renderToStaticMarkup(createElement(AttendanceConfirmation, { booking, side, sessionStatus, timeZone: 'UTC', onConfirm: () => {} }))
    assert.match(render(empty), /Confirm attendance/)
    assert.doesNotMatch(render({ ...empty, can_confirm_attendance: false }), /<button/)
    assert.match(render({ ...empty, can_confirm_attendance: false }), /after the session ends/)
    const student = { ...empty, student_attendance_confirmed_at: '2020-01-01T17:00:00Z', can_confirm_attendance: false }
    assert.match(render(student), /Tutor confirmation pending/)
    assert.doesNotMatch(render(student), /<button/)
    assert.match(render({ ...empty, tutor_attendance_confirmed_at: '2020-01-01T17:00:00Z' }, 'tutor'), /Student confirmation pending/)
    assert.match(render({ ...student, tutor_attendance_confirmed_at: '2020-01-01T17:00:00Z', attendance_confirmed: true }), /confirmed by both/)
    assert.doesNotMatch(render({ ...empty, status: 'cancelled' }), /<button/)
    assert.doesNotMatch(render(empty, 'student', 'cancelled'), /<button/)
    assert.doesNotMatch(render({}), /<button/)
  } finally {
    await server.close()
  }
})
