import { usableMeetingUrl } from './meetingLink.js'

export async function openJoinedMeeting(join, openWindow = () => window.open('about:blank', '_blank')) {
  // Reserve a tab during the user gesture; navigate only after Django authorizes
  // and records the click. Never expose the opener to the meeting destination.
  const tab = openWindow()
  if (!tab) throw new Error('Allow pop-ups for StudyCircle, then select Join meeting again.')
  tab.opener = null
  try {
    const url = usableMeetingUrl(await join())
    if (!url) { tab.close(); return }
    tab.location.replace(url)
  } catch (error) {
    tab.close()
    throw error
  }
}
