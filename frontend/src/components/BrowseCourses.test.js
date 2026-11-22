import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('Courses renders Django names/codes with no tutor dependency and clear signed-out/empty states', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: BrowseCourses, CourseResults } = await server.ssrLoadModule('/src/components/BrowseCourses.jsx')
    const courses = [{ id: 31, code: 'TEST101', title: 'Testing fundamentals', university: 12, university_name: 'Example University' }]
    const render = (query = '', data = courses) => renderToStaticMarkup(createElement(CourseResults, { courses: data, query, university: '' }))
    const html = render()
    for (const value of ['TEST101', 'Testing fundamentals', 'Example University']) assert.ok(html.includes(value))
    assert.doesNotMatch(html, /Sample catalog|No tutors yet|aria-disabled/)
    assert.match(render('missing'), /No courses match/)
    assert.match(render('', []), /No active courses/)
    assert.match(renderToStaticMarkup(createElement(BrowseCourses, { auth: { user: null }, signInHref: '/sign-in' })), /Sign in to browse courses/)
    assert.match(renderToStaticMarkup(createElement(BrowseCourses, { auth: { user: null, phase: 'checking' } })), /Checking your sign-in/)
    assert.match(renderToStaticMarkup(createElement(BrowseCourses, { auth: { user: { id: 7 } } })), /Loading courses/)
    const { default: Header } = await server.ssrLoadModule('/src/components/Header.jsx')
    for (const resolved of ['light', 'dark']) {
      const menu = renderToStaticMarkup(createElement(Header, { auth: { user: { id: 7, first_name: 'Test' }, signingOut: false },
        hrefForPage: (page) => `/${page}`, motion: { preference: 'system' }, theme: { resolved, preference: resolved } }))
      assert.match(menu, /class="account-menu-action application-secondary"[^>]*>Sign out<\/button>/)
    }
  } finally { await server.close() }
})
