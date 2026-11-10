import { schoolSearchKey } from './schoolSelection.js'

const comparison = (value) => schoolSearchKey(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')
const acronym = (value) => comparison(value).split(' ').filter(Boolean).map((word) => [...word][0]).join('')

export function schoolLocation(school) {
  return [school.state, school.country].filter(Boolean).join(', ')
}

export function searchSchoolSuggestions(schools, query, limit = 8) {
  const needle = comparison(query)
  const needsQuery = schools.length > limit && needle.length < 2
  if (needsQuery) return { items: [], total: 0, needsQuery: true }
  const terms = needle.split(' ').filter(Boolean)
  const matches = schools.flatMap((school) => {
    const name = comparison(school.name)
    const aliases = [...(school.aliases || []), acronym(school.name)].map(comparison).filter(Boolean)
    const location = comparison(schoolLocation(school))
    let score = 0
    if (!needle || name === needle) score = 0
    else if (name.startsWith(needle)) score = 1
    else if (aliases.includes(needle)) score = 2
    else if (aliases.some((alias) => alias.startsWith(needle))) score = 3
    else if (name.split(' ').some((word) => word.startsWith(needle))) score = 4
    else if (terms.every((term) => `${name} ${location} ${aliases.join(' ')}`.includes(term))) score = 5
    else if (name.includes(needle)) score = 6
    else if (aliases.some((alias) => alias.includes(needle))) score = 7
    else return []
    return [{ school, score }]
  })
  matches.sort((a, b) => a.score - b.score || a.school.name.localeCompare(b.school.name) || schoolLocation(a.school).localeCompare(schoolLocation(b.school)))
  return { items: matches.slice(0, limit).map(({ school }) => school), total: matches.length, needsQuery: false }
}
