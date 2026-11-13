import { filterLabels, filterOptions } from '../data/filterOptions.js'
import { hasSubjectApproval, hasTutorReviews } from './tutorTrust.js'
import { getSchoolName, matchesLearnerSchool } from './schoolSelection.js'

export const defaultTutorFilters = {
  availability: '', date: '', timeOfDay: '', format: '', level: '',
  duration: '', school: '', language: '', minRating: '', year: '',
}

export function localDateKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const part = (type) => parts.find((item) => item.type === type).value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function nextDateKey(dateKey) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function hasSessionFilters(filters) {
  return Boolean(filters.availability || filters.timeOfDay || filters.format || filters.duration)
}

export function sessionMatchesFilters(session, filters, { timeZone, now = new Date() }) {
  const startsAt = new Date(session.startsAt)
  if (!Number.isFinite(startsAt.getTime()) || startsAt < now || session.availableSeats <= 0) return false
  if (filters.format && session.format !== filters.format) return false
  if (filters.duration && session.duration !== Number(filters.duration)) return false

  if (filters.availability) {
    const today = localDateKey(now, timeZone)
    const selectedDate = filters.availability === 'today' ? today
      : filters.availability === 'tomorrow' ? nextDateKey(today) : filters.date
    if (!selectedDate || localDateKey(startsAt, timeZone) !== selectedDate) return false
  }

  if (filters.timeOfDay) {
    const hour = Number(new Intl.DateTimeFormat('en-US', {
      timeZone, hour: 'numeric', hourCycle: 'h23',
    }).format(startsAt))
    const period = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
    if (filters.timeOfDay !== period) return false
  }
  return true
}

export function filterTutors(tutors, filters, context) {
  const matches = []
  for (const tutor of tutors) {
    if (filters.level && !tutor.levels?.includes(filters.level)) continue
    if (filters.language && !tutor.languages?.includes(filters.language)) continue
    if (filters.year && tutor.academicYear !== filters.year) continue
    if (filters.school === 'my-school' && !matchesLearnerSchool(tutor, context)) continue
    if (filters.minRating && !(hasTutorReviews(tutor) && tutor.rating >= Number(filters.minRating))) continue

    // All scheduling criteria must be satisfied by the same bookable session.
    const sessions = hasSubjectApproval(tutor) ? tutor.sessions
      .filter((session) => sessionMatchesFilters(session, filters, context))
      .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)) : []
    if (hasSessionFilters(filters) && sessions.length === 0) continue
    matches.push({ ...tutor, sessions })
  }
  return matches
}

export function formatTutorSessions(tutors, { timeZone, now = new Date() }) {
  const today = localDateKey(now, timeZone)
  const tomorrow = nextDateKey(today)
  const dateFormatter = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' })
  const timeFormatter = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
  return tutors.map((tutor) => ({
    ...tutor,
    sessions: tutor.sessions.map((session) => {
      const startsAt = new Date(session.startsAt)
      const dayKey = localDateKey(startsAt, timeZone)
      return {
        ...session,
        day: dayKey === today ? 'Today' : dayKey === tomorrow ? 'Tomorrow' : dateFormatter.format(startsAt),
        time: timeFormatter.format(startsAt),
      }
    }),
  }))
}

export function getFilterChips(filters, { universities, learnerSchoolId, learnerSchoolName }) {
  return Object.entries(filterLabels).flatMap(([key, label]) => {
    const value = filters[key]
    if (!value) return []
    let description = filterOptions[key].find((option) => option.value === value)?.label
    if (key === 'availability' && value === 'date') {
      description = new Intl.DateTimeFormat('en-US', {
        timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
      }).format(new Date(`${filters.date}T12:00:00Z`))
    }
    if (key === 'school') description = getSchoolName(learnerSchoolId, learnerSchoolName, universities) || 'My school'
    return [{ key, label: `${label}: ${description}` }]
  })
}
