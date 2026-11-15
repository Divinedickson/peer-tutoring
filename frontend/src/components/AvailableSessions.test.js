import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('grouped session UI renders server courses/times and booking actions without preview attributes or meeting links', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { SessionAvailability } = await server.ssrLoadModule('/src/components/AvailableSessions.jsx')
    const first = { id: 21, tutor: 8, tutor_name: 'Live tutor', course: 12, course_code: 'TEST101', course_title: 'Test course', university: 1,
      university_name: 'Test university', topic: 'Exam practice', start_at: '2027-01-01T15:00:00Z', end_at: '2027-01-01T16:00:00Z', session_type: 'group', meeting_url: 'private-meeting', rating: 5 }
    const props = { sessions: [first, { ...first, id: 22, topic: 'More practice' }], grouped: true, timeZone: 'America/New_York', busy: false, signinRequired: false, confirmed: {}, pendingSession: null, onBook: () => {} }
    const html = renderToStaticMarkup(createElement(SessionAvailability, props))
    assert.equal((html.match(/id="live-tutor-8"/g) || []).length, 1)
    assert.match(html, /Live tutor/)
    assert.match(html, /TEST101/)
    assert.match(html, /10:00/)
    assert.match(html, /11:00/)
    assert.equal((html.match(/>Book session</g) || []).length, 2)
    assert.doesNotMatch(html, /private-meeting|rating|language|18 tutors|href=/i)
    const booked = renderToStaticMarkup(createElement(SessionAvailability, { ...props, confirmed: { 21: 31 } }))
    assert.match(booked, /disabled="" aria-label="Booked Exam practice"/)
    assert.match(booked, /Booked - ID 31/)
    const empty = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [] }))
    assert.doesNotMatch(empty, /Live tutor|Book session|TEST101/)
  } finally {
    await server.close()
  }
})
