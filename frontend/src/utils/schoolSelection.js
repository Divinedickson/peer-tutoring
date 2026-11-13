import { universities } from '../data/filterOptions.js'

export const unlistedSchoolId = 'other'
export const schoolNameLimit = 100

export function schoolSearchKey(value) {
  return typeof value === 'string' ? value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ') : ''
}

export function boundedSchoolName(value) {
  return typeof value === 'string' ? value.slice(0, schoolNameLimit) : ''
}

export function getSchoolName(id, customName = '', schools = universities) {
  return id === unlistedSchoolId ? boundedSchoolName(customName).trim() : schools.find((school) => school.id === id)?.name || ''
}

// Older application drafts stored only a school name. Keep those choices intact.
export function restoreApplicationSchool(id, name, schools = universities) {
  const listed = schools.find((school) => school.id === id)
  if (listed) return { schoolId: listed.id, school: listed.name }
  const school = boundedSchoolName(name)
  if (id === unlistedSchoolId) return { schoolId: id, school }
  const previous = schoolSearchKey(school) ? schools.find((item) => schoolSearchKey(item.name) === schoolSearchKey(school)) : null
  return { schoolId: previous?.id || (school.trim() ? unlistedSchoolId : ''), school: previous?.name || school }
}

export function hasLearnerSchool({ learnerSchoolId, learnerSchoolName }) {
  return Boolean(learnerSchoolId && (learnerSchoolId !== unlistedSchoolId || boundedSchoolName(learnerSchoolName).trim().length >= 2))
}

export function matchesLearnerSchool(tutor, context) {
  if (!hasLearnerSchool(context)) return false
  if (context.learnerSchoolId !== unlistedSchoolId) return tutor.universityId === context.learnerSchoolId
  // Typed names can only resolve to an exact catalog name. Unknown names must
  // never match independent tutors or every unlisted school via an empty ID.
  const selected = universities.find((school) => schoolSearchKey(school.name) === schoolSearchKey(context.learnerSchoolName))
  return Boolean(selected && tutor.universityId === selected.id)
}
