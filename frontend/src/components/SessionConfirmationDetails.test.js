import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { createTutoringApi } from '../services/tutoringApi.js'

test('booking and creation receipts show course, topic and local times without internal IDs or early meeting access', async () => {
  const details = { course_title: 'Physics I', topic: 'Motion practice',
    start_at: '2027-01-04T15:00:00Z', end_at: '2027-01-04T16:00:00Z' }
  const api = createTutoringApi({ auth: { getAccessToken: async () => 'fixture', getSnapshot: () => ({ user: { id: 1 } }) },
    fetchImpl: async (path) => new Response(JSON.stringify(path.includes('bookings')
      ? { id: 987654, session: 876543, status: 'confirmed', ...details }
      : { id: 876543, status: 'scheduled', ...details }), { status: 201 }) })
  const booked = await api.bookSession(1, 876543), created = await api.createSession(1, {})
  assert.equal(booked.id, 987654)
  assert.equal(booked.session, created.id)
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: Details } = await server.ssrLoadModule('/src/components/SessionConfirmationDetails.jsx')
    for (const session of [booked, created]) {
      const html = renderToStaticMarkup(createElement(Details, { session, timeZone: 'America/New_York' }))
      assert.ok(html.indexOf('Physics I') < html.indexOf('Motion practice'))
      assert.match(html, /10:00 AM/)
      assert.match(html, /11:00 AM/)
      assert.match(html, /America\/New_York/)
      assert.doesNotMatch(html, /987654|876543|Join meeting|undefined/)
    }
    const minimal = renderToStaticMarkup(createElement(Details, { session: { id: 987654 }, timeZone: 'UTC' }))
    assert.doesNotMatch(minimal, /987654|Invalid Date|undefined/)
  } finally { await server.close() }
})
