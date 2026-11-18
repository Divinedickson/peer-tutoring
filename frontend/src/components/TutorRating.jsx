export default function TutorRating({ average, count }) {
  if (count === undefined) return <p>Ratings unavailable. Refresh availability.</p>
  if (count === 0) return <p className="live-tutor-rating">No ratings yet.</p>
  return <p className="live-tutor-rating" aria-label={`${average.toFixed(1)} out of 5 stars, ${count} ${count === 1 ? 'rating' : 'ratings'}`}>
    <span className="rating-star" aria-hidden="true">★</span>
    <strong>{average.toFixed(1)}<span className="rating-scale">/5</span></strong>
    <span className="rating-count">({count} {count === 1 ? 'rating' : 'ratings'})</span>
  </p>
}
