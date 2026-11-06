from rest_framework.throttling import ScopedRateThrottle


class UniversityVerificationThrottle(ScopedRateThrottle):
    # ScopedRateThrottle keys the configured cache by scope and authenticated ID.
    # Local per-process cache and non-atomic counters are not production abuse control.
    def get_rate(self):
        return {
            "university_verification_send": "3/hour",
            "university_verification_verify": "20/hour",
        }[self.scope]
