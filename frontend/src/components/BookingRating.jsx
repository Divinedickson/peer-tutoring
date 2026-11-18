import { useState } from 'react'

function Star({ filled }) {
  return <svg className={filled ? 'rating-icon is-filled' : 'rating-icon'} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="m12 3 2.78 5.63L21 9.54l-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.93 1.06-6.2L3 9.54l6.22-.91Z" />
  </svg>
}

export function RatingStars({ name, value, onChange, disabled }) {
  return <div className="booking-rating-stars">{[1, 2, 3, 4, 5].map((star) => <label key={star} className={value === star ? 'is-selected' : ''}>
    <input type="radio" name={name} value={star} required disabled={disabled} checked={value === star}
      onChange={() => onChange(star)} aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`} />
    <Star filled={value !== null && star <= value} />
  </label>)}</div>
}

export default function BookingRating({ booking, disabled, pending, onRate }) {
  const [rating, setRating] = useState(null)
  if (booking.rating != null) return <p className="booking-rating-saved"><Star filled /><span>Your rating <strong>{booking.rating} out of 5</strong></span></p>
  if (!booking.can_rate) return null
  return <form className="live-tutor-session" onSubmit={(event) => { event.preventDefault(); if (rating && !disabled) onRate(rating) }}>
    <fieldset className="booking-rating-options" disabled={disabled}>
      <legend>Rate this session</legend>
      <RatingStars name={`booking-${booking.id}-rating`} value={rating} onChange={setRating} disabled={disabled} />
      <p className="booking-rating-selection" role="status">{rating === null ? 'Choose a star rating' : `${rating} out of 5`}</p>
      <p className="booking-rating-hint">Use Tab and arrow keys to choose. Your rating is final once submitted.</p>
      <button className="application-primary" type="submit" disabled={disabled || rating === null}>{pending ? 'Saving rating...' : 'Submit rating'}</button>
    </fieldset>
  </form>
}
