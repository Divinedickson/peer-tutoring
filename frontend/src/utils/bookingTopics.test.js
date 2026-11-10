import test from 'node:test'
import assert from 'node:assert/strict'
import { courses } from '../data/courses.js'
import { createLearningFocus, getBookingTopics, getTopicSelectionIssue, normalizeSavedLearningFocus, normalizeTopicSelection } from './bookingTopics.js'

const tutor = { courseId: 'python', topics: ['python', ' DEBUGGING ', 'loops'] }

test('each browsable course has its own topic choices and unknown course keys are safe', () => {
  for (const course of courses) {
    const topics = getBookingTopics(course.id)
    assert(topics.length > 0, `Missing topics for ${course.id}`)
    assert.equal(new Set(topics.map((topic) => topic.id)).size, topics.length)
  }
  assert.deepEqual(getBookingTopics('constructor'), [])
  assert.equal(getBookingTopics('python').some((topic) => topic.id === 'ospf'), false)
})

test('a broad course tag cannot claim every topic and tutor hints belong to the selected course', () => {
  const topics = getBookingTopics('python', tutor)
  assert.equal(topics.find((topic) => topic.id === 'debugging').listedByTutor, true)
  assert.equal(topics.find((topic) => topic.id === 'functions').listedByTutor, false)
  assert.equal(getBookingTopics('python', { courseId: 'python', topics: ['python'] }).some((topic) => topic.listedByTutor), false)
  assert.equal(getBookingTopics('web-development', tutor).some((topic) => topic.listedByTutor), false)
})

test('restored selections discard foreign course IDs and unchecked custom text', () => {
  const selected = normalizeTopicSelection('python', { topicIds: ['functions', 'functions', 'ospf', null, {}], otherTopicEnabled: false, otherTopic: 'Hidden old topic' })
  assert.deepEqual(selected, { topicIds: ['functions'], otherTopicEnabled: false, otherTopic: '' })
  assert.deepEqual(normalizeTopicSelection('python', { topicIds: 'functions' }).topicIds, [])
})

test('a request needs at least one listed choice or a described other topic', () => {
  assert.match(getTopicSelectionIssue('python', {}), /Choose at least one topic/)
  assert.match(getTopicSelectionIssue('python', { topicIds: ['debugging'], otherTopicEnabled: true, otherTopic: ' ' }), /Describe your other topic/)
  assert.equal(getTopicSelectionIssue('python', { topicIds: ['functions'] }), '')
  assert.equal(getTopicSelectionIssue('python', { otherTopicEnabled: true, otherTopic: 'CSV files' }), '')
})

test('request focus snapshots retain listed and additional topics separately from custom goals', () => {
  const selection = { topicIds: ['debugging', 'functions'], otherTopicEnabled: true, otherTopic: '  CSV files  ' }
  const focus = createLearningFocus(tutor, selection)
  assert.deepEqual(focus.topics.map(({ id, listedByTutor }) => ({ id, listedByTutor })), [{ id: 'functions', listedByTutor: false }, { id: 'debugging', listedByTutor: true }])
  assert.equal(focus.otherTopic, 'CSV files')
  assert.equal(selection.otherTopic, '  CSV files  ')
})

test('malformed optional saved focus cannot break legacy session summaries', () => {
  assert.deepEqual(normalizeSavedLearningFocus(undefined), { topics: [], otherTopic: '' })
  const focus = normalizeSavedLearningFocus({ topics: [null, {}, { id: 'debugging', label: 'Debugging', listedByTutor: 'true' }, { id: 'debugging', label: 'Duplicate', listedByTutor: true }], otherTopic: { unexpected: true } })
  assert.deepEqual(focus, { topics: [{ id: 'debugging', label: 'Debugging', listedByTutor: false }], otherTopic: '' })
})
