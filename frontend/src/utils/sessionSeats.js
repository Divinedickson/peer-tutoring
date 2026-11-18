export function isGroupFull(session) {
  return session.session_type === 'group' && session.capacity === 4
    && Number.isInteger(session.confirmed_seats) && session.confirmed_seats >= session.capacity
}
