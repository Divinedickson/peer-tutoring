// Decorative artwork only. Course identity and display text always come from Django.
// Reuse the original Courses page's six-panel subjects.webp (commit 84b38fe).
const sharedArtwork = { CS101: 1, CS201: 4, CS210: 3 }
const universityArtwork = {
  'william paterson university': { CS101: 1, CS201: 4, CS210: 3 },
}
const subjectArtwork = { MATH: 0, CS: 1, BIO: 2, CHEM: 2, PHYS: 5, ACCT: 0, ECON: 0 }

export function courseArtworkIndex(course) {
  const university = (course.university_name || '').trim().toLowerCase()
  const code = (course.code || '').replace(/\s+/g, '').toUpperCase()
  const subject = code.match(/^[A-Z]+/)?.[0]
  // Books and a study notebook provide a general academic fallback.
  return (course.university === null ? sharedArtwork[code] : universityArtwork[university]?.[code]) ?? subjectArtwork[subject] ?? 0
}

export function courseArtworkPosition(course) {
  const index = courseArtworkIndex(course)
  return `${(index % 3) * 50}% ${index < 3 ? 20 : 80}%`
}
