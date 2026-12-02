// Shared with student history: only usable HTTPS URLs without credentials.
export function usableMeetingUrl(value) {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password) return value
  } catch { /* Never expose an invalid URL as an executable link. */ }
  return undefined
}

export function tutorMeetingUrl(session, now) {
  return session.status === 'scheduled' && Date.parse(session.start_at) <= now && Date.parse(session.end_at) > now
    ? usableMeetingUrl(session.meeting_url) : undefined
}

export function canCancelBooking(booking, now = Date.now()) {
  return booking.status === 'confirmed' && booking.session_status === 'scheduled'
    && Date.parse(booking.end_at) > now
}

export function studentMeetingUrl(booking, now = Date.now()) {
  return canCancelBooking(booking, now) && Date.parse(booking.start_at) <= now ? usableMeetingUrl(booking.meeting_url) : undefined
}
