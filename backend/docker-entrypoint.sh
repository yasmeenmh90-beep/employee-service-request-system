#!/bin/sh
# Apply database migrations before the API starts; optionally load demo data.
set -e
alembic upgrade head
if [ "${SEED_DEMO_DATA:-false}" = "true" ]; then
  python -m app.seed
fi
exec "$@"
