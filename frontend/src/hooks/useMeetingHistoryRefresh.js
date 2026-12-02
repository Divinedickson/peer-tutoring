import { useEffect } from 'react'
import { watchMeetingHistory } from '../utils/sessionEnd.js'

// Future records have no meeting URL. Fetch fresh authorization at the next
// start boundary, and when a suspended/background history becomes active.
export default function useMeetingHistoryRefresh(records, refresh) {
  useEffect(() => watchMeetingHistory(records, refresh), [records, refresh])
}
