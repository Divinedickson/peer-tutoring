"""Add the curated starter list (not official WPU catalog data) without changing existing courses. See docs/wpu-course-catalog.md."""
import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models.functions import Replace, Upper, Trim
from django.db.models import Value

from tutoring.models import Course


COURSES = json.loads((Path(__file__).resolve().parents[2] / "data" / "wpu_courses.json").read_text())
UNIVERSITY_NAME = "William Paterson University"


class Command(BaseCommand):
    help = "Add shared starter courses; preserve all existing course data."

    @transaction.atomic
    def handle(self, *args, **options):
        # Treat an existing spaced code as the same course, too.
        existing = set(Course.objects.filter(university__isnull=True).annotate(
            canonical=Replace(Upper(Trim("code")), Value(" "), Value(""))
        ).values_list("canonical", flat=True))
        created = skipped = 0
        for entry in COURSES:
            if entry["code"] in existing:
                skipped += 1
                self.stdout.write(f"Skipped {entry['code']} (preserved existing record)")
                continue
            course = Course(**entry)
            course.full_clean()
            course, added = Course.objects.get_or_create(code=entry["code"], university=None, defaults={"title": entry["title"]})
            if not added:
                skipped += 1
                continue
            existing.add(entry["code"])
            created += 1
            self.stdout.write(f"Added {course.code}: {course.title}")
        self.stdout.write(self.style.SUCCESS(f"Created {created}; skipped {skipped}."))
