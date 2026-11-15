export const studentYears = [
  { value: 'first-year', label: 'First year' }, { value: 'sophomore', label: 'Second year' },
  { value: 'junior', label: 'Third year' }, { value: 'senior', label: 'Fourth year or above' },
  { value: 'graduate', label: 'Graduate student' }, { value: 'other', label: 'Another current-student year' },
]

export function normalizeSchools(data) {
  const rows = Array.isArray(data) ? data : data?.results
  if (!Array.isArray(rows) || (!Array.isArray(data) && (data.next || data.previous || (Number.isInteger(data.count) && data.count !== rows.length)))) throw new Error('Complete school directory unavailable')
  const ids = new Set()
  return rows.filter((row) => Number.isSafeInteger(row?.id) && row.id > 0 && typeof row.name === 'string' && row.name.trim() && row.is_active !== false && !ids.has(row.id) && ids.add(row.id)).map((row) => ({
    id: String(row.id), name: row.name.trim(), domains: Array.isArray(row.email_domains) ? [...new Set(row.email_domains.filter((domain) => typeof domain === 'string' && /^[a-z0-9.-]+$/i.test(domain)).map((domain) => domain.toLowerCase()))] : [],
    ...(typeof row.country === 'string' && row.country.trim() ? { country: row.country.trim().slice(0, 80) } : {}),
    ...(typeof row.state === 'string' && row.state.trim() ? { state: row.state.trim().slice(0, 80) } : {}),
    ...(Array.isArray(row.aliases) ? { aliases: row.aliases.filter((alias) => typeof alias === 'string' && alias.trim()).map((alias) => alias.trim().slice(0, 80)).slice(0, 8) } : {}),
  })).sort((a, b) => a.name.localeCompare(b.name))
}

export function schoolEmailMatches(email, school) {
  if (!school || typeof email !== 'string') return false
  const normalized = email.trim().toLowerCase()
  const pieces = normalized.split('@')
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && pieces.length === 2 && school.domains.includes(pieces[1])
}

export function validateSchoolRequest(values) {
  const errors = {}
  if (typeof values.unlisted_name !== 'string' || values.unlisted_name.trim().length < 2) errors.unlisted_name = 'Enter the full name of your school.'
  if (typeof values.country !== 'string' || values.country.trim().length < 2) errors.country = 'Enter the country where your school is located.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = 'Enter an email address where we can contact you.'
  return errors
}

export function validateStudentAccount(values, schools, { preview = false } = {}) {
  const errors = {}
  if (!values.first_name.trim()) errors.first_name = 'Enter your first name.'
  if (!values.last_name.trim()) errors.last_name = 'Enter your last name.'
  const school = schools.find((item) => item.id === values.university)
  if (!school) errors.university = 'Choose your school from the list.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = 'Enter your school email address.'
  else if (school && !preview && !schoolEmailMatches(values.email, school)) errors.email = 'Use an email address issued by your selected school.'
  if (values.password.length < 8) errors.password = 'Create a password with at least 8 characters.'
  if (values.password_confirm !== values.password || !values.password_confirm) errors.password_confirm = 'Enter the same password again.'
  if (values.current_student_confirmed !== true) errors.current_student_confirmed = 'Confirm that you are currently enrolled as a student.'
  if (values.age_18_or_older_confirmed !== true) errors.age_18_or_older_confirmed = 'You must be 18 or older to create an account.'
  return errors
}

export function studentRegistrationPayload(values) {
  return { first_name: values.first_name.trim(), last_name: values.last_name.trim(), email: values.email.trim().toLowerCase(), password: values.password, password_confirm: values.password_confirm,
    university: Number(values.university), current_student_confirmed: values.current_student_confirmed === true, age_18_or_older_confirmed: values.age_18_or_older_confirmed === true,
    ...(studentYears.some((year) => year.value === values.student_year) ? { student_year: values.student_year } : {}),
  }
}

export function verifiedStudentMembership(data, schools) {
  const school = schools.find((item) => Number(item.id) === data?.university)
  const verified = Boolean(school && data.email_verified === true && data.current_student_confirmed === true && data.age_18_or_older_confirmed === true && schoolEmailMatches(data.university_email, school))
  return { verified, schoolId: school?.id || '', schoolName: school?.name || (typeof data?.university_name === 'string' ? data.university_name : ''),
    year: studentYears.some((year) => year.value === data?.student_year) ? data.student_year : '',
    email: typeof data?.university_email === 'string' ? data.university_email : '',
  }
}
