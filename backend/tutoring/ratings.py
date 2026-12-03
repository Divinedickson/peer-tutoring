from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, OuterRef, Subquery, Value
from django.db.models.functions import Coalesce
from django.utils import timezone

from .models import Booking, Course, TutoringSession
from .scheduling import lock_users
from .attendance import attendance_window_open


def rating_eligible(booking, now):
    return (booking.status == "confirmed" and booking.session.status != "cancelled"
            and attendance_window_open(booking, now) and booking.attendance_confirmed)


def submit_rating(user, booking_id, rating):
    if type(rating) is not int or not 1 <= rating <= 5:
        raise ValidationError("Choose a whole-number star rating from 1 to 5.")
    with transaction.atomic():
        snapshot = Booking.objects.select_related("session").get(pk=booking_id, student=user)
        # Match booking, attendance and cancellation: course, sorted users,
        # session, then booking. Revalidate after all locks are acquired.
        course = Course.objects.select_for_update().get(pk=snapshot.session.course_id)
        lock_users(snapshot.student_id, snapshot.session.tutor_id)
        session = TutoringSession.objects.select_for_update().get(pk=snapshot.session_id)
        booking = Booking.objects.select_for_update().get(pk=booking_id, student=user, session=session)
        if session.course_id != course.pk or session.tutor_id != snapshot.session.tutor_id:
            raise ValidationError("The booking changed. Refresh your history and try again.")
        booking.session = session
        now = timezone.now()
        if not rating_eligible(booking, now):
            raise ValidationError("Rate a confirmed booking after both participants confirm attendance.")
        if Booking.objects.filter(student=user, session=session, rating__isnull=False).exists():
            raise ValidationError("You have already rated this session.")
        booking.rating, booking.rated_at = rating, now
        try:
            with transaction.atomic():
                booking.save(update_fields=("rating", "rated_at", "updated_at"))
        except IntegrityError:
            raise ValidationError("You have already rated this session.") from None
        return booking


def with_tutor_ratings(sessions):
    # Correlated aggregate avoids multiplying the browse query's seat counts.
    # Ratings cover the tutor's whole history, not just currently bookable courses.
    ratings = Booking.objects.filter(
        session__tutor_id=OuterRef("tutor_id"), rating__isnull=False,
    ).order_by().values("session__tutor_id")
    return sessions.annotate(
        tutor_rating_average=Subquery(ratings.annotate(value=Avg("rating")).values("value")),
        tutor_rating_count=Coalesce(Subquery(ratings.annotate(value=Count("pk")).values("value")), Value(0)),
    )
