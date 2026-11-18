// Separated from React so boundary scheduling and suspended-tab recovery can
// be exercised without wall-clock sleeps or changes to the machine clock.
export function watchSessionEnd(endAt, onTime, {
  now = () => Date.now(), schedule = setTimeout, cancel = clearTimeout,
  windowTarget = window, documentTarget = document,
} = {}) {
  let timer
  const end = Date.parse(endAt)
  function refresh() {
    cancel(timer)
    const current = now()
    onTime(current)
    if (end > current) timer = schedule(refresh, Math.min(end - current, 2147483647))
  }
  if (Number.isFinite(end)) timer = schedule(refresh, Math.max(0, Math.min(end - now(), 2147483647)))
  windowTarget.addEventListener('focus', refresh)
  documentTarget.addEventListener('visibilitychange', refresh)
  return () => {
    cancel(timer)
    windowTarget.removeEventListener('focus', refresh)
    documentTarget.removeEventListener('visibilitychange', refresh)
  }
}
