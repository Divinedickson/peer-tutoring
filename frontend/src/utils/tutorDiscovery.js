import { filterLabels } from '../data/filterOptions.js'
import { filterTutors, getFilterChips } from './tutorFilters.js'
import { matchesTutorQuery } from './tutorSearch.js'
import { hasSubjectApproval, hasTutorReviews } from './tutorTrust.js'

export const tutorSortOptions = [
  { value: 'soonest', label: 'Soonest available', description: 'Tutors with the earliest upcoming time matching your filters appear first. Tutors without an upcoming time appear last.' },
  { value: 'rating', label: 'Highest rated', description: 'Highest reviewed rating first, then number of reviews and next available time. Tutors without reviews appear last.' },
  { value: 'reviews', label: 'Most reviewed', description: 'Most reviews first, then rating and next available time. Tutors without reviews appear last.' },
]

export function matchTutorSearch(tutors, coursesById, { courseId = '', tutorId = '', query = '' } = {}) {
  return tutors.filter((tutor) => (!courseId || tutor.courseId === courseId)
    && (!tutorId || tutor.id === tutorId)
    && matchesTutorQuery(tutor, coursesById[tutor.courseId], query))
}

function reviewedRating(tutor) {
  return hasTutorReviews(tutor) ? tutor.rating : -1
}

function reviewCount(tutor) {
  return reviewedRating(tutor) >= 0 ? tutor.reviewCount : 0
}

export function sortTutors(tutors, sort = 'soonest', now = new Date()) {
  // Sort a copy: course data, search suggestions, and each tutor's sessions
  // retain their original order. Only currently bookable times participate.
  const nextTime = new Map(tutors.map((tutor) => [tutor.id, Math.min(...(hasSubjectApproval(tutor) ? tutor.sessions : [])
    .filter((session) => Number.isFinite(new Date(session.startsAt).getTime())
      && new Date(session.startsAt) > now && session.availableSeats > 0)
    .map((session) => new Date(session.startsAt).getTime()))]))
  const byTime = (a, b) => {
    const first = nextTime.get(a.id)
    const second = nextTime.get(b.id)
    return first === second ? 0 : first < second ? -1 : 1
  }
  const byRating = (a, b) => reviewedRating(b) - reviewedRating(a)
  const byReviews = (a, b) => reviewCount(b) - reviewCount(a)
  return [...tutors].sort((a, b) => {
    const order = sort === 'rating' ? byRating(a, b) || byReviews(a, b) || byTime(a, b)
      : sort === 'reviews' ? byReviews(a, b) || byRating(a, b) || byTime(a, b)
        : byTime(a, b)
    return order || a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en')
  })
}

// Prefer small scheduling adjustments before changing profile preferences.
// A suggested change always retains the selected course and search text.
const recoveryOrder = ['timeOfDay', 'duration', 'format', 'availability', 'minRating', 'year', 'level', 'language', 'school']
const recoveryLabels = {
  timeOfDay: 'Any time of day', duration: 'Any duration', format: 'Any session format',
  availability: 'Any day', minRating: 'Any tutor rating', year: 'Any tutor year',
  level: 'Any learning level', language: 'Any teaching language', school: 'Any school',
}

export function getTutorRecoveryOptions(tutors, filters, { context, coursesById, criteria, universities }) {
  const chips = getFilterChips(filters, { universities, learnerSchoolId: context.learnerSchoolId, learnerSchoolName: context.learnerSchoolName })
  return recoveryOrder.flatMap((key) => {
    if (!filters[key]) return []
    const nextFilters = { ...filters, [key]: '', ...(key === 'availability' ? { date: '' } : {}) }
    const matches = matchTutorSearch(filterTutors(tutors, nextFilters, context), coursesById, criteria)
    if (matches.length === 0) return []
    return [{
      key,
      label: recoveryLabels[key],
      removedLabel: chips.find((chip) => chip.key === key)?.label || filterLabels[key],
      count: matches.length,
    }]
  }).slice(0, 3)
}