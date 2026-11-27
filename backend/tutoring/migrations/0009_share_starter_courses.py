from django.db import migrations

# Frozen seed identity: never import the mutable command data into a migration.
STARTERS = [('CS101', 'Introduction to Programming with Python'), ('CS201', 'Data Structures and Algorithms with Python'), ('CS210', 'Database Fundamentals'), ('CS220', 'Web Development'), ('MATH101', 'College Algebra'), ('MATH151', 'Calculus I'), ('MATH152', 'Calculus II'), ('MATH201', 'Linear Algebra'), ('MATH210', 'Introduction to Statistics'), ('BIO101', 'General Biology I'), ('BIO102', 'General Biology II'), ('BIO201', 'Cell Biology'), ('BIO210', 'Genetics'), ('CHEM101', 'General Chemistry I'), ('CHEM102', 'General Chemistry II'), ('PHYS101', 'Physics I'), ('PHYS102', 'Physics II'), ('ACCT101', 'Financial Accounting'), ('ECON101', 'Microeconomics'), ('ECON102', 'Macroeconomics')]


def share_starters(apps, schema_editor):
    Course = apps.get_model("tutoring", "Course")
    rows = Course.objects.using(schema_editor.connection.alias)
    for code, title in STARTERS:
        # Exact seed code/title and original university only; TEST101 and edited
        # or unrelated university courses are deliberately left untouched.
        target = rows.filter(university__name="William Paterson University", code=code, title=title)
        if target.exists() and rows.filter(university__isnull=True, code__iexact=code).exists():
            raise RuntimeError(f"Shared course {code} already exists; resolve the collision before migrating.")
        target.update(university=None)


class Migration(migrations.Migration):
    dependencies = [("tutoring", "0008_alter_course_university_and_more")]
    operations = [migrations.RunPython(share_starters, migrations.RunPython.noop)]
