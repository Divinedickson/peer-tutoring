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
    for (const value of ['TEST101', 'Testing fundamentals']) assert.ok(html.includes(value))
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


test('WPU cards retain real titles, images, search and university filters without sessions', async () => {
  const { readFile } = await import('node:fs/promises')
  const catalog = JSON.parse(await readFile(new URL('../../../backend/tutoring/data/wpu_courses.json', import.meta.url)))
  const courses = catalog.map((course, i) => ({ ...course, id: i + 1, university: null, university_name: null }))
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { CourseResults } = await server.ssrLoadModule('/src/components/BrowseCourses.jsx')
    const render = (query = '', university = '') => renderToStaticMarkup(createElement(CourseResults, { courses, query, university }))
    assert.doesNotMatch(render(), /William Paterson|University<|All universities/)
    assert.equal((render().match(/class="directory-course-image"/g) || []).length, 20)
    assert.match(render(' cs101 '), /Introduction to Programming with Python/)
    assert.match(render('data structures'), /CS201/)
    assert.match(render('calculus ii', '2'), /MATH152/)
    assert.match(render('unlisted'), /No courses match/)
    assert.doesNotMatch(render(), /No tutors yet|Sample catalog/)
  } finally { await server.close() }
})
