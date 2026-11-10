import { createPreviewRequest } from '../utils/bookingPreview.js'

// Opt-in examples demonstrate tutor responses. Submitting a preview request
// never accepts it automatically or contacts a tutor.
export function createExampleBookings(tutors, now = new Date()) {
  const examples = [
    { tutorId: 'maya', status: 'confirmed', days: 1, note: 'I would like to practice integration by parts.' },
    { tutorId: 'alex', status: 'declined', days: 2, note: 'Could we work through Python loops?' },
    { tutorId: 'sofia', status: 'completed', days: -2, note: 'Help understanding mole calculations.' },
    { tutorId: 'leah', status: 'cancelled', days: 3, note: '' },
  ]
  return examples.map((example) => {
    const tutor = tutors.find((item) => item.id === example.tutorId)
    const startsAt = new Date(now)
    startsAt.setDate(startsAt.getDate() + example.days)
    startsAt.setHours(15, 0, 0, 0)
    const session = { ...tutor.sessions[0], startsAt: startsAt.toISOString() }
    return {
      ...createPreviewRequest(tutor, session, example.note, { now, id: `example-${example.status}` }),
      status: example.status,
      example: true,
    }
  })
}