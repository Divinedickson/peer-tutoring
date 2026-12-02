// Separated from React so boundary scheduling and suspended-tab recovery can
// be exercised without wall-clock sleeps or changes to the machine clock.
export function watchSessionEnd(endAt, onTime, {
  now = () => Date.now(), schedule = setTimeout, cancel = clearTimeout,
  windowTarget = window, documentTarget = document,
  startAt,
} = {}) {
  let timer
  const boundaries = [Date.parse(startAt), Date.parse(endAt)].filter(Number.isFinite).sort((a, b) => a - b)
  function scheduleNext(current) {
    const next = boundaries.find((boundary) => boundary > current)
    if (next !== undefined) timer = schedule(refresh, Math.min(next - current, 2147483647))
  }
  function refresh() {
    cancel(timer)
    const current = now()
    onTime(current)
    scheduleNext(current)
  }
  scheduleNext(now())
  windowTarget.addEventListener('focus', refresh)
  documentTarget.addEventListener('visibilitychange', refresh)
  return () => {
    cancel(timer)
    windowTarget.removeEventListener('focus', refresh)
    documentTarget.removeEventListener('visibilitychange', refresh)
  }
}

export function watchMeetingHistory(records, refresh, options = {}) {
  const current = options.now?.() ?? Date.now()
  const nextStart = records.filter((record) => record.status === 'scheduled'
    || (record.status === 'confirmed' && record.session_status === 'scheduled'))
    .map((record) => Date.parse(record.start_at)).filter((start) => start > current)
    .sort((a, b) => a - b)[0]
  return watchSessionEnd(nextStart === undefined ? undefined : new Date(nextStart).toISOString(), () => {
    if ((options.documentTarget ?? document).visibilityState !== 'hidden') void refresh()
  }, options)
}
