import { formatSessionDetails } from '../utils/bookingPreview.js'

export default function SessionDetails({ session, timeZone, timeZoneLabel }) {
  const details = formatSessionDetails(session, timeZone)
  return (
    <dl className="booking-details">
      <div><dt>Date</dt><dd>{details.date}</dd></div>
      <div><dt>Time</dt><dd>{details.time}<span className="booking-time-zone">{timeZoneLabel} · {timeZone}</span></dd></div>
      <div><dt>Session</dt><dd>{session.duration} minutes · {session.format}</dd></div>
      <div><dt>Location</dt><dd>StudyCircle classroom<span className="booking-time-zone">Inside the app</span></dd></div>
      <div><dt>Cost</dt><dd className="booking-free">Free tutoring</dd></div>
    </dl>
  )
}