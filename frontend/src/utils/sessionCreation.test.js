import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import process from 'node:process'
import { localDateTimeToISO, sessionPayload } from './sessionCreation.js'
import { navigationHref, parseNavigation, safeSignInReturn } from './navigation.js'

const values = { course: '12', topic: ' Review ', description: ' Details ', start_at: '2027-01-04T10:00', end_at: '2027-01-04T11:00', meeting_url: ' https://meet.google.com/format-only ', session_type: 'group' }

test('creation payload uses numeric approved course and only supported Django fields', () => {
  const { payload } = sessionPayload({ ...values, tutor: 99, status: 'cancelled' }, [{ id: 12 }])
  assert.deepEqual(Object.keys(payload).sort(), ['course', 'description', 'end_at', 'meeting_url', 'session_type', 'start_at', 'topic'])
  assert.equal(payload.course, 12)
  assert.equal(payload.topic, 'Review')
  assert.equal(payload.description, 'Details')
  assert.equal(payload.session_type, 'group')
  assert.ok(payload.start_at.endsWith('Z'))
  assert.equal(new Date(payload.end_at) - new Date(payload.start_at), 3600000)
  assert.equal(values.topic, ' Review ')
})

test('invalid course, blank topic and impossible dates are field errors', () => {
  const { fields } = sessionPayload({ ...values, topic: ' ', start_at: '2027-02-30T10:00', end_at: '' }, [])
  assert.deepEqual(Object.keys(fields).sort(), ['course', 'end_at', 'start_at', 'topic'])
  assert.throws(() => localDateTimeToISO('2027-01-04T10:00Z'))
})

test('browser-local New York winter/summer times become UTC and DST-skipped times fail', () => {
  const moduleUrl = new URL('./sessionCreation.js', import.meta.url).href
  const script = `import { localDateTimeToISO } from ${JSON.stringify(moduleUrl)};
    const result = [localDateTimeToISO('2027-01-04T10:00'), localDateTimeToISO('2027-07-04T10:00')];
    try { localDateTimeToISO('2027-03-14T02:30'); result.push('accepted'); } catch { result.push('rejected'); }
    console.log(JSON.stringify(result));`
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' })
  assert.equal(child.status, 0, child.stderr)
  assert.deepEqual(JSON.parse(child.stdout), ['2027-01-04T15:00:00.000Z', '2027-07-04T14:00:00.000Z', 'rejected'])
})

test('create session supports direct navigation and sign-in return without draft data in the URL', () => {
  assert.equal(parseNavigation('/create-session').activePage, 'createSession')
  assert.equal(navigationHref(parseNavigation('/create-session?topic=private')), '/create-session')
  assert.equal(safeSignInReturn('/create-session'), '/create-session')
  assert.equal(parseNavigation('/sign-in?next=%2Fcreate-session').signInReturnTo, '/create-session')
})
