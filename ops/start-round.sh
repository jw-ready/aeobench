#!/bin/sh
# Starts the weekly round. Elmo asks each question again 168 hours after its last run; this
# starts every waiting question now, so one that slipped off Sunday (a retry after a failed
# run) comes back to it. A question counts as due 30 minutes before its week is up, so a
# round that finished within half an hour of the timer runs again a week later.
# A question parked for a later Sunday, after a round run by hand midweek, stays parked.
set -eu
cd "$(dirname "$0")/../deploy"
n=$(docker compose exec -T postgres psql -U postgres -d elmo -v ON_ERROR_STOP=1 -At -c \
  "WITH started AS (UPDATE pgboss.job SET start_after = now() WHERE name = 'process-prompt' AND state = 'created' AND start_after > now() AND start_after < now() + interval '1 day' RETURNING 1) SELECT count(*) FROM started")
echo "round started: $n questions"
