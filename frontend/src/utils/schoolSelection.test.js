import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreApplicationSchool } from './schoolSelection.js'

// These drafts predate the school selector and have no school ID.
test('existing application drafts retain listed and unlisted school names during migration', () => {
  assert.deepEqual(restoreApplicationSchool(undefined, ' william   paterson university '), { schoolId: 'wpu', school: 'William Paterson University' })
  assert.deepEqual(restoreApplicationSchool(undefined, 'Example Community College'), { schoolId: 'other', school: 'Example Community College' })
  assert.deepEqual(restoreApplicationSchool(undefined, ''), { schoolId: '', school: '' })
})

test('a restored listed choice uses its canonical school name instead of stale custom text', () => {
  assert.deepEqual(restoreApplicationSchool('rutgers', 'Old custom school'), { schoolId: 'rutgers', school: 'Rutgers University' })
  assert.deepEqual(restoreApplicationSchool('other', ''), { schoolId: 'other', school: '' })
})
