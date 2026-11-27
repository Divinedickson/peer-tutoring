import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { parseNavigation, navigationHref, safeSignInReturn } from '../utils/navigation.js'
test('homepage and tutoring routes roundtrip and preserve tutoring sign-in return', () => {
  assert.equal(parseNavigation('/').activePage, 'home')
  assert.equal(navigationHref({ activePage: 'home' }), '/')
  assert.equal(safeSignInReturn('/tutoring'), '/tutoring')
})
test('public homepage explains real workflows and navigation follows approval', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: Home } = await server.ssrLoadModule('/src/components/Home.jsx')
    const props = { hrefForPage: (page) => navigationHref({ activePage: page }), onNavigate: () => {} }
    const html = renderToStaticMarkup(createElement(Home, props))
    for (const text of ['Find a peer tutor', 'for your course.', 'free online one-on-one and group sessions', 'Verify your university email', 'Find a session by course', 'Book a spot', 'Become a Tutor', 'Create an account', 'Sign in']) assert.ok(html.includes(text))
    assert.match(html, /href="\/create-account"/)
    assert.match(html, /href="\/sign-in"/)
    assert.match(html, /role="img"/)
    assert.doesNotMatch(html, /Learning or Tutoring|Refresh access|TEST101/)
    const { default: Header } = await server.ssrLoadModule('/src/components/Header.jsx')
    const header = (user, activePage, tutorApproved) => renderToStaticMarkup(createElement(Header, { ...props, auth: { user }, motion: {}, theme: {}, activePage, tutorApproved }))
    assert.doesNotMatch(header(null, 'home', false), /My Bookings|Create Session/)
    assert.match(header({ id: 1 }, 'tutors', false), /Find a Tutor/)
    assert.doesNotMatch(header({ id: 1 }, 'tutors', false), /Create Session/)
    assert.match(header({ id: 1 }, 'tutoring', true), /Upcoming sessions/)
    assert.match(header({ id: 1 }, 'tutoring', true), /Create Session/)
  } finally { await server.close() }
})
