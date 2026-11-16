import { tutoringApi, TutoringApiError } from './tutoringApi.js'
import { createCancellableHistory } from './cancellableHistory.js'

export function createBookingHistory(userId, api = tutoringApi) {
  return createCancellableHistory({
    userId, recordsKey: 'bookings',
    read: (id, signal) => api.myBookings(id, signal),
    rateBooking: (id, bookingId, rating, signal) => api.rateBooking(id, bookingId, rating, signal),
    confirmAttendance: (id, bookingId, signal) => api.confirmAttendance(id, bookingId, signal),
    cancel: (id, bookingId, _reason, signal) => api.cancelBooking(id, bookingId, signal),
    cancellationError: (booking) => booking.status === 'confirmed' ? null
      : new TutoringApiError('validation', 'Only confirmed bookings can be cancelled.'),
  })
}
