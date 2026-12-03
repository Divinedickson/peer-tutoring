// Shared account-scoped orchestration for the two live history screens.
// Only a confirmed POST triggers the reload; displayed statuses never change
// optimistically. No cancelled/expired records are filtered out of history.
export function createCancellableHistory({ userId, recordsKey, read, cancel, cancellationError, confirmAttendance, rateBooking, join, onCancelled, attendanceRecords = (records) => records }) {
  const initial = () => ({ phase: 'loading', [recordsKey]: [], error: null,
    pendingCancellation: null, lastCancellation: null, pendingAttendance: null, lastAttendance: null,
    pendingRating: null, lastRating: null, pendingJoin: null })
  let snapshot = initial()
  let active = false, loading = null, submitting = null
  const listeners = new Set()
  const busy = () => snapshot.pendingCancellation !== null || snapshot.pendingAttendance !== null || snapshot.pendingRating !== null || snapshot.pendingJoin !== null
  function update(patch) {
    snapshot = { ...snapshot, ...patch }
    listeners.forEach((listener) => listener())
  }
  async function load() {
    loading?.abort()
    const controller = new AbortController()
    loading = controller
    update({ phase: 'loading', [recordsKey]: [], error: null })
    try {
      const records = await read(userId, controller.signal)
      if (active && !controller.signal.aborted) update({ phase: 'ready', [recordsKey]: records })
    } catch (error) {
      if (active && !controller.signal.aborted) update({ phase: 'error', [recordsKey]: [], error })
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    start: () => { active = true; return load() },
    refresh: () => active && !busy() ? load() : Promise.resolve(),
    stop: () => {
      active = false
      loading?.abort()
      submitting?.abort()
      update(initial())
    },
    join: async (id) => {
      if (!active || snapshot.phase !== 'ready' || busy() || !join || !snapshot[recordsKey].some((item) => item.id === id)) return false
      const controller = new AbortController()
      submitting = controller
      update({ pendingJoin: id, error: null })
      try {
        const url = await join(userId, id, controller.signal)
        if (!active || controller.signal.aborted) return false
        await load()
        return active && !controller.signal.aborted ? url : false
      } catch (error) {
        if (active && !controller.signal.aborted) update({ error })
        return false
      } finally {
        if (active && !controller.signal.aborted) update({ pendingJoin: null })
      }
    },
    cancel: async (id, reason) => {
      if (!active || snapshot.phase !== 'ready' || busy()) return false
      const record = snapshot[recordsKey].find((item) => item.id === id)
      if (!record) return false
      const invalid = cancellationError(record, reason)
      if (invalid) { update({ error: invalid }); return false }
      const controller = new AbortController()
      submitting = controller
      // Synchronous guard also blocks clicks before React rerenders.
      update({ pendingCancellation: id, error: null, lastCancellation: null })
      try {
        const result = await cancel(userId, id, reason, controller.signal)
        if (!active || controller.signal.aborted) return false
        update({ lastCancellation: result })
        onCancelled?.(userId)
        // Clear stale links while loading. A failed GET cannot undo success.
        await load()
        return true
      } catch (error) {
        if (active && !controller.signal.aborted) update({ error })
        return false
      } finally {
        if (active && !controller.signal.aborted) update({ pendingCancellation: null })
      }
    },
    rate: async (id, rating) => {
      if (!active || snapshot.phase !== 'ready' || busy()) return false
      const record = snapshot[recordsKey].find((item) => item.id === id)
      if (!record?.can_rate || !rateBooking || !Number.isInteger(rating) || rating < 1 || rating > 5) return false
      const controller = new AbortController()
      submitting = controller
      update({ pendingRating: id, lastRating: null, error: null })
      try {
        const result = await rateBooking(userId, id, rating, controller.signal)
        if (!active || controller.signal.aborted) return false
        update({ lastRating: result })
        await load()
        return true
      } catch (error) {
        if (active && !controller.signal.aborted) update({ error })
        return false
      } finally {
        if (active && !controller.signal.aborted) update({ pendingRating: null })
      }
    },
    confirmAttendance: async (id) => {
      if (!active || snapshot.phase !== 'ready' || busy()) return false
      const record = attendanceRecords(snapshot[recordsKey]).find((item) => item.id === id)
      if (!record?.can_confirm_attendance || !confirmAttendance) return false
      const controller = new AbortController()
      submitting = controller
      update({ pendingAttendance: id, lastAttendance: null, error: null })
      try {
        const result = await confirmAttendance(userId, id, controller.signal)
        if (!active || controller.signal.aborted) return false
        update({ lastAttendance: result })
        await load()
        return true
      } catch (error) {
        if (active && !controller.signal.aborted) update({ error })
        return false
      } finally {
        if (active && !controller.signal.aborted) update({ pendingAttendance: null })
      }
    },
  }
}
