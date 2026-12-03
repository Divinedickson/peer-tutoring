import { tutoringApi, TutoringApiError } from './tutoringApi.js'
import { createCancellableHistory } from './cancellableHistory.js'
import { canCancelBooking } from '../utils/meetingLink.js'
import { notifyAvailabilityChanged } from './availabilityChanges.js'

export function createBookingHistory(userId, api = tutoringApi) {
  return createCancellableHistory({
    userId, recordsKey: 'bookings',
    read: (id, signal) => api.myBookings(id, signal),
    join: (id, bookingId, signal) => api.join(id, 'bookings', bookingId, signal),
    rateBooking: (id, bookingId, rating, signal) => api.rateBooking(id, bookingId, rating, signal),
    confirmAttendance: (id, bookingId, signal) => api.confirmAttendance(id, bookingId, signal),
    cancel: (id, bookingId, _reason, signal) => api.cancelBooking(id, bookingId, signal),
    onCancelled: notifyAvailabilityChanged,
    cancellationError: (booking) => canCancelBooking(booking) ? null
      : new TutoringApiError('validation', 'Only confirmed bookings before the session ends can be cancelled.'),
  })
}
