import { subscribeTutorApplicationsChanged } from './workspaceEvents.js'
import { tutoringApi } from './tutoringApi.js'

export const isTutoringPage = (page) => ['tutoring', 'createSession', 'mySessions'].includes(page)
export function workspaceLinks(signedIn, tutoring) {
  if (!signedIn) return [{ id: 'home', label: 'Home' }, { id: 'teach', label: 'Become a Tutor' }]
  return tutoring
    ? [{ id: 'createSession', label: 'Create Session' }, { id: 'tutoring', label: 'Upcoming sessions' }, { id: 'mySessions', label: 'My Sessions' }]
    : [{ id: 'tutors', label: 'Find a Tutor' }, { id: 'myBookings', label: 'My Bookings' }, { id: 'teach', label: 'Become a Tutor' }, { id: 'browse', label: 'Courses' }]
}

// Navigation hints only: the API enforces eligibility again on every action.
export function createWorkspaceAccess(userId, api = tutoringApi) {
  const initial = () => ({ phase: 'loading', approved: false, pending: 0, error: null })
  let state = initial(), active = false, controller
  const listeners = new Set()
  const update = (value) => { state = value; listeners.forEach((fn) => fn()) }
  async function refresh() {
    if (!active) return
    controller?.abort()
    controller = new AbortController()
    const current = controller
    update(initial())
    try {
      const { applications, courses } = await api.applicationForm(userId, current.signal)
      // applicationForm already includes shared courses and eligible school courses.
      const activeCourses = new Set(courses.map((course) => course.id))
      if (active && !current.signal.aborted) update({ phase: 'ready',
        approved: applications.some((row) => row.status === 'approved' && activeCourses.has(row.course)),
        pending: applications.filter((row) => row.status === 'pending').length, error: null })
    } catch (error) {
      if (active && !current.signal.aborted) update({ phase: 'error', approved: false, pending: 0, error })
    }
  }
  return { subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) }, getSnapshot: () => state,
    start: () => { active = true; return refresh() }, refresh,
    stop: () => { active = false; controller?.abort(); update(initial()) } }
}


export function showWorkspace(auth, page) {
  return auth.phase === 'authenticated' && Boolean(auth.user?.id)
    && !['home', 'signin', 'register', 'verify', 'forgotPassword', 'resetPassword'].includes(page)
}

export function watchWorkspaceAccess(access, userId, windowTarget = window, documentTarget = document) {
  const onReturn = () => { if (documentTarget.visibilityState !== 'hidden') access.refresh() }
  windowTarget.addEventListener('focus', onReturn)
  documentTarget.addEventListener('visibilitychange', onReturn)
  const unsubscribe = subscribeTutorApplicationsChanged((changedUserId) => {
    if (changedUserId === userId) access.refresh()
  })
  return () => {
    windowTarget.removeEventListener('focus', onReturn)
    documentTarget.removeEventListener('visibilitychange', onReturn)
    unsubscribe()
  }
}
