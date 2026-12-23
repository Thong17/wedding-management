#!/bin/sh
# Apply database migrations and collect the admin's static files, then start the API.
set -e

python manage.py migrate --noinput
python manage.py collectstatic --noinput --verbosity 0
python manage.py ensure_storage || true   # MinIO / S3 only: bucket + public read on avatars/ (never blocks startup)

# 3 workers suits a 1–2 GB droplet. Each has a few threads, so slow uploads (documents, gift batches, guests'
# photos of up to 25 MB on a venue's Wi-Fi) hold a thread, not the whole worker, and aren't cut off by the
# timeout (a threaded worker keeps telling gunicorn it is alive while a request runs).
exec gunicorn config.wsgi:application \
  --bind 0.0.0.0:8000 \
  --workers "${GUNICORN_WORKERS:-3}" \
  --worker-class gthread \
  --threads "${GUNICORN_THREADS:-4}" \
  --timeout 60 \
  --access-logfile - \
  --forwarded-allow-ips "*"
