import SessionHeading from './SessionHeading.jsx'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'

// Human-readable receipt details only. IDs remain in the controller/API state.
export default function SessionConfirmationDetails({ session, timeZone }) {
  const hasTimes = [session.start_at, session.end_at].every((value) => typeof value === 'string' && Number.isFinite(Date.parse(value)))
  return <div className="session-confirmation-details">
    {session.course_title && session.topic && <SessionHeading session={session} />}
    {hasTimes && <p><time dateTime={session.start_at}>{formatLiveSessionTime(session.start_at, timeZone)}</time> – <time dateTime={session.end_at}>{formatLiveSessionTime(session.end_at, timeZone)}</time> ({timeZone})</p>}
  </div>
}
