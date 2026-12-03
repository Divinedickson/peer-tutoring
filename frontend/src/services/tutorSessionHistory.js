import { tutoringApi, TutoringApiError } from './tutoringApi.js'
import { createCancellableHistory } from './cancellableHistory.js'

export function canCancelSession(session, now = Date.now()) {
  return session.status === 'scheduled' && Date.parse(session.start_at) > now
}

export function createTutorSessionHistory(userId, api = tutoringApi) {
  return createCancellableHistory({
    userId, recordsKey: 'sessions',
    read: (id, signal) => api.mySessions(id, signal),
    join: (id, sessionId, signal) => api.join(id, 'sessions', sessionId, signal),
    confirmAttendance: (id, bookingId, signal) => api.confirmAttendance(id, bookingId, signal),
    attendanceRecords: (sessions) => sessions.flatMap((session) => session.bookings || []),
    cancel: (id, sessionId, reason, signal) => api.cancelSession(id, sessionId, reason, signal),
    cancellationError: (session, reason) => {
      if (!canCancelSession(session)) return new TutoringApiError('validation', 'Only upcoming scheduled sessions can be cancelled. Refresh your sessions for the current status.')
      if (typeof reason !== 'string' || !reason.trim()) return new TutoringApiError('validation', 'Enter a reason for cancelling the session.', { reason: 'A nonblank reason is required.' })
      return null
    },
  })
}
