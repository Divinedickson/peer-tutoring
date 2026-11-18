import useSessionTime from '../hooks/useSessionTime.js'
import MeetingLink from './MeetingLink.jsx'
import { tutorMeetingUrl } from '../utils/meetingLink.js'

export default function TutorMeetingLink({ session }) {
  const now = useSessionTime(session.end_at)
  return <MeetingLink url={tutorMeetingUrl(session, now)} />
}
