import useSessionTime from '../hooks/useSessionTime.js'
import MeetingLink from './MeetingLink.jsx'
import { tutorMeetingUrl } from '../utils/meetingLink.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'

export default function TutorMeetingLink({ session, timeZone, onJoin, disabled, pending }) {
  const now = useSessionTime(session.end_at, session.start_at)
  if (session.status === 'scheduled' && Date.parse(session.start_at) > now) {
    return <p className="live-session-tutor">Join available at <time dateTime={session.start_at}>{formatLiveSessionTime(session.start_at, timeZone)}</time></p>
  }
  return <MeetingLink url={tutorMeetingUrl(session, now)} onJoin={onJoin} disabled={disabled} pending={pending} />
}
