#!/usr/bin/env bash
set -euo pipefail
python -m pip install pipenv
pipenv sync --system
python manage.py collectstatic --noinput
