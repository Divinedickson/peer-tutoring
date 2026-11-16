export default function TutorRating({ average, count }) {
  if (count === undefined) return <p>Ratings unavailable. Refresh availability.</p>
  return <p className="live-tutor-rating">{count === 0 ? 'No ratings yet.' : `${average.toFixed(1)}/5 stars · ${count} ${count === 1 ? 'rating' : 'ratings'}`}</p>
}
