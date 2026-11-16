import { useState } from 'react'

export default function BookingRating({ booking, disabled, pending, onRate }) {
  const [rating, setRating] = useState(null)
  if (booking.rating != null) return <div className="live-tutor-session"><h3>Your rating</h3><p>Your rating: {booking.rating}/5 stars</p></div>
  if (!booking.can_rate) return null
  return <form className="live-tutor-session" onSubmit={(event) => { event.preventDefault(); if (rating && !disabled) onRate(rating) }}>
    <fieldset className="booking-rating-options" disabled={disabled}>
      <legend>Rate this session</legend>
      <p>Choose 1–5 stars. Your rating cannot be changed after submission.</p>
      <div className="booking-rating-stars">{[1, 2, 3, 4, 5].map((value) => <label key={value}>
        <input type="radio" name={`booking-${booking.id}-rating`} value={value} required checked={rating === value} onChange={() => setRating(value)} aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`} />
        <span aria-hidden="true">{value} ★</span>
      </label>)}</div>
      <button className="application-primary" type="submit" disabled={disabled || rating === null}>{pending ? 'Saving rating...' : 'Submit rating'}</button>
    </fieldset>
  </form>
}
