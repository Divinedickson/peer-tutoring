import { tutoringApi } from './tutoringApi.js'

// Account-scoped, in-memory state. A separate instance is mounted per account.
// Keeping orchestration here makes duplicate-click and refresh races testable.
export function createSessionBrowser(userId, api = tutoringApi) {
  let snapshot = { phase: 'loading', sessions: [], loadError: null, bookingError: null,
    pendingSession: null, lastBooking: null, confirmed: {} }
  const listeners = new Set()
  let active = false
  let loading = null
  let submitting = null
  function update(patch) {
    snapshot = { ...snapshot, ...patch }
    listeners.forEach((listener) => listener())
  }
  async function load() {
    loading?.abort()
    const controller = new AbortController()
    loading = controller
    update({ phase: 'loading', sessions: [], loadError: null })
    try {
      const sessions = await api.sessions(userId, controller.signal)
      if (active && !controller.signal.aborted) update({ phase: 'ready', sessions })
    } catch (error) {
      if (active && !controller.signal.aborted) update({ phase: 'error', sessions: [], loadError: error })
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    start: () => { active = true; return load() },
    stop: () => {
      active = false
      loading?.abort()
      submitting?.abort()
      update({ phase: 'loading', sessions: [], loadError: null, bookingError: null,
        pendingSession: null, lastBooking: null, confirmed: {} })
    },
    refresh: () => active && snapshot.pendingSession === null ? load() : Promise.resolve(),
    book: async (sessionId) => {
      if (!active || snapshot.phase !== 'ready' || snapshot.pendingSession !== null || snapshot.confirmed[sessionId]
          || !snapshot.sessions.some((session) => session.id === sessionId)) return
      const controller = new AbortController()
      submitting = controller
      // Synchronous state change blocks a second click before React rerenders.
      update({ pendingSession: sessionId, bookingError: null })
      try {
        const booking = await api.bookSession(userId, sessionId, controller.signal)
        if (!active || controller.signal.aborted) return
        update({ lastBooking: booking, confirmed: { ...snapshot.confirmed, [sessionId]: booking.id } })
        // A failed refresh must not erase a successfully confirmed booking.
        await load()
      } catch (error) {
        if (active && !controller.signal.aborted) update({ bookingError: error })
      } finally {
        if (active && !controller.signal.aborted) update({ pendingSession: null })
      }
    },
  }
}
