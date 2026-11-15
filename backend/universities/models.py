from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.validators import DomainNameValidator
from django.db import models
from django.db.models.functions import Lower


class University(models.Model):
    name = models.CharField(max_length=255, unique=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("name",)
        verbose_name_plural = "universities"

    def __str__(self):
        return self.name


class UniversityEmailDomain(models.Model):
    university = models.ForeignKey(University, on_delete=models.PROTECT, related_name="email_domains")
    domain = models.CharField(max_length=253, unique=True, validators=[DomainNameValidator()])
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("domain",)

    def normalize(self):
        self.domain = self.domain.strip().lower()

    def clean_fields(self, exclude=None):
        self.normalize()
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        self.normalize()
        if "@" in self.domain or any(char.isspace() for char in self.domain):
            raise ValidationError({"domain": "Enter a domain without @ or whitespace."})

    def save(self, *args, **kwargs):
        self.normalize()
        # Validate syntax on ordinary saves as well as admin/full_clean.
        self._meta.get_field("domain").clean(self.domain, self)
        self.clean()
        return super().save(*args, **kwargs)

    def __str__(self):
        return self.domain


class UniversityMembership(models.Model):
    class StudentYear(models.TextChoices):
        FIRST = "first-year", "First year"
        SOPHOMORE = "sophomore", "Second year"
        JUNIOR = "junior", "Third year"
        SENIOR = "senior", "Fourth year or above"
        GRADUATE = "graduate", "Graduate student"
        OTHER = "other", "Another current-student year"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                                related_name="university_membership")
    university = models.ForeignKey(University, on_delete=models.PROTECT, related_name="memberships")
    university_email = models.EmailField(max_length=254)
    email_verified = models.BooleanField(default=False)
    student_year = models.CharField(max_length=16, choices=StudentYear.choices, blank=True, default="")
    verified_at = models.DateTimeField(null=True, blank=True)
    current_student_confirmed = models.BooleanField(default=False)
    age_18_or_older_confirmed = models.BooleanField(default=False)
    eligibility_confirmed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower("university_email"), name="unique_university_email_ci"),
        ]

    def normalize(self):
        self.university_email = get_user_model().objects.normalize_email(self.university_email)

    def clean_fields(self, exclude=None):
        self.normalize()
        super().clean_fields(exclude=exclude)

    def clean(self):
        super().clean()
        self.normalize()
        domain = self.university_email.rsplit("@", 1)[-1]
        if self.university_id and not UniversityEmailDomain.objects.filter(
            university_id=self.university_id, university__is_active=True,
            domain=domain, is_active=True,
        ).exists():
            raise ValidationError("Use an approved active domain of the selected active university.")

    def save(self, *args, **kwargs):
        self.normalize()
        return super().save(*args, **kwargs)

    def __str__(self):
        return self.university_email
