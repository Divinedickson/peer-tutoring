const timestamp = (value) => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))
const stars = (value) => Number.isInteger(value) && value >= 1 && value <= 5
const invalid = (message) => Object.assign(new Error(message), { code: 'contract' })

export function readRating(data, required = false) {
  const keys = ['rating', 'rated_at', 'can_rate']
  // Old responses must never enable a rating action during deployment.
  if (!required && keys.every((key) => !Object.hasOwn(data, key))) return {}
  const saved = stars(data.rating) && timestamp(data.rated_at) && data.can_rate === false
  const unrated = data.rating === null && data.rated_at === null && typeof data.can_rate === 'boolean'
  if (!saved && !unrated) throw invalid('Could not read your rating. Refresh booking history.')
  return Object.fromEntries(keys.map((key) => [key, data[key]]))
}

export function readTutorRating(data) {
  const { tutor_rating_average: average, tutor_rating_count: count } = data
  if (average === undefined && count === undefined) return {}
  if (!Number.isSafeInteger(count) || count < 0
      || (count === 0 ? average !== null : !Number.isFinite(average) || average < 1 || average > 5)) {
    throw invalid('Could not read tutor ratings. Refresh availability.')
  }
  return { tutor_rating_average: average, tutor_rating_count: count }
}
