// Approval is attached to the course offering on a tutor profile. It does not
// come from a rating, a school affiliation, or a truthy approval string.
export function hasSubjectApproval(tutor, courseId = tutor?.courseId) {
  return tutor?.approved === true && Boolean(courseId) && tutor.courseId === courseId
}

export function hasTutorReviews(tutor) {
  return Number.isFinite(tutor?.rating) && tutor.rating >= 0 && tutor.rating <= 5
    && Number.isInteger(tutor?.reviewCount) && tutor.reviewCount > 0
}

export function getTutorReviewSummary(tutor) {
  if (tutor?.reviewCount === 0) return { hasReviews: false, label: 'No reviews yet' }
  if (!Number.isInteger(tutor?.reviewCount) || tutor.reviewCount < 0) {
    return { hasReviews: false, label: 'Reviews unavailable' }
  }
  const countLabel = `${tutor.reviewCount} ${tutor.reviewCount === 1 ? 'review' : 'reviews'}`
  if (!hasTutorReviews(tutor)) return { hasReviews: false, countLabel, label: `Rating unavailable · ${countLabel}` }
  const rating = tutor.rating.toFixed(1)
  return { hasReviews: true, rating, countLabel, label: `${rating} out of 5 · ${countLabel}` }
}

export const subjectApprovalRequiredMessage = 'This tutor is not approved for this subject. Session requests are unavailable until subject approval.'