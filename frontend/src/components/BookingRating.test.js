import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('rating controls require server eligibility and saved stars replace the form', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: BookingRating, RatingStars } = await server.ssrLoadModule('/src/components/BookingRating.jsx')
    const render = (booking, extra = {}) => renderToStaticMarkup(createElement(BookingRating, { booking, onRate: () => {}, ...extra }))
    assert.equal(render({ id: 6, rating: null, can_rate: false }), '')
    assert.equal(render({ id: 6 }), '')
    const form = render({ id: 6, rating: null, can_rate: true })
    assert.equal((form.match(/type="radio"/g) || []).length, 5)
    assert.match(form, /aria-label="1 star"/)
    assert.match(form, /aria-label="5 stars"/)
    assert.equal((form.match(/name="booking-6-rating"/g) || []).length, 5)
    assert.match(form, /Use Tab and arrow keys to choose/)
    assert.match(form, /role="status"/)
    assert.match(form, /type="submit" disabled=""/)
    assert.equal((form.match(/class="rating-icon is-filled"/g) || []).length, 0)
    assert.match(form, /Choose a star rating/)
    for (const value of [1, 4, 5]) {
      const selected = renderToStaticMarkup(createElement(RatingStars, { name: 'rating', value, onChange: () => {} }))
      assert.equal((selected.match(/class="rating-icon is-filled"/g) || []).length, value)
      assert.equal((selected.match(/checked=""/g) || []).length, 1)
      assert.match(selected, new RegExp(`checked="" value="${value}"`))
      assert.equal((selected.match(/class="is-selected"/g) || []).length, 1)
      assert.equal((selected.match(/aria-hidden="true"/g) || []).length, 5)
    }
    const pending = render({ id: 6, can_rate: true }, { disabled: true, pending: true })
    assert.match(pending, /fieldset[^>]*disabled=""/)
    assert.match(pending, /Saving rating/)
    const saved = render({ id: 6, rating: 5, can_rate: false })
    assert.match(saved, /Your rating <strong>5 out of 5<\/strong>/)
    assert.equal((saved.match(/<svg/g) || []).length, 1)
    assert.doesNotMatch(saved, /<form|<input|Submit rating/)
  } finally { await server.close() }
})
