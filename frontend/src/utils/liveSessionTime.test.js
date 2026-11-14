import test from 'node:test'
import assert from 'node:assert/strict'
import { formatLiveSessionTime } from './liveSessionTime.js'
import { navigationHref, parseNavigation, safeSignInReturn } from './navigation.js'

test('server timestamps display browser-local dates and both endpoints across midnight', () => {
  assert.equal(formatLiveSessionTime('2027-01-05T04:30:00Z', 'America/New_York'), 'Jan 4, 2027, 11:30 PM')
  assert.equal(formatLiveSessionTime('2027-01-05T05:30:00Z', 'America/New_York'), 'Jan 5, 2027, 12:30 AM')
  assert.equal(formatLiveSessionTime('2027-07-04T14:00:00Z', 'America/New_York'), 'Jul 4, 2027, 10:00 AM')
})

test('live session navigation is separate from previews and survives sign-in return', () => {
  assert.equal(parseNavigation('/available-sessions').activePage, 'availableSessions')
  assert.equal(navigationHref(parseNavigation('/available-sessions?examples=1&session=sample')), '/available-sessions')
  assert.equal(safeSignInReturn('/available-sessions'), '/available-sessions')
  assert.equal(parseNavigation('/sign-in?next=%2Favailable-sessions').signInReturnTo, '/available-sessions')
  assert.equal(parseNavigation('/sessions').activePage, 'sessions')
})
