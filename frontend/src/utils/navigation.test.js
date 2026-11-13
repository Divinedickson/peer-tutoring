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

test('an unlisted school and its active filter survive a shareable-link round trip', () => {
  const original = normalizeNavigation({ ...defaultNavigation, learnerSchoolId: 'other', learnerSchoolName: 'Arts & Science College', filters: { school: 'my-school' } })
  const href = navigationHref(original)
  assert.match(href, /schoolId=other/)
  assert.match(href, /schoolName=Arts\+%26\+Science\+College/)
  assert.deepEqual(parseNavigation(href), original)
})

test('unfinished custom school choices preserve the picker but cannot activate My school', () => {
  const pending = parseNavigation('/tutors?schoolId=other&school=my-school&schoolName=%20')
  assert.equal(pending.learnerSchoolId, 'other')
  assert.equal(pending.filters.school, '')
  const listed = parseNavigation('/tutors?schoolId=wpu&schoolName=Ignore+this+stale+name&school=my-school')
  assert.equal(listed.learnerSchoolName, '')
  assert.equal(listed.filters.school, 'my-school')
  assert.doesNotMatch(navigationHref(listed), /schoolName/)
  assert.equal(parseNavigation('/tutors?schoolId=other&schoolName=' + 'A'.repeat(120)).learnerSchoolName.length, 100)
})


test('sign-in returns to a canonical local search without exposing unknown query values', () => {
  const target = '/tutors/jordan?section=sessions&course=python&level=beginner&token=secret&note=private'
  const href = navigationHref({ ...defaultNavigation, activePage: 'signin', signInReturnTo: target })
  const state = parseNavigation(href)
  assert.equal(state.activePage, 'signin')
  assert.equal(state.signInReturnTo, '/tutors/jordan?section=sessions&course=python&level=beginner')
  assert(!href.includes('secret') && !href.includes('private'))
  assert.equal(navigationHref(parseNavigation('/sign-in')), '/sign-in')
})

test('sign-in rejects external and recursive destinations', () => {
  for (const target of ['https://example.com', '//example.com/path', '/\\example.com', '/sign-in?next=/courses', '/not-found', '/courses#fragment']) {
    const href = '/sign-in?next=' + encodeURIComponent(target)
    assert.equal(parseNavigation(href).signInReturnTo, '/tutors')
    assert.equal(navigationHref(parseNavigation(href)), '/sign-in')
  }
})

test('application and session views can be resumed from a directly opened sign-in link', () => {
  for (const destination of ['/become-a-tutor', '/sessions?view=pending', '/courses?q=physics&category=college']) {
    const state = parseNavigation('/sign-in?next=' + encodeURIComponent(destination))
    assert.equal(state.signInReturnTo, destination)
    assert.equal(navigationHref(state), '/sign-in?next=' + encodeURIComponent(destination).replace(/%20/g, '+'))
  }
})
