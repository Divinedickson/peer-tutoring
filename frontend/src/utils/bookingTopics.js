import { courseTopics } from '../data/courseTopics.js'

export const otherTopicLimit = 160
const key = (value) => typeof value === 'string' ? value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ') : ''
const topicsFor = (courseId) => Object.hasOwn(courseTopics, courseId) ? courseTopics[courseId] : []

export function getBookingTopics(courseId, tutor = {}) {
  const listed = new Set(Array.isArray(tutor.topics) ? tutor.topics.map(key) : [])
  return topicsFor(courseId).map((topic) => ({ id: topic.id, label: topic.label, listedByTutor: tutor.courseId === courseId && topic.tags.some((tag) => listed.has(key(tag))) }))
}

export function filterBookingTopics(topics, query) {
  const words = key(query).split(' ').filter(Boolean)
  return topics.filter((topic) => words.every((word) => key(topic.label).includes(word)))
}

export function normalizeTopicSelection(courseId, value) {
  const allowed = new Set(topicsFor(courseId).map((topic) => topic.id))
  const topicIds = Array.isArray(value?.topicIds) ? [...new Set(value.topicIds.filter((id) => allowed.has(id)))] : []
  const otherTopicEnabled = value?.otherTopicEnabled === true
  const otherTopic = otherTopicEnabled && typeof value?.otherTopic === 'string' ? value.otherTopic.slice(0, otherTopicLimit) : ''
  return { topicIds, otherTopicEnabled, otherTopic }
}

export function getTopicSelectionIssue(courseId, value) {
  const selection = normalizeTopicSelection(courseId, value)
  if (selection.otherTopicEnabled && selection.otherTopic.trim().length < 2) return 'Describe your other topic in at least 2 characters, or uncheck Other topic.'
  if (!selection.topicIds.length && !selection.otherTopicEnabled) return 'Choose at least one topic, or select Other topic and tell your tutor what you need.'
  return ''
}

export function createLearningFocus(tutor, value) {
  const selection = normalizeTopicSelection(tutor.courseId, value)
  return {
    topics: getBookingTopics(tutor.courseId, tutor).filter((topic) => selection.topicIds.includes(topic.id)),
    otherTopic: selection.otherTopicEnabled ? selection.otherTopic.trim() : '',
  }
}

export function normalizeSavedLearningFocus(value) {
  const seen = new Set()
  const topics = Array.isArray(value?.topics) ? value.topics.slice(0, 32).flatMap((topic) => {
    if (typeof topic?.id !== 'string' || typeof topic?.label !== 'string' || !topic.label.trim() || seen.has(topic.id)) return []
    seen.add(topic.id)
    return [{ id: topic.id.slice(0, 80), label: topic.label.trim().slice(0, 80), listedByTutor: topic.listedByTutor === true }]
  }) : []
  return { topics, otherTopic: typeof value?.otherTopic === 'string' ? value.otherTopic.trim().slice(0, otherTopicLimit) : '' }
}
