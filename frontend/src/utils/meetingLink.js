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
  return session.status === 'scheduled' && Date.parse(session.end_at) > now
    ? usableMeetingUrl(session.meeting_url) : undefined
}
