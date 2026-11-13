import { findActiveRequest } from './bookingPreview.js'
import { hasSubjectApproval } from './tutorTrust.js'
import { normalizeTopicSelection } from './bookingTopics.js'

const prefix = 'studycircle.booking-draft.v1:'

export function loadBookingDraft(key, tutor, initialSection, requests, storage) {
  const empty = { section: initialSection, selectedSessionId: '', note: '', topicSelection: normalizeTopicSelection(tutor.courseId), showAllTimes: false, sentRequestId: '', error: '' }
  if (!key) return empty
  try {
    const saved = JSON.parse((storage || window.sessionStorage).getItem(prefix + key) || 'null')
    if (!saved || saved.tutorId !== tutor.id) return empty
    const note = typeof saved.note === 'string' ? saved.note.slice(0, 500) : ''
    const topicSelection = normalizeTopicSelection(tutor.courseId, saved.topicSelection)
    const section = ['profile', 'sessions', 'review', 'sent'].includes(saved.section) ? saved.section : initialSection
    const session = tutor.sessions.find((slot) => slot.id === saved.selectedSessionId && slot.startsAt === saved.selectedStartsAt)
    const sent = session && findActiveRequest(requests, tutor.id, session)
    const available = session && hasSubjectApproval(tutor) && new Date(session.startsAt) > new Date() && session.availableSeats > 0
    if (saved.selectedSessionId && !available && !(section === 'sent' && sent?.id === saved.sentRequestId)) {
      return { ...empty, section: 'sessions', note, topicSelection, error: 'Your saved time is no longer available. Please choose another session.' }
    }
    return {
      section: section === 'sent' && sent?.id !== saved.sentRequestId ? 'sessions' : section === 'review' && !session ? 'sessions' : section,
      selectedSessionId: session?.id || '', note, topicSelection, showAllTimes: saved.showAllTimes === true,
      sentRequestId: sent && sent.id === saved.sentRequestId ? sent.id : '', error: '',
    }
  } catch { return empty }
}

export function saveBookingDraft(key, draft, storage) {
  if (!key) return
  try { (storage || window.sessionStorage).setItem(prefix + key, JSON.stringify(draft)) } catch { /* The current form still works without browser storage. */ }
}