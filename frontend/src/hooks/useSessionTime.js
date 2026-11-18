import { useEffect, useState } from 'react'
import { watchSessionEnd } from '../utils/sessionEnd.js'

// Both histories expire visible actions at the end, including an open or
// previously suspended tab. Django still enforces the authoritative boundary.
export default function useSessionTime(endAt) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => watchSessionEnd(endAt, setNow), [endAt])
  return now
}
