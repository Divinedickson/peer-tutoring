// Find a Tutor shows the selected time zone once above the cards.
export function formatDiscoverySessionRange(startIso, endIso, timeZone) {
  const start = new Date(startIso)
  const end = new Date(endIso)
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone })
  const time = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone })
  if (date.format(start) === date.format(end)) {
    return `${date.format(start)} · ${time.formatRange(start, end).replace(/\s*–\s*/g, '–')}`
  }
  return `${date.format(start)} · ${time.format(start)} – ${date.format(end)} · ${time.format(end)}`
}
