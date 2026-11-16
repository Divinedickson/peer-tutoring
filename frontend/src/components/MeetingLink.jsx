import { usableMeetingUrl } from '../utils/meetingLink.js'

export default function MeetingLink({ url }) {
  const href = usableMeetingUrl(url)
  return href ? <a className="application-primary" href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label="Join meeting (opens in a new tab)">Join meeting</a> : null
}
