import { usableMeetingUrl } from '../utils/meetingLink.js'
import { openJoinedMeeting } from '../utils/openJoinedMeeting.js'
import { useRef, useState } from 'react'

export default function MeetingLink({ url, onJoin, disabled, pending }) {
  const joining = useRef(false)
  const [error, setError] = useState('')
  const href = usableMeetingUrl(url)
  if (href && onJoin) return <>
    <button className="application-primary" type="button" disabled={disabled || pending} aria-label="Join meeting (opens in a new tab)" onClick={async () => {
      if (joining.current) return
      joining.current = true
      setError('')
      try { await openJoinedMeeting(onJoin) } catch { setError('Could not open the meeting. Allow pop-ups for StudyCircle and try again.') }
      finally { joining.current = false }
    }}>{pending ? 'Opening meeting...' : 'Join meeting'}</button>
    {error && <p className="student-field-error" role="alert">{error}</p>}
  </>
  return href ? <a className="application-primary" href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label="Join meeting (opens in a new tab)">Join meeting</a> : null
}
