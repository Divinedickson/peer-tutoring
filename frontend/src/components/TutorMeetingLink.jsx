import { useEffect, useState } from 'react'
import MeetingLink from './MeetingLink.jsx'
import { tutorMeetingUrl } from '../utils/meetingLink.js'

export default function TutorMeetingLink({ session }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let timer
    const end = Date.parse(session.end_at)
    function refresh() {
      clearTimeout(timer)
      const current = Date.now()
      setNow(current)
      if (end > current) timer = setTimeout(refresh, Math.min(end - current, 2147483647))
    }
    // Update at the end boundary, with a capped timer for distant sessions.
    // Recheck after returning to a background/suspended tab as well.
    if (Number.isFinite(end)) timer = setTimeout(refresh, Math.max(0, Math.min(end - Date.now(), 2147483647)))
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [session.end_at])
  return <MeetingLink url={tutorMeetingUrl(session, now)} />
}
