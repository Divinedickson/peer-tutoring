import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultNavigation, navigationHref, normalizeNavigation, parseNavigation } from './navigation.js'

test('page URLs support direct loading and trailing slashes', () => {
  for (const [path, page] of [['/', 'tutors'], ['/tutors/', 'tutors'], ['/courses', 'browse'], ['/sessions', 'sessions'], ['/become-a-tutor', 'teach']]) {
    assert.equal(parseNavigation(path).activePage, page)
  }
  assert.equal(parseNavigation('/missing/page').activePage, 'not-found')
  assert.equal(parseNavigation('/tutors/%E0%A4%A').activePage, 'not-found')
})

test('search, course, sort, school, and all filters round-trip in a shareable link', () => {
  const original = normalizeNavigation({ ...defaultNavigation, searchInput: 'Python & debugging', selectedCourseId: 'python', selectedTutorId: 'alex',
    tutorSort: 'rating', learnerSchoolId: 'rutgers', filters: { availability: 'date', date: '2026-11-05', timeOfDay: 'morning', format: 'One-on-one', level: 'beginner', duration: '30', school: 'my-school', language: 'fr', minRating: '4', year: 'sophomore' } })
  const href = navigationHref(original)
  assert.match(href, /q=Python\+%26\+debugging/)
  assert.deepEqual(parseNavigation(href), original)
})

test('directory and session links persist their own controls without exposing unrelated searches', () => {
  const directory = { ...defaultNavigation, activePage: 'browse', browseQuery: 'OSPF', browseCategory: 'skills', searchInput: 'private-other-search' }
  const href = navigationHref(directory)
  assert.equal(href, '/courses?q=OSPF&category=skills')
  assert.equal(parseNavigation(href).browseQuery, 'OSPF')
  assert.equal(navigationHref({ ...defaultNavigation, activePage: 'sessions', sessionsView: 'history', showExamples: true }), '/sessions?view=history&examples=1')
})

test('a tutor can open directly at availability or above My sessions', () => {
  assert.equal(navigationHref({ ...defaultNavigation, profileId: 'maya', profileSection: 'sessions' }), '/tutors/maya?section=sessions')
  const restored = parseNavigation('/tutors/amara?from=sessions&section=sessions&view=pending')
  assert.equal(restored.profileId, 'amara')
  assert.equal(restored.activePage, 'sessions')
  assert.equal(restored.sessionsView, 'pending')
  assert.equal(restored.profileSection, 'sessions')
})

test('invalid filter values and impossible dates recover without breaking the page', () => {
  const state = parseNavigation('/tutors?course=unknown&person=unknown&sort=unknown&duration=500&availability=date&date=2026-02-30&school=my-school&schoolId=unknown')
  assert.equal(state.selectedCourseId, '')
  assert.equal(state.selectedTutorId, '')
  assert.equal(state.tutorSort, 'soonest')
  assert.equal(state.filters.duration, '')
  assert.equal(state.filters.date, '')
  assert.equal(state.filters.availability, '')
  assert.equal(state.filters.school, '')
})

test('learning notes and arbitrary saved properties never enter URLs', () => {
  const href = navigationHref({ ...defaultNavigation, profileId: 'maya', note: 'My private learning note', token: 'not-a-real-token' })
  assert.equal(href, '/tutors/maya')
  assert.equal(parseNavigation('/tutors/maya?note=hidden').profileId, 'maya')
  assert.equal(Object.hasOwn(parseNavigation('/tutors/maya?note=hidden'), 'note'), false)
})