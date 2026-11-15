import test from 'node:test'
import assert from 'node:assert/strict'
import { groupSessionsByTutor } from './liveTutors.js'
import { createTutoringApi } from '../services/tutoringApi.js'
import { createSessionBrowser } from '../services/sessionBrowser.js'

const session = { id: 21, tutor: 8, tutor_name: 'Test tutor', course: 12, course_code: 'TEST101', course_title: 'Test course',
  university: 1, university_name: 'Test university', topic: 'Practice', session_type: 'group',
  start_at: '2027-01-01T15:00:00Z', end_at: '2027-01-01T16:00:00Z' }
const auth = { getSnapshot: () => ({ user: { id: 7 } }), getAccessToken: async () => 'test-access' }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })

test('numeric tutor IDs group multiple courses and distinguish tutors with identical names', () => {
  const groups = groupSessionsByTutor([session, { ...session, id: 22, course: 13, course_code: 'TEST102' }, { ...session, id: 23, tutor: 9 }])
  assert.deepEqual(groups.map((group) => group.id), [8, 9])
  assert.equal(groups[0].sessions.length, 2)
  assert.deepEqual(groups[0].courses.map((course) => course.id), [12, 13])
  assert.equal(groups[0].name, groups[1].name)
})

test('course IDs deduplicate courses without merging identical titles across institutions', () => {
  const groups = groupSessionsByTutor([session, { ...session, id: 22 }, { ...session, id: 23, course: 13, university: 2, university_name: 'Another university' }])
  assert.equal(groups[0].courses.length, 2)
  assert.equal(groups[0].courses[1].university, 'Another university')
  assert.equal(groups[0].sessions.length, 3)
})

test('tutors and sessions sort by next returned time without mutating the server list or inventing cutoffs', () => {
  const earlier = { ...session, id: 22, start_at: '2020-01-01T10:00:00-05:00' }
  const other = { ...session, id: 23, tutor: 9, start_at: '2019-01-01T15:00:00Z' }
  const input = [session, earlier, other]
  const groups = groupSessionsByTutor(input)
  assert.deepEqual(groups.map((group) => group.id), [9, 8])
  assert.deepEqual(groups[1].sessions.map((item) => item.id), [22, 21])
  assert.deepEqual(input.map((item) => item.id), [21, 22, 23])
  assert.deepEqual(groupSessionsByTutor([]), [])
})

test('availability preserves numeric grouping IDs and strips private and sample-only fields', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async () => json([{ ...session, meeting_url: 'private', email: 'private', rating: 5, languages: ['sample'], capacity: 4 }]) })
  const sessions = await api.sessions(7)
  assert.deepEqual(sessions, [session])
  for (const key of ['tutor', 'course', 'university']) {
    for (const value of [undefined, '8', 0, -1, 1.5]) {
      const invalid = createTutoringApi({ auth, fetchImpl: async () => json([{ ...session, [key]: value }]) })
      await assert.rejects(invalid.sessions(7), { code: 'contract' })
    }
  }
})

test('grouped discovery uses the existing booking POST and refreshes away a filled tutor', async () => {
  const calls = []
  let booked = false
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push(path)
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), { session: 21 })
      booked = true
      return json({ id: 31, session: 21, status: 'confirmed', meeting_url: 'private' }, 201)
    }
    return json(booked ? [] : [session])
  } })
  const browser = createSessionBrowser(7, api)
  await browser.start()
  const tutor = groupSessionsByTutor(browser.getSnapshot().sessions)[0]
  await browser.book(tutor.sessions[0].id)
  assert.deepEqual(calls, ['/api/tutoring/sessions/', '/api/tutoring/bookings/', '/api/tutoring/sessions/'])
  assert.deepEqual(groupSessionsByTutor(browser.getSnapshot().sessions), [])
  assert.deepEqual(browser.getSnapshot().lastBooking, { id: 31, session: 21, status: 'confirmed' })
  browser.stop()
})

test('eligibility and expired sign-in errors never produce fallback tutor profiles', async () => {
  for (const [status, code] of [[401, 'signin'], [403, 'permission'], [500, 'unavailable']]) {
    const browser = createSessionBrowser(7, createTutoringApi({ auth, fetchImpl: async () => json({ detail: 'Access denied' }, status) }))
    await browser.start()
    assert.equal(browser.getSnapshot().phase, 'error')
    assert.equal(browser.getSnapshot().loadError.code, code)
    assert.deepEqual(groupSessionsByTutor(browser.getSnapshot().sessions), [])
    browser.stop()
  }
})
