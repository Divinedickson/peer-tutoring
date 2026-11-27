// Account-scoped invalidation: no credentials or application details are published.
const listeners = new Set()
export function notifyTutorApplicationsChanged(userId) { listeners.forEach((listener) => listener(userId)) }
export function subscribeTutorApplicationsChanged(listener) { listeners.add(listener); return () => listeners.delete(listener) }
