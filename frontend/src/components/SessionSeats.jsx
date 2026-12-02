import { isGroupFull } from '../utils/sessionSeats.js'

export default function SessionSeats({ session }) {
  if (session.session_type !== 'group') return null
  const known = session.capacity === 4 && Number.isInteger(session.confirmed_seats)
    && session.confirmed_seats >= 0 && session.confirmed_seats <= session.capacity
  return <p className="session-seat-count">{known
    ? <><strong>{session.confirmed_seats} of {session.capacity} seats booked</strong>{isGroupFull(session) && <> <span className="live-session-status" data-status="full">Full</span></>}</>
    : 'Seat count unavailable. Refresh to check.'}</p>
}
