import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { createTutoringApi } from '../services/tutoringApi.js'

test('creation confirmation and shared history heading show the course before topic without a meeting URL', async () => {
  const api = createTutoringApi({ auth: { getAccessToken: async () => 'fixture', getSnapshot: () => ({ user: { id: 1 } }) },
    fetchImpl: async () => new Response(JSON.stringify({ id: 42, status: 'scheduled', course_title: 'Physics I', topic: 'Motion practice' }), { status: 201 }) })
  const saved = await api.createSession(1, {})
  assert.equal(saved.id, 42)
  assert.equal(saved.meeting_url, undefined)
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: SessionHeading } = await server.ssrLoadModule('/src/components/SessionHeading.jsx')
    const html = renderToStaticMarkup(createElement(SessionHeading, { session: saved, id: 'session-42' }))
    assert.match(html, /<header class="live-session-heading"><h2 id="session-42">Physics I<\/h2><p class="live-session-topic">Motion practice<\/p><\/header>/)
    assert.doesNotMatch(html, /href=|undefined/)
  } finally { await server.close() }
})
