import { courses } from '../data/courses.js'
import { tutors } from '../data/tutors.js'
import { filterOptions, universities } from '../data/filterOptions.js'
import { defaultTutorFilters } from './tutorFilters.js'
import { boundedSchoolName, hasLearnerSchool, unlistedSchoolId } from './schoolSelection.js'

export const pagePaths = { forgotPassword: '/forgot-password', resetPassword: '/reset-password', settings: '/account-settings', home: '/', tutoring: '/tutoring', assistant: '/assistant', tutors: '/tutors', browse: '/courses', sessions: '/sessions', mySessions: '/my-sessions', myBookings: '/my-bookings', availableSessions: '/available-sessions', createSession: '/create-session', teach: '/become-a-tutor', signin: '/sign-in', register: '/create-account', verify: '/verify-student-email', student: '/student-status' }
export const defaultNavigation = {
  activePage: 'tutors', profileId: '', profileSection: 'profile',
  searchInput: '', selectedCourseId: '', selectedTutorId: '', filters: defaultTutorFilters,
  tutorSort: 'soonest', learnerSchoolId: '', learnerSchoolName: '', browseQuery: '', browseCategory: '',
  sessionsView: 'upcoming', showExamples: false, notFoundPath: '', signInReturnTo: '/tutors',
}
const courseIds = new Set(courses.map((course) => course.id))
const tutorIds = new Set(tutors.map((tutor) => tutor.id))
const schoolIds = new Set([...universities.map((school) => school.id), unlistedSchoolId])
const text = (value) => typeof value === 'string' ? value : ''
const choice = (value, options, fallback = '') => options.includes(value) ? value : fallback

export function safeSignInReturn(value) {
  if (typeof value !== 'string' || value.length > 4000 || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f]/.test(value)) return '/tutors'
  try {
    const url = new URL(value, 'http://local.invalid')
    if (url.origin !== 'http://local.invalid' || url.hash || !/^\/(?:tutors(?:\/[^/]+)?|courses|sessions|my-sessions|my-bookings|available-sessions|create-session|become-a-tutor|student-status|assistant|tutoring|account-settings)\/?$/.test(url.pathname)) return '/tutors'
    return url.pathname + url.search
  } catch { return '/tutors' }
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function normalizeNavigation(value = {}) {
  const filters = Object.fromEntries(Object.entries(defaultTutorFilters).map(([key]) => [key,
    key === 'date' ? text(value.filters?.date) : choice(value.filters?.[key], filterOptions[key].map((option) => option.value)),
  ]))
  if (filters.availability !== 'date') filters.date = ''
  else if (!validDate(filters.date)) { filters.availability = ''; filters.date = '' }
  const learnerSchoolId = schoolIds.has(value.learnerSchoolId) ? value.learnerSchoolId : ''
  const learnerSchoolName = learnerSchoolId === unlistedSchoolId ? boundedSchoolName(value.learnerSchoolName) : ''
  if (!hasLearnerSchool({ learnerSchoolId, learnerSchoolName })) filters.school = ''
  return {
    activePage: choice(value.activePage, [...Object.keys(pagePaths), 'not-found'], 'tutors'),
    profileId: text(value.profileId), profileSection: choice(value.profileSection, ['profile', 'sessions'], 'profile'),
    searchInput: text(value.searchInput), selectedCourseId: courseIds.has(value.selectedCourseId) ? value.selectedCourseId : '',
    selectedTutorId: tutorIds.has(value.selectedTutorId) ? value.selectedTutorId : '', filters,
    tutorSort: choice(value.tutorSort, ['soonest', 'rating', 'reviews'], 'soonest'), learnerSchoolId, learnerSchoolName,
    browseQuery: text(value.browseQuery), browseCategory: choice(value.browseCategory, ['college', 'skills']),
    sessionsView: choice(value.sessionsView, ['upcoming', 'pending', 'history'], 'upcoming'),
    showExamples: value.showExamples === true, notFoundPath: text(value.notFoundPath),
    signInReturnTo: ['signin', 'register', 'verify'].includes(value.activePage) ? safeSignInReturn(value.signInReturnTo) : '/tutors',
  }
}

export function parseNavigation(location, previous = defaultNavigation) {
  const url = new URL(typeof location === 'string' ? location : location.href, 'http://local.invalid')
  const params = url.searchParams
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const profileMatch = path.match(/^\/tutors\/([^/]+)$/)
  let profileId = ''
  try { profileId = profileMatch ? decodeURIComponent(profileMatch[1]) : '' } catch { /* Malformed links use the missing-page screen. */ }
  const activePage = profileMatch && profileId ? (params.get('from') === 'sessions' ? 'sessions' : 'tutors')
    : path === '/' ? 'home' : Object.keys(pagePaths).find((key) => pagePaths[key] === path) || 'not-found'
  const next = { ...normalizeNavigation(previous), activePage, profileId, profileSection: params.get('section') || 'profile', notFoundPath: activePage === 'not-found' ? path : '' }
  if (['signin', 'register', 'verify'].includes(activePage)) {
    next.signInReturnTo = navigationHref(parseNavigation(safeSignInReturn(params.get('next'))))
  } else if (activePage === 'tutors') {
    Object.assign(next, {
      searchInput: params.get('q') || '', selectedCourseId: params.get('course') || '', selectedTutorId: params.get('person') || '',
      tutorSort: params.get('sort') || 'soonest', learnerSchoolId: params.get('schoolId') || '', learnerSchoolName: params.get('schoolName') || '',
      filters: Object.fromEntries(Object.keys(defaultTutorFilters).map((key) => [key, params.get(key) || ''])),
    })
  } else if (activePage === 'browse') {
    next.browseQuery = params.get('q') || ''; next.browseCategory = params.get('category') || ''
  } else if (activePage === 'sessions') {
    next.sessionsView = params.get('view') || 'upcoming'; next.showExamples = params.get('examples') === '1'
  }
  return normalizeNavigation(next)
}

export function navigationHref(value) {
  const state = normalizeNavigation(value)
  if (state.activePage === 'not-found') return state.notFoundPath || '/not-found'
  const params = new URLSearchParams()
  const add = (key, value) => { if (value) params.set(key, value) }
  let path = pagePaths[state.activePage]
  if (state.profileId) {
    path = `/tutors/${encodeURIComponent(state.profileId)}`
    if (state.activePage === 'sessions') add('from', 'sessions')
    if (state.profileSection === 'sessions') add('section', 'sessions')
  }
  if (['signin', 'register', 'verify'].includes(state.activePage)) {
    const destination = navigationHref(parseNavigation(state.signInReturnTo))
    if (destination !== '/tutors') add('next', destination)
  } else if (state.activePage === 'tutors') {
    add('q', state.searchInput); add('course', state.selectedCourseId); add('person', state.selectedTutorId)
    if (state.tutorSort !== 'soonest') add('sort', state.tutorSort)
    if (state.learnerSchoolId) add('schoolId', state.learnerSchoolId)
    if (state.learnerSchoolId === unlistedSchoolId) add('schoolName', state.learnerSchoolName)
    Object.entries(state.filters).forEach(([key, value]) => add(key, value))
  } else if (state.activePage === 'browse') {
    add('q', state.browseQuery); add('category', state.browseCategory)
  } else if (state.activePage === 'sessions') {
    if (state.sessionsView !== 'upcoming') add('view', state.sessionsView)
    if (state.showExamples) add('examples', '1')
  }
  const query = params.toString()
  return path + (query ? `?${query}` : '')
}

export function createNavigationId() {
  return globalThis.crypto?.randomUUID?.() || `nav-${Date.now()}-${Math.random().toString(36).slice(2)}`
}
