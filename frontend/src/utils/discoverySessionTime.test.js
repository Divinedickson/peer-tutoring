import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDiscoverySessionRange } from './discoverySessionTime.js'

const format = (start, end) => formatDiscoverySessionRange(start, end, 'America/New_York').replace(/\s+/g, ' ')

test('discovery combines a local date and time range without repeating the date or timezone', () => {
  assert.equal(format('2026-12-04T14:00:00Z', '2026-12-04T14:30:00Z'), 'Dec 4, 2026 · 9:00–9:30 AM')
  assert.equal(format('2026-12-04T16:30:00Z', '2026-12-04T17:30:00Z'), 'Dec 4, 2026 · 11:30 AM–12:30 PM')
})

test('discovery preserves both local dates when crossing midnight or a year boundary', () => {
  assert.equal(format('2026-12-05T04:30:00Z', '2026-12-05T05:30:00Z'), 'Dec 4, 2026 · 11:30 PM – Dec 5, 2026 · 12:30 AM')
  assert.equal(format('2027-01-01T04:30:00Z', '2027-01-01T05:30:00Z'), 'Dec 31, 2026 · 11:30 PM – Jan 1, 2027 · 12:30 AM')
  // Crossing a UTC date alone must not split a single local date.
  assert.equal(format('2026-12-05T00:00:00Z', '2026-12-05T01:00:00Z'), 'Dec 4, 2026 · 7:00–8:00 PM')
})
