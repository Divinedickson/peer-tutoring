import useSessionTime from '../hooks/useSessionTime.js'
import { canCancelBooking, studentMeetingUrl } from '../utils/meetingLink.js'
import MeetingLink from './MeetingLink.jsx'
import CancellationConfirmation from './CancellationConfirmation.jsx'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'

export default function StudentBookingActions({ booking, timeZone, disabled, pending, onCancel, onJoin, joining }) {
  const now = useSessionTime(booking.end_at, booking.start_at)
  return <div className="student-booking-actions">
    {canCancelBooking(booking, now) && Date.parse(booking.start_at) > now && <p className="live-session-tutor">Join available at <time dateTime={booking.start_at}>{formatLiveSessionTime(booking.start_at, timeZone)}</time></p>}
    <MeetingLink url={studentMeetingUrl(booking, now)} onJoin={onJoin} disabled={disabled} pending={joining} />
    {canCancelBooking(booking, now) && <CancellationConfirmation kind="booking"
      disabled={disabled} pending={pending} onConfirm={onCancel} />}
  </div>
}
