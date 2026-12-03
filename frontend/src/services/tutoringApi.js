import { notifyTutorApplicationsChanged } from './workspaceEvents.js'
import { authClient } from './authClient.js'
import { readAttendance, readAttendees } from './attendance.js'
import { readJoinClicks } from './joinClicks.js'
import { readRating, readTutorRating } from './ratings.js'
import { usableMeetingUrl, studentMeetingUrl } from '../utils/meetingLink.js'

export class TutoringApiError extends Error {
  constructor(code, message, fields = {}) {
    super(message)
    this.code = code
    this.fields = fields
  }
}

const inputFields = ['course', 'topic', 'description', 'start_at', 'end_at', 'meeting_url', 'session_type', 'session', 'reason', 'grade', 'supporting_explanation', 'rating']
const messageOf = (value) => (Array.isArray(value) ? value : [value])
  .filter((item) => typeof item === 'string').join(' ').slice(0, 600)

function readSeats({ capacity, confirmed_seats, session_type }) {
  // Older API responses may omit counts; never invent a remaining-seat count.
  if (confirmed_seats === undefined) return {}
  if (capacity !== (session_type === 'group' ? 4 : 1) || !Number.isInteger(confirmed_seats)
      || confirmed_seats < 0 || confirmed_seats > capacity) {
    throw new TutoringApiError('contract', 'Could not read session seat counts. Please refresh.')
  }
  return { capacity, confirmed_seats }
}

function readApplications(data) {
  if (!Array.isArray(data) || data.some((item) => !Number.isSafeInteger(item?.id) || item.id <= 0
      || !Number.isSafeInteger(item.course) || item.course <= 0
      || !['pending', 'approved', 'rejected'].includes(item.status)
      || !['B+', 'A-', 'A', 'A+'].includes(item.grade)
      || typeof item.supporting_explanation !== 'string'
      || typeof item.review_note !== 'string'
      || !['submitted_at', 'reviewed_at'].every((key) => (key === 'reviewed_at' && item[key] === null)
        || (typeof item[key] === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(item[key]) && Number.isFinite(Date.parse(item[key])))))) {
    throw new TutoringApiError('contract', 'Could not read the saved applications. Refresh applications before retrying.')
  }
  return data.map(({ id, course, grade, supporting_explanation, status, submitted_at, reviewed_at, review_note }) =>
    ({ id, course, grade, supporting_explanation, status, submitted_at, reviewed_at, review_note }))
}

export function createTutoringApi({ fetchImpl = (...args) => fetch(...args), auth = authClient, timeoutMs = 12000 } = {}) {
  async function request(path, userId, { body, signal, base = '/api/tutoring/', query } = {}) {
    const booking = path === 'bookings'
    const uncertain = path.endsWith('/join')
      ? 'Could not confirm meeting access. Refresh your history and select Join meeting again.'
      : path.endsWith('/rating')
      ? 'Could not confirm whether your rating was saved. Refresh booking history before retrying.'
      : path.endsWith('/confirm-attendance')
      ? 'Could not confirm whether attendance was saved. Refresh your history before retrying.'
      : path === 'applications'
      ? 'Could not confirm whether your application was saved. Refresh your applications before retrying. Your values are retained; the request will not be sent again automatically.'
      : path.endsWith('/cancel')
      ? 'Could not confirm the cancellation. Refresh your history to check its current status before retrying. The request will not be sent again automatically.'
      : booking
      ? 'Could not confirm whether your booking was saved. Open My Bookings and refresh before trying again.'
      : 'Could not confirm whether the session was saved. Your values are retained. Open My Sessions and refresh before trying again.'
    const controller = new AbortController()
    const abort = () => controller.abort()
    const checkAccount = () => {
      if (signal?.aborted) throw new TutoringApiError('aborted', 'Request cancelled.')
      if (auth.getSnapshot().user?.id !== userId) throw new TutoringApiError('signin', 'Your account changed. Please sign in and try again.')
    }
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, timeoutMs)
    try {
      checkAccount()
      const token = await auth.getAccessToken()
      // Refresh can restore a different account after another tab signs in.
      checkAccount()
      if (controller.signal.aborted) throw new TutoringApiError('unavailable', 'The request timed out. Please try again.')
      const response = await fetchImpl(`${base}${path}/${query ? `?${new URLSearchParams(query)}` : ''}`, {
        method: body === undefined ? 'GET' : 'POST', mode: 'same-origin', credentials: 'same-origin',
        cache: 'no-store', redirect: 'error', signal: controller.signal,
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      checkAccount()
      if (response.status === 401) throw new TutoringApiError('signin', 'Your sign-in has expired. Please sign in again.')
      let data
      try { data = await response.json() } catch { throw new TutoringApiError('unavailable', body === undefined ? 'Could not load your sessions. Refresh to try again.' : uncertain) }
      checkAccount()
      if (!response.ok) {
        if ([400, 403, 404].includes(response.status)) {
          const fields = Object.fromEntries(inputFields.flatMap((key) => {
            const message = messageOf(data?.[key])
            return message ? [[key, message]] : []
          }))
          throw new TutoringApiError(response.status === 403 ? 'permission' : response.status === 404 ? 'notfound' : 'validation',
            messageOf(data?.detail) || messageOf(data?.non_field_errors) || 'Check the highlighted fields and your current tutoring eligibility.', fields)
        }
        throw new TutoringApiError('unavailable', body === undefined ? 'The tutoring service is unavailable. Please try again later.' : uncertain)
      }
      return data
    } catch (error) {
      if (signal?.aborted) throw new TutoringApiError('aborted', 'Request cancelled.')
      if (error instanceof TutoringApiError) throw error
      if (error.code === 'expired') throw new TutoringApiError('signin', 'Your sign-in has expired. Please sign in again.')
      throw new TutoringApiError('unavailable', body === undefined
        ? 'Could not load tutoring data. Please try again.'
        : uncertain)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }
  return {
    courses: async (userId, signal) => {
      const data = await request('courses', userId, { signal })
      if (!Array.isArray(data) || data.some((course) => !Number.isSafeInteger(course?.id) || course.id <= 0
          || (course.university !== null && (!Number.isSafeInteger(course.university) || course.university <= 0))
          || !['code', 'title'].every((key) => typeof course[key] === 'string' && course[key].trim())
          || (course.university_name !== null && typeof course.university_name !== 'string'))) {
        throw new TutoringApiError('contract', 'Could not read the course directory. Please refresh courses.')
      }
      return data.map(({ id, university, university_name, code, title }) => ({ id, university, university_name, code, title }))
    },
    join: async (userId, kind, id, signal) => {
      if (!['bookings', 'sessions'].includes(kind) || !Number.isSafeInteger(id) || id <= 0) throw new TutoringApiError('validation', 'Choose a valid session.')
      const data = await request(`${kind}/${id}/join`, userId, { body: {}, signal })
      if (!usableMeetingUrl(data?.meeting_url) || typeof data.join_clicked_at !== 'string'
          || !/(?:Z|[+-]\d{2}:\d{2})$/.test(data.join_clicked_at) || !Number.isFinite(Date.parse(data.join_clicked_at))) {
        throw new TutoringApiError('contract', 'Could not confirm meeting access. Refresh your history and try again.')
      }
      return data.meeting_url
    },
    rateBooking: async (userId, bookingId, rating, signal) => {
      if (!Number.isSafeInteger(bookingId) || bookingId <= 0 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new TutoringApiError('validation', 'Choose a booking and a star rating from 1 to 5.')
      }
      const data = await request(`bookings/${bookingId}/rating`, userId, { body: { rating }, signal })
      const saved = readRating(data, true)
      if (data.id !== bookingId || saved.rating !== rating || saved.can_rate) {
        throw new TutoringApiError('contract', 'Could not confirm the saved rating. Refresh booking history.')
      }
      return { id: data.id, ...saved }
    },
    confirmAttendance: async (userId, bookingId, signal) => {
      if (!Number.isSafeInteger(bookingId) || bookingId <= 0) throw new TutoringApiError('validation', 'Choose a valid booking.')
      const data = await request(`bookings/${bookingId}/confirm-attendance`, userId, { body: {}, signal })
      const attendance = readAttendance(data, true)
      if (data.id !== bookingId || attendance.can_confirm_attendance
          || !(attendance.student_attendance_confirmed_at || attendance.tutor_attendance_confirmed_at)) {
        throw new TutoringApiError('contract', 'Could not confirm saved attendance. Refresh your history.')
      }
      return { id: data.id, ...attendance }
    },
    applicationForm: async (userId, signal) => {
      // The applications GET is the authoritative eligibility check. Membership
      // supplies the university ID; no preview/profile-derived ID is trusted.
      const [membership, data] = await Promise.all([
        request('membership', userId, { signal, base: '/api/universities/' }),
        request('applications', userId, { signal }),
      ])
      if (!Number.isSafeInteger(membership?.university) || membership.university <= 0) throw new TutoringApiError('contract', 'Could not read your saved university. Check your student school details.')
      const applications = readApplications(data)
      const courses = await request('courses', userId, { signal, query: { university: membership.university } })
      if (!Array.isArray(courses) || courses.some((course) => !Number.isSafeInteger(course?.id) || course.id <= 0
          || (course.university !== null && !Number.isSafeInteger(course.university)) || !['code', 'title'].every((key) => typeof course[key] === 'string'))) {
        throw new TutoringApiError('contract', 'Could not read your university courses. Please refresh applications.')
      }
      return { university: membership.university, applications,
        courses: courses.filter((course) => course.university === null || course.university === membership.university)
          .map(({ id, university, university_name, code, title }) => ({ id, university, university_name, code, title })) }
    },
    applyToCourse: async (userId, payload, signal) => {
      const { course, grade, supporting_explanation } = payload
      if (!Number.isSafeInteger(course) || course <= 0 || !['B+', 'A-', 'A', 'A+'].includes(grade)
          || typeof supporting_explanation !== 'string' || !supporting_explanation.trim()) {
        throw new TutoringApiError('validation', 'Choose a course, an eligible grade, and a supporting explanation.')
      }
      const data = await request('applications', userId, { body: { course, grade, supporting_explanation: supporting_explanation.trim() }, signal })
      const [application] = readApplications([data])
      if (application.course !== course || application.status !== 'pending') throw new TutoringApiError('contract', 'Could not confirm the saved application. Refresh applications before retrying.')
      notifyTutorApplicationsChanged(userId)
      return application
    },
    cancelBooking: async (userId, bookingId, signal) => {
      if (!Number.isSafeInteger(bookingId) || bookingId <= 0) throw new TutoringApiError('validation', 'Choose a valid booking.')
      const data = await request(`bookings/${bookingId}/cancel`, userId, { body: {}, signal })
      if (data?.id !== bookingId || data.status !== 'cancelled') {
        throw new TutoringApiError('contract', 'Could not confirm the cancelled booking. Refresh your history before retrying.')
      }
      return { id: data.id, status: data.status }
    },
    cancelSession: async (userId, sessionId, reason, signal) => {
      if (!Number.isSafeInteger(sessionId) || sessionId <= 0) throw new TutoringApiError('validation', 'Choose a valid session.')
      if (typeof reason !== 'string' || !reason.trim()) throw new TutoringApiError('validation', 'Enter a reason for cancelling the session.', { reason: 'A nonblank reason is required.' })
      const data = await request(`sessions/${sessionId}/cancel`, userId, { body: { reason: reason.trim() }, signal })
      if (data?.id !== sessionId || data.status !== 'cancelled') {
        throw new TutoringApiError('contract', 'Could not confirm the cancelled session. Refresh your history before retrying.')
      }
      return { id: data.id, status: data.status }
    },
    mySessions: async (userId, signal) => {
      const data = await request('sessions/mine', userId, { signal })
      if (!Array.isArray(data) || data.some((session) => !Number.isSafeInteger(session?.id) || session.id <= 0
          || !['scheduled', 'expired', 'cancelled'].includes(session.status)
          || !['one_on_one', 'group'].includes(session.session_type)
          || !['course_code', 'course_title', 'topic'].every((key) => typeof session[key] === 'string')
          || !['start_at', 'end_at'].every((key) => typeof session[key] === 'string'
            && /(?:Z|[+-]\d{2}:\d{2})$/.test(session[key]) && Number.isFinite(Date.parse(session[key]))))) {
        throw new TutoringApiError('contract', 'Could not read your tutoring sessions. Please refresh your sessions.')
      }
      // Owner history includes past, expired and cancelled records. The status
      // is authoritative; do not apply browsing filters or derive expiry here.
      return data.map(({ id, course_code, course_title, topic, session_type, start_at, end_at, status, bookings, meeting_url, ...seats }) =>
        ({ id, course_code, course_title, topic, session_type, start_at, end_at, status, ...readSeats({ ...seats, session_type }),
          ...(usableMeetingUrl(meeting_url) ? { meeting_url } : {}),
          ...(bookings === undefined ? {} : { bookings: readAttendees(bookings) }) }))
    },
    myBookings: async (userId, signal) => {
      const data = await request('bookings/mine', userId, { signal })
      if (!Array.isArray(data) || data.some((booking) => !Number.isSafeInteger(booking?.id) || booking.id <= 0
          || !Number.isSafeInteger(booking.session) || booking.session <= 0
          || !['confirmed', 'cancelled'].includes(booking.status)
          || !['scheduled', 'cancelled'].includes(booking.session_status)
          || !['one_on_one', 'group'].includes(booking.session_type)
          || !['course_code', 'course_title', 'topic', 'tutor_name'].every((key) => typeof booking[key] === 'string')
          || !['start_at', 'end_at'].every((key) => typeof booking[key] === 'string'
            && /(?:Z|[+-]\d{2}:\d{2})$/.test(booking[key]) && Number.isFinite(Date.parse(booking[key]))))) {
        throw new TutoringApiError('contract', 'Could not read your booking history. Please refresh your bookings.')
      }
      // Preserve history, but fail closed for stale cancelled/ended links.
      // Django also withholds meeting_url at the scheduled end boundary.
      return data.map(({ id, session, status, session_status, course_code, course_title, topic, tutor_name, session_type, start_at, end_at, meeting_url, ...attendance }) => {
        const booking = { id, session, status, session_status, course_code, course_title, topic, tutor_name, session_type, start_at, end_at, ...readAttendance(attendance), ...readRating(attendance), ...readJoinClicks(attendance) }
        const allowedUrl = studentMeetingUrl({ ...booking, meeting_url })
        if (allowedUrl) booking.meeting_url = allowedUrl
        return booking
      })
    },
    sessions: async (userId, signal) => {
      const data = await request('sessions', userId, { signal })
      if (!Array.isArray(data) || data.some((session) => !Number.isSafeInteger(session?.id) || session.id <= 0
          || (session.university !== null && (!Number.isSafeInteger(session.university) || session.university <= 0))
          || !['tutor', 'course'].every((key) => Number.isSafeInteger(session[key]) && session[key] > 0)
          || !['one_on_one', 'group'].includes(session.session_type)
          || !['course_code', 'course_title', 'topic', 'tutor_name'].every((key) => typeof session[key] === 'string')
          || !['start_at', 'end_at'].every((key) => typeof session[key] === 'string'
            && /(?:Z|[+-]\d{2}:\d{2})$/.test(session[key]) && Number.isFinite(Date.parse(session[key]))))) {
        throw new TutoringApiError('contract', 'Could not read the available sessions. Please refresh availability.')
      }
      // Keep live cards limited to public fields; attendees/meeting URLs never
      // enter discovery state. Counts come from Django, not total capacity.
      return data.map(({ id, tutor, course, university, course_code, course_title, topic, tutor_name, university_name, start_at, end_at, session_type, ...ratings }) =>
        ({ id, tutor, course, university, course_code, course_title, topic, tutor_name, university_name, start_at, end_at, session_type, ...readSeats({ ...ratings, session_type }), ...readTutorRating(ratings) }))
    },
    bookSession: async (userId, sessionId, signal) => {
      if (!Number.isSafeInteger(sessionId) || sessionId <= 0) throw new TutoringApiError('validation', 'Choose a valid session.')
      const data = await request('bookings', userId, { body: { session: sessionId }, signal })
      if (!Number.isSafeInteger(data?.id) || data.id <= 0 || data.session !== sessionId || data.status !== 'confirmed') {
        throw new TutoringApiError('contract', 'Could not confirm your booking. Open My Bookings and refresh before trying again.')
      }
      // Booking history/meeting access are read separately from bookings/mine.
      const details = Object.fromEntries(['course_title', 'topic', 'start_at', 'end_at']
        .filter((key) => typeof data[key] === 'string').map((key) => [key, data[key]]))
      return { id: data.id, session: data.session, status: data.status, ...details }
    },
    approvedCourses: async (userId, signal) => {
      const [applications, courses] = await Promise.all([
        request('applications', userId, { signal }), request('courses', userId, { signal }),
      ])
      if (!Array.isArray(applications) || !Array.isArray(courses)) throw new TutoringApiError('contract', 'Could not read your approved courses.')
      const approved = new Set(applications.filter((item) => item.status === 'approved').map((item) => item.course))
      return courses.filter((course) => Number.isSafeInteger(course.id) && course.id > 0 && approved.has(course.id))
    },
    createSession: async (userId, payload, signal) => {
      const data = await request('sessions', userId, { body: payload, signal })
      if (!Number.isSafeInteger(data?.id) || data.id <= 0 || data.status !== 'scheduled') {
        throw new TutoringApiError('contract', 'Could not confirm your session. Open My Sessions and refresh before trying again.')
      }
      return data
    },
  }
}

export const tutoringApi = createTutoringApi()
