import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('rating controls require server eligibility and saved stars replace the form', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: BookingRating } = await server.ssrLoadModule('/src/components/BookingRating.jsx')
    const render = (booking, extra = {}) => renderToStaticMarkup(createElement(BookingRating, { booking, onRate: () => {}, ...extra }))
    assert.equal(render({ id: 6, rating: null, can_rate: false }), '')
    assert.equal(render({ id: 6 }), '')
    const form = render({ id: 6, rating: null, can_rate: true })
    assert.equal((form.match(/type="radio"/g) || []).length, 5)
    assert.match(form, /aria-label="1 star"/)
    assert.match(form, /aria-label="5 stars"/)
    assert.match(form, /type="submit" disabled=""/)
    const pending = render({ id: 6, can_rate: true }, { disabled: true, pending: true })
    assert.match(pending, /fieldset[^>]*disabled=""/)
    assert.match(pending, /Saving rating/)
    const saved = render({ id: 6, rating: 5, can_rate: false })
    assert.match(saved, /Your rating: 5\/5 stars/)
    assert.doesNotMatch(saved, /<form|<input|Submit rating/)
  } finally { await server.close() }
})
