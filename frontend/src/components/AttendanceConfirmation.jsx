import { formatLiveSessionTime } from '../utils/liveSessionTime.js'

export default function AttendanceConfirmation({ booking, side, sessionStatus, disabled, pending, onConfirm, timeZone }) {
  const own = booking[`${side}_attendance_confirmed_at`]
  const otherSide = side === 'student' ? 'tutor' : 'student'
  const other = booking[`${otherSide}_attendance_confirmed_at`]
  if (booking.attendance_confirmed === undefined) return <p>Attendance details unavailable. Refresh history to check again.</p>
  const cancelled = booking.status === 'cancelled' || sessionStatus === 'cancelled'
  return <div className="live-tutor-session">
    <h3>Attendance</h3>
    <p>{booking.attendance_confirmed ? 'Attendance confirmed by both student and tutor.' : cancelled ? 'Attendance confirmation is unavailable for cancelled bookings or sessions.' : own ? `Your attendance is confirmed. ${otherSide === 'tutor' ? 'Tutor' : 'Student'} confirmation pending.` : other ? `The ${otherSide} has confirmed. Your confirmation is pending.` : 'Student and tutor confirmations pending.'}</p>
    {own && <p>Your confirmation: {formatLiveSessionTime(own, timeZone)}</p>}
    {other && <p>{otherSide === 'tutor' ? 'Tutor' : 'Student'} confirmation: {formatLiveSessionTime(other, timeZone)}</p>}
    {!cancelled && !own && (booking.can_confirm_attendance
      ? <button className="application-primary" type="button" disabled={disabled} onClick={onConfirm}>{pending ? 'Confirming attendance...' : 'Confirm attendance'}</button>
      : <p>Confirmation becomes available after both you and the {otherSide} click Join meeting, or after the session ends. Refresh history to check availability.</p>)}
  </div>
}
