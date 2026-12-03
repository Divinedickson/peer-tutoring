export function readJoinClicks(data) {
  const keys = ['student_join_clicked_at', 'tutor_join_clicked_at', 'both_join_clicked']
  if (keys.every((key) => !Object.hasOwn(data, key))) return {}
  const timestamp = (value) => value === null || (typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)))
  if (!keys.slice(0, 2).every((key) => timestamp(data[key])) || typeof data.both_join_clicked !== 'boolean'
      || data.both_join_clicked !== Boolean(data.student_join_clicked_at && data.tutor_join_clicked_at)) {
    throw Object.assign(new Error('Could not read Join clicks. Refresh your history.'), { code: 'contract' })
  }
  return Object.fromEntries(keys.map((key) => [key, data[key]]))
}
