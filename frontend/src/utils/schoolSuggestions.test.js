import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { schoolLocation, searchSchoolSuggestions } from './schoolSuggestions.js'

const schools = [
  { id: '1', name: 'William Paterson University', country: 'United States', state: 'New Jersey' },
  { id: '2', name: 'Western Pacific University', country: 'United States', state: 'California' },
  { id: '3', name: 'Université de Montréal', country: 'Canada', aliases: ['UdeM'] },
  { id: '4', name: 'William Paterson University', country: 'Other Country' },
]

test('search finds full names, abbreviations, accents and backend aliases', () => {
  assert.equal(searchSchoolSuggestions(schools, 'wpu').total, 3)
  assert(searchSchoolSuggestions(schools, 'wpu').items.some((school) => school.name === 'William Paterson University'))
  assert.equal(searchSchoolSuggestions(schools, 'montreal').total, 1)
  assert.equal(searchSchoolSuggestions(schools, 'udem').items[0].id, '3')
  assert.equal(searchSchoolSuggestions(schools, 'Paterson').total, 2)
})
test('same-name schools retain locations and only a small result set is shown', () => {
  const matches = searchSchoolSuggestions(schools, 'William Paterson', 1)
  assert.equal(matches.total, 2)
  assert.equal(matches.items.length, 1)
  assert.equal(schoolLocation(schools[0]), 'New Jersey, United States')
  assert.equal(searchSchoolSuggestions(schools, 'w', 2).needsQuery, true)
})
test('world preview has searchable names and locations but no approved email domains', () => {
  const rows = JSON.parse(readFileSync(new URL('../data/schoolsPreview.json', import.meta.url), 'utf8'))
  assert(rows.length > 10000)
  assert(rows.some(([name, country]) => name === 'William Paterson University' && country === 'United States'))
  assert(rows.every((row) => row.length === 3 && typeof row[0] === 'string' && typeof row[1] === 'string'))
  const preview = rows.map(([name, country, state], index) => ({ id: `preview-${index}`, name, country, state }))
  assert(searchSchoolSuggestions(preview, 'WPU').items.some((row) => row.name === 'William Paterson University'))
  assert.equal(searchSchoolSuggestions(preview, 'W').needsQuery, true)
})
