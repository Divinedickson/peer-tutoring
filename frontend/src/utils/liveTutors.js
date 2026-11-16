// Group only the authenticated availability response. IDs, not names, identify
// tutors/courses; no preview profiles or inferred ratings enrich these results.
export function filterLiveSessions(sessions, query) {
  const term = query.trim().toLowerCase()
  if (!term) return sessions
  const matchingTutors = new Set(sessions.filter((session) => session.tutor_name.toLowerCase().includes(term)).map((session) => session.tutor))
  return sessions.filter((session) => matchingTutors.has(session.tutor)
    || session.course_title.toLowerCase().includes(term) || session.course_code.toLowerCase().includes(term))
}

export function groupSessionsByTutor(sessions) {
  const tutors = new Map()
  for (const session of sessions) {
    let tutor = tutors.get(session.tutor)
    if (!tutor) {
      tutor = { id: session.tutor, name: session.tutor_name, courses: [], sessions: [] }
      if (session.tutor_rating_count !== undefined) {
        tutor.ratingAverage = session.tutor_rating_average
        tutor.ratingCount = session.tutor_rating_count
      }
      tutors.set(tutor.id, tutor)
    }
    if (!tutor.courses.some((course) => course.id === session.course)) {
      tutor.courses.push({ id: session.course, code: session.course_code, title: session.course_title, university: session.university_name })
    }
    tutor.sessions.push(session)
  }
  for (const tutor of tutors.values()) {
    tutor.sessions.sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at) || a.id - b.id)
  }
  return [...tutors.values()].sort((a, b) => Date.parse(a.sessions[0].start_at) - Date.parse(b.sessions[0].start_at) || a.id - b.id)
}
