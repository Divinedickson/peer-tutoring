import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultTutorFilters, filterTutors, formatTutorSessions, getFilterChips, localDateKey, nextDateKey, sessionMatchesFilters } from './tutorFilters.js'

const context = { timeZone: 'America/New_York', now: new Date('2026-11-04T12:00:00Z'), learnerSchoolId: 'school-a' }
const filters = (overrides) => ({ ...defaultTutorFilters, ...overrides })
const session = (overrides = {}) => ({ id: 'slot', startsAt: '2026-11-05T20:00:00Z', format: 'Group', duration: 60, availableSeats: 3, ...overrides })
const tutor = (overrides = {}) => ({
  id: 'tutor-a', courseId: 'python', approved: true, levels: ['beginner', 'intermediate'], languages: ['en', 'es'],
  academicYear: 'junior', universityId: 'school-a', rating: 4.8, reviewCount: 12,
  sessions: [session()], ...overrides,
})

test('scheduling preferences must match one session, not different sessions from the same tutor', () => {
  const profile = tutor({ sessions: [
    session({ id: 'today', startsAt: '2026-11-04T20:00:00Z', format: 'One-on-one', duration: 60 }),
    session({ id: 'tomorrow', duration: 90 }),
  ] })
  assert.equal(filterTutors([profile], filters({ availability: 'tomorrow', format: 'Group', duration: '60' }), context).length, 0)
  const matches = filterTutors([profile], filters({ availability: 'tomorrow', format: 'Group', duration: '90' }), context)
  assert.deepEqual(matches[0].sessions.map((slot) => slot.id), ['tomorrow'])
  assert.equal(profile.sessions.length, 2)
})

test('only sessions satisfying the selected date remain on the matching card', () => {
  const profile = tutor({ sessions: [session({ id: 'tomorrow' }), session({ id: 'later', startsAt: '2026-11-06T20:00:00Z' })] })
  const matches = filterTutors([profile], filters({ availability: 'date', date: '2026-11-05' }), context)
  assert.deepEqual(matches[0].sessions.map((slot) => slot.id), ['tomorrow'])
})

test('today, tomorrow, and time of day use the viewer timezone across a UTC date boundary', () => {
  const slot = session({ startsAt: '2026-11-05T00:30:00Z' })
  assert.equal(sessionMatchesFilters(slot, filters({ availability: 'today', timeOfDay: 'evening' }), context), true)
  const tokyo = { ...context, timeZone: 'Asia/Tokyo' }
  assert.equal(sessionMatchesFilters(slot, filters({ availability: 'today' }), tokyo), false)
  assert.equal(sessionMatchesFilters(slot, filters({ availability: 'tomorrow', timeOfDay: 'morning' }), tokyo), true)
})

test('time ranges switch at noon and 5 PM', () => {
  assert.equal(sessionMatchesFilters(session({ startsAt: '2026-11-04T17:00:00Z' }), filters({ timeOfDay: 'afternoon' }), context), true)
  assert.equal(sessionMatchesFilters(session({ startsAt: '2026-11-04T22:00:00Z' }), filters({ timeOfDay: 'afternoon' }), context), false)
  assert.equal(sessionMatchesFilters(session({ startsAt: '2026-11-04T22:00:00Z' }), filters({ timeOfDay: 'evening' }), context), true)
})

test('sold-out, past, and invalid sessions cannot satisfy availability', () => {
  const profile = tutor({ sessions: [
    session({ availableSeats: 0 }),
    session({ startsAt: '2026-11-03T20:00:00Z' }),
    session({ startsAt: 'invalid' }),
  ] })
  assert.equal(filterTutors([profile], filters({ availability: 'tomorrow' }), context).length, 0)
  const browseMatches = filterTutors([profile], filters(), context)
  assert.equal(browseMatches.length, 1)
  assert.deepEqual(browseMatches[0].sessions, [])
})

test('learning level, teaching language, and tutor year combine independently', () => {
  const profiles = [tutor(), tutor({ id: 'other', academicYear: 'senior', levels: ['advanced'], languages: ['en'] })]
  assert.deepEqual(filterTutors(profiles, filters({ level: 'beginner', language: 'es', year: 'junior' }), context).map((item) => item.id), ['tutor-a'])
  assert.equal(filterTutors(profiles, filters({ level: 'advanced', year: 'junior' }), context).length, 0)
})

test('My school requires a selected learner school and an exact affiliation match', () => {
  const profiles = [tutor(), tutor({ id: 'other-school', universityId: 'school-b' }), tutor({ id: 'independent', universityId: null, academicYear: null })]
  assert.deepEqual(filterTutors(profiles, filters({ school: 'my-school' }), context).map((item) => item.id), ['tutor-a'])
  assert.equal(filterTutors(profiles, filters({ school: 'my-school' }), { ...context, learnerSchoolId: '' }).length, 0)
  assert.equal(filterTutors(profiles, filters(), context).length, 3)
})

test('Any rating includes new tutors; a rating threshold requires actual reviews', () => {
  const profiles = [tutor(), tutor({ id: 'new', rating: null, reviewCount: 0 }), tutor({ id: 'lower', rating: 4.2 }), tutor({ id: 'unreviewed', rating: 5, reviewCount: 0 })]
  assert.equal(filterTutors(profiles, filters(), context).length, 4)
  assert.deepEqual(filterTutors(profiles, filters({ minRating: '4.5' }), context).map((item) => item.id), ['tutor-a'])
  assert.deepEqual(filterTutors(profiles, filters({ minRating: '4' }), context).map((item) => item.id), ['tutor-a', 'lower'])
})

test('displayed session date and clock time follow the same viewer timezone as filtering', () => {
  const profile = tutor({ sessions: [session({ startsAt: '2026-11-05T00:30:00Z' })] })
  const nySlot = formatTutorSessions([profile], context)[0].sessions[0]
  const tokyoSlot = formatTutorSessions([profile], { ...context, timeZone: 'Asia/Tokyo' })[0].sessions[0]
  assert.equal(nySlot.day, 'Today')
  assert.equal(nySlot.time, '7:30 PM')
  assert.equal(tokyoSlot.day, 'Tomorrow')
  assert.equal(tokyoSlot.time, '9:30 AM')
})

test('date navigation handles year boundaries and daylight saving dates', () => {
  assert.equal(nextDateKey('2026-12-31'), '2027-01-01')
  assert.equal(nextDateKey('2026-11-01'), '2026-11-02')
  assert.equal(localDateKey(new Date('2026-11-02T02:00:00Z'), 'America/New_York'), '2026-11-01')
})

test('a chosen date is one removable filter and school chips show the actual affiliation', () => {
  const chips = getFilterChips(filters({ availability: 'date', date: '2026-11-05', school: 'my-school' }), { universities: [{ id: 'school-a', name: 'Example University' }], learnerSchoolId: 'school-a' })
  assert.deepEqual(chips.map((chip) => chip.key), ['availability', 'school'])
  assert.match(chips[0].label, /Nov 5, 2026/)
  assert.equal(chips[1].label, 'School: Example University')
})


test('an unlisted school cannot match independent tutors or unrelated schools via a missing ID', () => {
  const profiles = [tutor({ universityId: 'wpu' }), tutor({ id: 'independent', universityId: null }), tutor({ id: 'missing-school', universityId: undefined })]
  const custom = { ...context, learnerSchoolId: 'other', learnerSchoolName: 'Example Community College' }
  assert.equal(filterTutors(profiles, filters({ school: 'my-school' }), custom).length, 0)
  assert.equal(filterTutors(profiles, filters({ school: 'my-school' }), { ...custom, learnerSchoolName: ' ' }).length, 0)
  assert.equal(filterTutors(profiles, filters(), custom).length, 3)
  const chips = getFilterChips(filters({ school: 'my-school' }), { universities: [], learnerSchoolId: 'other', learnerSchoolName: 'Example Community College' })
  assert.equal(chips[0].label, 'School: Example Community College')
})

test('a typed catalog name requires an exact school match, with case and whitespace normalized', () => {
  const profiles = [tutor({ universityId: 'wpu' }), tutor({ id: 'rutgers', universityId: 'rutgers' })]
  const custom = { ...context, learnerSchoolId: 'other', learnerSchoolName: ' william   paterson university ' }
  assert.deepEqual(filterTutors(profiles, filters({ school: 'my-school' }), custom).map((item) => item.id), ['tutor-a'])
  assert.equal(filterTutors(profiles, filters({ school: 'my-school' }), { ...custom, learnerSchoolName: 'William Paterson' }).length, 0)
})
