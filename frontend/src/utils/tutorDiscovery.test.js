import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultTutorFilters } from './tutorFilters.js'
import { getTutorRecoveryOptions, matchTutorSearch, sortTutors } from './tutorDiscovery.js'

const now = new Date('2026-11-04T12:00:00Z')
const context = { now, timeZone: 'America/New_York', learnerSchoolId: 'wpu' }
const coursesById = { python: { name: 'Python programming' }, calculus: { name: 'Calculus II' } }
const universities = [{ id: 'wpu', name: 'William Paterson University' }]
const session = (overrides = {}) => ({ id: 'slot', startsAt: '2026-11-05T15:00:00Z', duration: 60, format: 'One-on-one', availableSeats: 1, ...overrides })
const tutor = (id, overrides = {}) => ({
  id, name: id, role: 'Senior', bio: 'Patient help with Python debugging.', topics: ['python', 'debugging'],
  courseId: 'python', approved: true, universityId: 'wpu', academicYear: 'senior', levels: ['beginner'], languages: ['es'],
  rating: 4.8, reviewCount: 10, sessions: [session()], ...overrides,
})
const filters = (overrides = {}) => ({ ...defaultTutorFilters, ...overrides })

test('soonest uses the next eligible matching time, including unsorted sessions, without changing source data', () => {
  const profiles = [
    tutor('late', { sessions: [session({ startsAt: '2026-11-06T15:00:00Z' })] }),
    tutor('early', { sessions: [session(), session({ startsAt: '2026-11-05T14:00:00Z' })] }),
    tutor('none', { sessions: [] }),
    tutor('sold-out', { sessions: [session({ startsAt: '2026-11-05T13:00:00Z', availableSeats: 0 })] }),
    tutor('past', { sessions: [session({ startsAt: '2026-11-03T15:00:00Z' })] }),
  ]
  const original = structuredClone(profiles)
  assert.deepEqual(sortTutors(profiles, 'soonest', now).map((profile) => profile.id), ['early', 'late', 'none', 'past', 'sold-out'])
  assert.deepEqual(profiles, original)
})

test('highest rated uses real reviewed ratings, then review count, keeping unreviewed tutors after reviewed tutors', () => {
  const profiles = [tutor('new', { rating: 5, reviewCount: 0 }), tutor('lower', { rating: 4.7, reviewCount: 50 }), tutor('top-fewer', { rating: 4.9, reviewCount: 5 }), tutor('top-more', { rating: 4.9, reviewCount: 20 })]
  assert.deepEqual(sortTutors(profiles, 'rating', now).map((profile) => profile.id), ['top-more', 'top-fewer', 'lower', 'new'])
  assert.deepEqual(sortTutors(profiles, 'reviews', now).map((profile) => profile.id), ['lower', 'top-more', 'top-fewer', 'new'])
})

test('equal ratings and review counts use availability, then a deterministic name order', () => {
  const profiles = [tutor('Zoe'), tutor('Bea'), tutor('Ada', { sessions: [session({ startsAt: '2026-11-05T14:00:00Z' })] })]
  assert.deepEqual(sortTutors(profiles, 'rating', now).map((profile) => profile.id), ['Ada', 'Bea', 'Zoe'])
})

test('search, a selected course, and a selected tutor are applied together', () => {
  const profiles = [tutor('ada'), tutor('bea'), tutor('calculus-tutor', { courseId: 'calculus' })]
  assert.deepEqual(matchTutorSearch(profiles, coursesById, { courseId: 'python', tutorId: 'ada', query: 'python debug' }).map((profile) => profile.id), ['ada'])
  assert.equal(matchTutorSearch(profiles, coursesById, { courseId: 'calculus', tutorId: 'ada' }).length, 0)
})

test('recovery counts change only one filter and preserve course, search, and school', () => {
  const profiles = [
    tutor('shorter', { sessions: [session({ duration: 45 })] }),
    tutor('group', { sessions: [session({ duration: 90, format: 'Group' })] }),
    tutor('later', { sessions: [session({ duration: 90, startsAt: '2026-11-06T15:00:00Z' })] }),
    tutor('other-course', { courseId: 'calculus', sessions: [session({ duration: 90 })] }),
    tutor('other-school', { universityId: 'rutgers', sessions: [session({ duration: 45 })] }),
    tutor('different-topic', { bio: 'Help with loops', topics: ['loops'], sessions: [session({ duration: 45 })] }),
  ]
  const selected = filters({ availability: 'tomorrow', duration: '90', format: 'One-on-one', school: 'my-school', language: 'es' })
  const original = structuredClone(selected)
  const options = getTutorRecoveryOptions(profiles, selected, { context, coursesById, criteria: { courseId: 'python', query: 'debugging' }, universities })
  assert.deepEqual(options.map(({ key, count }) => ({ key, count })), [{ key: 'duration', count: 1 }, { key: 'format', count: 1 }, { key: 'availability', count: 1 }])
  assert.deepEqual(selected, original)
})

test('relaxing a chosen date also clears its paired date while preserving other scheduling filters', () => {
  const profiles = [tutor('later', { sessions: [session({ startsAt: '2026-11-06T15:00:00Z', duration: 90 })] })]
  const selected = filters({ availability: 'date', date: '2026-11-05', duration: '90', format: 'One-on-one' })
  const options = getTutorRecoveryOptions(profiles, selected, { context, coursesById, criteria: { courseId: 'python' }, universities })
  assert.deepEqual(options.map(({ key, count }) => ({ key, count })), [{ key: 'availability', count: 1 }])
  assert.equal(selected.date, '2026-11-05')
})

test('no suggestion makes a false promise when one change cannot find tutors or the search has no match', () => {
  const profiles = [tutor('ada')]
  const details = { context, coursesById, criteria: { courseId: 'python' }, universities }
  assert.deepEqual(getTutorRecoveryOptions(profiles, filters({ duration: '90', format: 'Group' }), details), [])
  assert.deepEqual(getTutorRecoveryOptions(profiles, filters({ duration: '90' }), { ...details, criteria: { query: 'no-such-topic' } }), [])
  assert.deepEqual(getTutorRecoveryOptions(profiles, filters(), details), [])
})

test('recovery for an exact tutor never substitutes a different tutor', () => {
  const profiles = [tutor('ada', { sessions: [session({ duration: 45 })] }), tutor('bea', { sessions: [session({ duration: 45 })] })]
  const options = getTutorRecoveryOptions(profiles, filters({ duration: '90' }), { context, coursesById, criteria: { tutorId: 'ada', query: 'ada' }, universities })
  assert.equal(options.length, 1)
  assert.equal(options[0].count, 1)
})

test('school recovery removes only the custom-school filter and retains the selected course and other preferences', () => {
  const profiles = [tutor('first'), tutor('second'), tutor('advanced', { levels: ['advanced'] })]
  const custom = { ...context, learnerSchoolId: 'other', learnerSchoolName: 'Unlisted College' }
  const options = getTutorRecoveryOptions(profiles, filters({ school: 'my-school', level: 'beginner' }), { context: custom, coursesById, criteria: { courseId: 'python' }, universities })
  assert.equal(options.length, 1)
  assert.equal(options[0].key, 'school')
  assert.equal(options[0].count, 2)
  assert.equal(options[0].removedLabel, 'School: Unlisted College')
})
