// Older history responses may omit attendance during deployment. In that case
// offer no action; never infer eligibility from the browser's clock.
export function readAttendance(data, required = false) {
  const keys = ['student_attendance_confirmed_at', 'tutor_attendance_confirmed_at', 'attendance_confirmed', 'can_confirm_attendance']
  if (!required && keys.every((key) => !Object.hasOwn(data, key))) return {}
  const timestamp = (value) => value === null || (typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)))
  if (!keys.slice(0, 2).every((key) => timestamp(data[key]))
      || typeof data.attendance_confirmed !== 'boolean' || typeof data.can_confirm_attendance !== 'boolean'
      || data.attendance_confirmed !== Boolean(data.student_attendance_confirmed_at && data.tutor_attendance_confirmed_at)) {
    throw Object.assign(new Error('Could not read attendance details. Refresh your history.'), { code: 'contract' })
  }
  return Object.fromEntries(keys.map((key) => [key, data[key]]))
}

export function readAttendees(data) {
  if (data === undefined) return undefined
  if (!Array.isArray(data) || data.some((row) => !Number.isSafeInteger(row?.id) || row.id <= 0
      || !Number.isSafeInteger(row.student) || row.student <= 0 || typeof row.student_name !== 'string'
      || !['confirmed', 'cancelled'].includes(row.status))) {
    throw Object.assign(new Error('Could not read the attendee list. Refresh your sessions.'), { code: 'contract' })
  }
  return data.map((row) => ({ id: row.id, student: row.student, student_name: row.student_name, status: row.status, ...readAttendance(row, true) }))
}
