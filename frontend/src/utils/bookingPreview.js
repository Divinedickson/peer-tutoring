import { hasSubjectApproval, subjectApprovalRequiredMessage } from './tutorTrust.js'
import { createLearningFocus, normalizeSavedLearningFocus } from './bookingTopics.js'

const storageKey = 'studycircle.booking-preview.v1'
const statuses = new Set(['pending', 'confirmed', 'declined', 'cancelled', 'expired', 'completed'])

// Browser-only preview records. Real requests, acceptance, and seat allocation
// must be validated and stored by the booking API when it is available.
export function getBookingStatus(booking, now = new Date()) {
  const start = new Date(booking.session.startsAt).getTime()
  if (booking.status === 'pending' && start <= now.getTime()) return 'expired'
  if (booking.status === 'confirmed' && start + booking.session.duration * 60000 <= now.getTime()) return 'completed'
  return booking.status
}

export function findActiveRequest(bookings, tutorId, session, now = new Date()) {
  return bookings.find((booking) => booking.tutorId === tutorId
    && booking.session.startsAt === session.startsAt
    && ['pending', 'confirmed'].includes(getBookingStatus(booking, now)))
}

export function getSessionRequestIssue(tutor, session, bookings, now = new Date()) {
  if (!hasSubjectApproval(tutor)) return { code: 'approval-required', message: subjectApprovalRequiredMessage }
  const current = tutor?.sessions.find((slot) => slot.id === session?.id && slot.startsAt === session?.startsAt)
  if (!current || !Number.isFinite(new Date(current.startsAt).getTime())
    || new Date(current.startsAt) <= now || current.availableSeats <= 0) {
    return { code: 'unavailable', message: 'That session is no longer available. Please choose another time.' }
  }
  if (findActiveRequest(bookings, tutor.id, current, now)) {
    return { code: 'duplicate', message: 'You already have a request for this session. You can find it in My sessions.' }
  }
  return null
}

export function validateSessionRequest(tutor, session, bookings, now = new Date()) {
  return getSessionRequestIssue(tutor, session, bookings, now)?.message || ''
}
export function createPreviewRequest(tutor, session, note, { now = new Date(), id, learningFocus } = {}) {
  return {
    id: id || globalThis.crypto?.randomUUID?.() || `preview-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    tutorId: tutor.id,
    courseId: tutor.courseId,
    session: { id: session.id, startsAt: session.startsAt, duration: session.duration, format: session.format },
    note: note.trim().slice(0, 500),
    learningFocus: createLearningFocus(tutor, learningFocus),
    status: 'pending',
    createdAt: now.toISOString(),
  }
}

function isPreviewRequest(value) {
  return value && typeof value.id === 'string' && typeof value.tutorId === 'string'
    && typeof value.courseId === 'string' && typeof value.session?.id === 'string'
    && Number.isFinite(new Date(value.session.startsAt).getTime())
    && Number.isFinite(value.session.duration) && value.session.duration > 0
    && ['One-on-one', 'Group'].includes(value.session.format)
    && typeof value.note === 'string' && statuses.has(value.status)
}

export function loadPreviewRequests(storage) {
  try {
    const records = JSON.parse((storage || window.localStorage).getItem(storageKey) || '[]')
    return Array.isArray(records) ? records.filter(isPreviewRequest).map((record) => Object.hasOwn(record, 'learningFocus')
      ? { ...record, learningFocus: normalizeSavedLearningFocus(record.learningFocus) } : record) : []
  } catch {
    return []
  }
}

export function savePreviewRequests(bookings, storage) {
  try {
    ;(storage || window.localStorage).setItem(storageKey, JSON.stringify(bookings))
    return true
  } catch {
    return false
  }
}

export function formatSessionDetails(session, timeZone) {
  const start = new Date(session.startsAt)
  const end = new Date(start.getTime() + session.duration * 60000)
  const date = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  const crossesDate = date.format(start) !== date.format(end)
  return { date: date.format(start), time: `${time.format(start)} – ${crossesDate ? `${date.format(end)}, ` : ''}${time.format(end)}` }
}