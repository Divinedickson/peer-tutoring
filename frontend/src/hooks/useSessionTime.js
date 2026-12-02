import { useEffect, useState } from 'react'
import { watchSessionEnd } from '../utils/sessionEnd.js'

// Update Join at the start and remove actions at the end, including a previously
// suspended tab. Django still enforces the authoritative boundaries.
export default function useSessionTime(endAt, startAt) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => watchSessionEnd(endAt, setNow, { startAt }), [endAt, startAt])
  return now
}
