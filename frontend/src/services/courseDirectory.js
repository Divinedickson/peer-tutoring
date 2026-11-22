import { tutoringApi } from './tutoringApi.js'

export function filterCourses(courses, query, university = '') {
  const search = query.trim().toLocaleLowerCase()
  return courses.filter((course) => (!university || String(course.university) === String(university))
    && `${course.code} ${course.title}`.toLocaleLowerCase().includes(search))
}

// Bound to one account. Stop/refresh abort old reads even if transport ignores abort.
export function createCourseDirectory(userId, api = tutoringApi) {
  const initial = () => ({ phase: 'loading', courses: [], error: null })
  let snapshot = initial(), active = false, controller
  const listeners = new Set()
  function update(next) { snapshot = next; listeners.forEach((listener) => listener()) }
  async function load() {
    controller?.abort()
    const current = new AbortController()
    controller = current
    update(initial())
    try {
      const courses = await api.courses(userId, current.signal)
      if (active && !current.signal.aborted) update({ phase: 'ready', courses, error: null })
    } catch (error) {
      if (active && !current.signal.aborted) update({ phase: 'error', courses: [], error })
    }
  }
  return {
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    getSnapshot: () => snapshot,
    start: () => { active = true; return load() },
    refresh: () => active ? load() : Promise.resolve(),
    stop: () => { active = false; controller?.abort(); update(initial()) },
  }
}
