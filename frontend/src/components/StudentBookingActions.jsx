import useSessionTime from '../hooks/useSessionTime.js'
import { canCancelBooking, studentMeetingUrl } from '../utils/meetingLink.js'
import MeetingLink from './MeetingLink.jsx'
import CancellationConfirmation from './CancellationConfirmation.jsx'

export default function StudentBookingActions({ booking, disabled, pending, onCancel }) {
  const now = useSessionTime(booking.end_at)
  return <div className="student-booking-actions">
    <MeetingLink url={studentMeetingUrl(booking, now)} />
    {canCancelBooking(booking, now) && <CancellationConfirmation kind="booking" id={booking.id}
      disabled={disabled} pending={pending} onConfirm={onCancel} />}
  </div>
}
