import test from 'node:test'
import assert from 'node:assert/strict'
import { createPreviewRequest, findActiveRequest, formatSessionDetails, getBookingStatus, loadPreviewRequests, savePreviewRequests, validateSessionRequest } from './bookingPreview.js'

const now = new Date('2026-11-04T15:00:00Z')
const slot = { id: 'slot-1', startsAt: '2026-11-05T15:00:00Z', duration: 60, format: 'Group', availableSeats: 3 }
const tutor = { id: 'tutor-1', courseId: 'python', approved: true, sessions: [slot] }
const request = (overrides = {}) => ({ ...createPreviewRequest(tutor, slot, '  Help with loops  ', { now, id: 'request-1' }), ...overrides })

function memoryStorage(initial = null) {
  let value = initial
  return { getItem: () => value, setItem: (_, next) => { value = next } }
}

test('a submitted preview request stays pending, snapshots the time, and does not consume a group seat', () => {
  const booking = request()
  assert.equal(booking.status, 'pending')
  assert.equal(getBookingStatus(booking, now), 'pending')
  assert.equal(booking.note, 'Help with loops')
  assert.equal(booking.session.startsAt, slot.startsAt)
  assert.notEqual(booking.session, slot)
  assert.equal(slot.availableSeats, 3)
})

test('duplicate pending and confirmed requests are blocked, but a withdrawn request may be made again', () => {
  for (const status of ['pending', 'confirmed']) {
    assert.match(validateSessionRequest(tutor, slot, [request({ status })], now), /already have a request/)
  }
  assert.equal(validateSessionRequest(tutor, slot, [request({ status: 'cancelled' })], now), '')
  assert.equal(findActiveRequest([request()], 'different-tutor', slot, now), undefined)
  const tomorrowSlot = { ...slot, startsAt: '2026-11-06T15:00:00Z' }
  assert.equal(findActiveRequest([request()], tutor.id, tomorrowSlot, now), undefined)
})

test('time and capacity are rechecked when submitting, including a stale slot with a reused ID', () => {
  assert.match(validateSessionRequest(tutor, slot, [], new Date(slot.startsAt)), /no longer available/)
  assert.match(validateSessionRequest({ ...tutor, sessions: [{ ...slot, availableSeats: 0 }] }, slot, [], now), /no longer available/)
  assert.match(validateSessionRequest(tutor, { ...slot, startsAt: '2026-11-06T15:00:00Z' }, [], now), /no longer available/)
  assert.match(validateSessionRequest(tutor, undefined, [], now), /no longer available/)
})

test('unanswered requests expire at the start; only confirmed sessions become completed after ending', () => {
  assert.equal(getBookingStatus(request(), new Date(slot.startsAt)), 'expired')
  assert.equal(getBookingStatus(request(), new Date('2026-11-05T17:00:00Z')), 'expired')
  assert.equal(getBookingStatus(request({ status: 'confirmed' }), new Date('2026-11-05T15:30:00Z')), 'confirmed')
  assert.equal(getBookingStatus(request({ status: 'confirmed' }), new Date('2026-11-05T16:00:00Z')), 'completed')
  assert.equal(getBookingStatus(request({ status: 'declined' }), new Date('2026-11-06T15:00:00Z')), 'declined')
})

test('browser storage keeps pending and withdrawn requests across reloads without accepting them', () => {
  const storage = memoryStorage()
  const records = [request(), request({ id: 'withdrawn', status: 'cancelled' })]
  assert.equal(savePreviewRequests(records, storage), true)
  assert.deepEqual(loadPreviewRequests(storage), records)
  assert.equal(loadPreviewRequests(storage)[0].status, 'pending')
})

test('unavailable or malformed browser storage does not break the booking preview', () => {
  assert.deepEqual(loadPreviewRequests(memoryStorage('invalid json')), [])
  assert.deepEqual(loadPreviewRequests(memoryStorage('{"unexpected":true}')), [])
  assert.deepEqual(loadPreviewRequests(memoryStorage(JSON.stringify([null, {}, request()]))), [request()])
  const unavailable = { getItem() { throw Error('Storage unavailable') }, setItem() { throw Error('Storage unavailable') } }
  assert.deepEqual(loadPreviewRequests(unavailable), [])
  assert.equal(savePreviewRequests([request()], unavailable), false)
})

test('the full session date, year, and time range follow the viewer timezone across midnight', () => {
  const session = { ...slot, startsAt: '2026-11-06T07:30:00Z' }
  const details = formatSessionDetails(session, 'America/Los_Angeles')
  assert.match(details.date, /Nov 5, 2026/)
  assert.match(details.time, /11:30 PM PST/)
  assert.match(details.time, /Nov 6, 2026, 12:30 AM PST/)
  assert.match(formatSessionDetails(session, 'Asia/Tokyo').date, /Nov 6, 2026/)
})

test('notes are optional and capped without changing the original text', () => {
  assert.equal(createPreviewRequest(tutor, slot, '', { now }).note, '')
  assert.equal(createPreviewRequest(tutor, slot, 'x'.repeat(600), { now }).note.length, 500)
})

test('saved requests retain topic snapshots and goals while old requests without topics remain readable', () => {
  const learningFocus = { topicIds: ['debugging', 'functions'], otherTopicEnabled: true, otherTopic: 'Working with CSV files' }
  const listedTutor = { ...tutor, topics: ['debugging'] }
  const current = createPreviewRequest(listedTutor, slot, 'I want to fix errors in my assignment.', { now, id: 'topic-request', learningFocus })
  assert.equal(current.status, 'pending')
  assert.equal(current.learningFocus.topics.find((topic) => topic.id === 'debugging').listedByTutor, true)
  assert.equal(current.learningFocus.topics.find((topic) => topic.id === 'functions').listedByTutor, false)
  const legacy = request({ id: 'legacy-request' })
  delete legacy.learningFocus
  const storage = memoryStorage()
  assert.equal(savePreviewRequests([current, legacy], storage), true)
  assert.deepEqual(loadPreviewRequests(storage), [current, legacy])
  assert.equal(loadPreviewRequests(storage)[0].note, 'I want to fix errors in my assignment.')
})
