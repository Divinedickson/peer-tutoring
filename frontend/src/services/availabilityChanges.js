// No cached results or account data: mounted discovery views reload Django.
// Unmounted views fetch fresh availability on entry; tabs refresh on focus.
const listeners = new Set()
export function onAvailabilityChange(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function notifyAvailabilityChanged(userId) {
  listeners.forEach((listener) => listener(userId))
}
