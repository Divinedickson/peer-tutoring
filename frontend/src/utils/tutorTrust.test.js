import test from 'node:test'
import assert from 'node:assert/strict'
import { getTutorReviewSummary, hasSubjectApproval, hasTutorReviews } from './tutorTrust.js'
import { defaultTutorFilters, filterTutors } from './tutorFilters.js'
import { validateSessionRequest } from './bookingPreview.js'
import { sortTutors } from './tutorDiscovery.js'

const now = new Date('2026-11-04T15:00:00Z')
const context = { now, timeZone: 'America/New_York' }
const slot = { id: 'slot', startsAt: '2026-11-05T15:00:00Z', duration: 60, format: 'One-on-one', availableSeats: 1 }
const tutor = { id: 'tutor', name: 'A Tutor', courseId: 'python', approved: true, rating: 4.8, reviewCount: 12, sessions: [slot] }

test('subject approval requires an explicit approval for the course being shown', () => {
  assert.equal(hasSubjectApproval(tutor, 'python'), true)
  assert.equal(hasSubjectApproval(tutor, 'chemistry'), false)
  assert.equal(hasSubjectApproval({ ...tutor, courseId: '' }), false)
  for (const approved of [false, undefined, null, 'true', 'pending', 1]) {
    assert.equal(hasSubjectApproval({ ...tutor, approved }), false)
  }
  assert.equal(hasSubjectApproval(undefined), false)
})

test('a rating without reviews never becomes a star rating or an inferred new-tutor status', () => {
  for (const reviewCount of [0]) {
    const summary = getTutorReviewSummary({ ...tutor, reviewCount })
    assert.equal(summary.hasReviews, false)
    assert.equal(summary.label, 'No reviews yet')
    assert.equal(summary.rating, undefined)
  }
})

test('missing and invalid ratings cannot be presented as learner feedback', () => {
  for (const rating of [null, undefined, NaN, Infinity, -0.1, 5.1, '4.8']) {
    assert.equal(hasTutorReviews({ ...tutor, rating }), false)
    assert.equal(getTutorReviewSummary({ ...tutor, rating }).label, 'Rating unavailable · 12 reviews')
  }
  assert.equal(hasTutorReviews(tutor), true)
})

test('review summaries retain the rating scale and distinguish one review from multiple reviews', () => {
  assert.equal(getTutorReviewSummary({ ...tutor, reviewCount: 1 }).label, '4.8 out of 5 · 1 review')
  assert.equal(getTutorReviewSummary(tutor).countLabel, '12 reviews')
})

test('an unapproved profile stays browseable without offering requestable times', () => {
  const unapproved = { ...tutor, approved: false }
  const matches = filterTutors([unapproved], defaultTutorFilters, context)
  assert.equal(matches.length, 1)
  assert.deepEqual(matches[0].sessions, [])
  assert.equal(unapproved.sessions.length, 1)
  assert.deepEqual(filterTutors([unapproved], { ...defaultTutorFilters, availability: 'tomorrow' }, context), [])
  assert.equal(filterTutors([tutor], { ...defaultTutorFilters, availability: 'tomorrow' }, context)[0].sessions.length, 1)
})

test('request submission blocks an unapproved offering even when a future slot is still in the source data', () => {
  assert.match(validateSessionRequest({ ...tutor, approved: false }, slot, [], now), /not approved for this subject/)
  assert.match(validateSessionRequest({ ...tutor, approved: undefined }, slot, [], now), /until subject approval/)
  assert.equal(validateSessionRequest(tutor, slot, [], now), '')
})

test('rating filters follow the same reviewed-rating rules as cards and suggestions', () => {
  const invalid = { ...tutor, id: 'invalid', rating: '5' }
  const matches = filterTutors([tutor, invalid], { ...defaultTutorFilters, minRating: '4.5' }, context)
  assert.deepEqual(matches.map((profile) => profile.id), ['tutor'])
  assert.equal(filterTutors([tutor, invalid], defaultTutorFilters, context).length, 2)
})

test('soonest sorting ignores unapproved times and rating sorting ignores invalid ratings', () => {
  const unapproved = { ...tutor, id: 'unapproved', approved: false, sessions: [{ ...slot, startsAt: '2026-11-04T16:00:00Z' }] }
  assert.deepEqual(sortTutors([unapproved, tutor], 'soonest', now).map((profile) => profile.id), ['tutor', 'unapproved'])
  const invalid = { ...tutor, id: 'invalid', rating: 10, reviewCount: 100 }
  assert.deepEqual(sortTutors([invalid, tutor], 'rating', now).map((profile) => profile.id), ['tutor', 'invalid'])
  assert.deepEqual(sortTutors([invalid, tutor], 'reviews', now).map((profile) => profile.id), ['tutor', 'invalid'])
})
test('unknown review counts stay distinct from a known count of zero', () => {
  for (const reviewCount of [undefined, null, -1, 1.5, '12']) {
    const summary = getTutorReviewSummary({ ...tutor, reviewCount })
    assert.equal(summary.hasReviews, false)
    assert.equal(summary.label, 'Reviews unavailable')
  }
})