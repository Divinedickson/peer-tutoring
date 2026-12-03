// datetime-local contains no offset. Interpret it in the browser's timezone,
// then send an explicit UTC instant to Django. Reject invalid/DST-skipped times.
export function localDateTimeToISO(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Enter a valid local date and time.')
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number)
  const date = new Date(year, month - 1, day, hour, minute)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
      || date.getHours() !== hour || date.getMinutes() !== minute) throw new Error('This local time does not exist. Choose another time.')
  return date.toISOString()
}

export function sessionPayload(values, courses) {
  const fields = {}
  const course = Number(values.course)
  if (!courses.some((item) => item.id === course)) fields.course = 'Choose one of your approved courses.'
  if (!values.topic.trim()) fields.topic = 'Enter a topic.'
  const times = {}
  for (const field of ['start_at', 'end_at']) {
    try { times[field] = localDateTimeToISO(values[field]) } catch (error) { fields[field] = error.message }
  }
  if (times.start_at && times.end_at) {
    const minutes = (Date.parse(times.end_at) - Date.parse(times.start_at)) / 60000
    if (minutes <= 0) fields.end_at = 'End time must be after the start time.'
    else if (minutes < 30 || minutes > 90) fields.end_at = 'Sessions must be 30–90 minutes long.'
  }
  if (Object.keys(fields).length) return { fields }
  return { payload: { course, topic: values.topic.trim(), description: values.description.trim(), ...times,
    meeting_url: values.meeting_url.trim(), session_type: values.session_type } }
}
