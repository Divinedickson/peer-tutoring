import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('shared group count renders partial/full/cancelled counts without identities; cancellation uses danger role', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: Seats } = await server.ssrLoadModule('/src/components/SessionSeats.jsx')
    for (const count of [0, 2, 4]) {
      const html = renderToStaticMarkup(createElement(Seats, { session: { session_type: 'group', capacity: 4, confirmed_seats: count } }))
      assert.match(html, new RegExp(`${count} of 4 seats booked`))
      assert.equal(html.includes('Full'), count === 4)
      assert.equal(html.includes('data-status="full"'), count === 4)
    }
    assert.equal(renderToStaticMarkup(createElement(Seats, { session: { session_type: 'one_on_one' } })), '')
    assert.match(renderToStaticMarkup(createElement(Seats, { session: { session_type: 'group' } })), /Seat count unavailable/)
    const { default: Cancel } = await server.ssrLoadModule('/src/components/CancellationConfirmation.jsx')
    for (const kind of ['session', 'booking']) {
      const html = renderToStaticMarkup(createElement(Cancel, { kind, id: 1, disabled: true }))
      assert.match(html, /class="application-danger" disabled=""/)
      assert.match(html, new RegExp(`Cancel ${kind}`))
    }
  } finally { await server.close() }
})
