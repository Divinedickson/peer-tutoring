import test from 'node:test'
import assert from 'node:assert/strict'
import { loadBookingDraft, saveBookingDraft } from './bookingDraft.js'
import { getSessionRequestIssue } from './bookingPreview.js'

const start = new Date(Date.now() + 86400000).toISOString()
const session = { id: 'slot', startsAt: start, duration: 60, format: 'One-on-one', availableSeats: 1 }
const tutor = { id: 'maya', courseId: 'calculus-ii', approved: true, sessions: [session] }
const saved = { tutorId: tutor.id, section: 'review', selectedSessionId: session.id, selectedStartsAt: start, note: 'Please explain this concept.', showAllTimes: true }
const store = () => { const values = new Map(); return { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) } }

test('a private draft restores its note and chosen time only for the same history entry and tutor', () => {
  const storage = store()
  saveBookingDraft('entry-a', saved, storage)
  const restored = loadBookingDraft('entry-a', tutor, 'profile', [], storage)
  assert.equal(restored.section, 'review')
  assert.equal(restored.note, saved.note)
  assert.equal(restored.selectedSessionId, session.id)
  assert.equal(loadBookingDraft('entry-b', tutor, 'profile', [], storage).note, '')
  assert.equal(loadBookingDraft('entry-a', { ...tutor, id: 'another' }, 'profile', [], storage).note, '')
})

test('a reused sample slot ID cannot silently change the time in a restored request', () => {
  const storage = store(); saveBookingDraft('entry', { ...saved, selectedStartsAt: '2020-01-01T15:00:00Z' }, storage)
  const restored = loadBookingDraft('entry', tutor, 'profile', [], storage)
  assert.equal(restored.section, 'sessions')
  assert.equal(restored.selectedSessionId, '')
  assert.equal(restored.note, saved.note)
  assert.match(restored.error, /no longer available/)
})

test('a confirmation screen is restored only when its request actually exists', () => {
  const storage = store(); saveBookingDraft('entry', { ...saved, section: 'sent', sentRequestId: 'request' }, storage)
  assert.equal(loadBookingDraft('entry', tutor, 'profile', [], storage).section, 'sessions')
  const request = { id: 'request', tutorId: tutor.id, status: 'pending', session }
  assert.equal(loadBookingDraft('entry', tutor, 'profile', [request], storage).section, 'sent')
})

test('malformed or unavailable draft storage does not prevent using the form', () => {
  const unavailable = { getItem() { throw Error('Storage unavailable') }, setItem() { throw Error('Storage unavailable') } }
  assert.equal(loadBookingDraft('entry', tutor, 'sessions', [], unavailable).section, 'sessions')
  assert.doesNotThrow(() => saveBookingDraft('entry', saved, unavailable))
})

test('booking errors distinguish approval, unavailable times, and duplicate requests', () => {
  assert.equal(getSessionRequestIssue({ ...tutor, approved: false }, session, []).code, 'approval-required')
  assert.equal(getSessionRequestIssue(tutor, { ...session, startsAt: '2020-01-01T15:00:00Z' }, []).code, 'unavailable')
  assert.equal(getSessionRequestIssue(tutor, session, [{ tutorId: tutor.id, session, status: 'pending' }]).code, 'duplicate')
})

test('topic choices and extra details persist together without leaking across booking drafts', () => {
  const storage = store()
  const pythonTutor = { ...tutor, courseId: 'python' }
  const topicSelection = { topicIds: ['functions', 'ospf'], otherTopicEnabled: true, otherTopic: 'Reading CSV files' }
  saveBookingDraft('topics-entry', { ...saved, topicSelection }, storage)
  const restored = loadBookingDraft('topics-entry', pythonTutor, 'profile', [], storage)
  assert.deepEqual(restored.topicSelection, { ...topicSelection, topicIds: ['functions'] })
  assert.equal(restored.note, saved.note)
  assert.deepEqual(loadBookingDraft('other-entry', pythonTutor, 'profile', [], storage).topicSelection.topicIds, [])
  assert.deepEqual(loadBookingDraft('topics-entry', { ...pythonTutor, id: 'different-tutor' }, 'profile', [], storage).topicSelection.topicIds, [])
})

test('an unavailable saved time retains topic choices while an older draft defaults to no topics', () => {
  const storage = store()
  const pythonTutor = { ...tutor, courseId: 'python' }
  const topicSelection = { topicIds: ['debugging'], otherTopicEnabled: false, otherTopic: '' }
  saveBookingDraft('stale-topic-entry', { ...saved, topicSelection, selectedStartsAt: '2020-01-01T15:00:00Z' }, storage)
  const restored = loadBookingDraft('stale-topic-entry', pythonTutor, 'profile', [], storage)
  assert.equal(restored.section, 'sessions')
  assert.deepEqual(restored.topicSelection, topicSelection)
  assert.equal(restored.note, saved.note)
  saveBookingDraft('legacy-entry', saved, storage)
  assert.deepEqual(loadBookingDraft('legacy-entry', pythonTutor, 'profile', [], storage).topicSelection, { topicIds: [], otherTopicEnabled: false, otherTopic: '' })
})
