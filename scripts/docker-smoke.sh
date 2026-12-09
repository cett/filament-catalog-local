#!/usr/bin/env bash
# Smoke test of the container image, run by .github/workflows/docker.yml (and by hand on a machine with Docker):
#
#   scripts/docker-smoke.sh [IMAGE]        (default image: filament-catalog:smoke)
#
# It starts the image with an EMPTY volume and checks, in this order:
#   1. the container becomes healthy (the HEALTHCHECK of the image), GET /api/health is 200 and GET / is 200;
#   2. the process is not root (uid 1000, the user "node"), and POST /api/quit is refused (403);
#   3. a profile saved into the database survives a restart of the container, and a NEW container on the same volume;
#      the database file is on the volume, and the app reads the profile back through its own export;
#   4. the host check (DNS rebinding guard): without FILAMENT_CATALOG_ALLOWED_HOSTS a foreign Host name is refused (403); with
#      the setting given at run time (`docker run -e`, the same image) the listed name is answered (200), a name that only
#      contains it is still refused, and a foreign name is still refused.
# The profile is written with a short Node command inside the container (the app's own database module, no server action): it is
# the smallest way to put a row into the volume without a browser. It proves the volume and the database file survive a restart,
# not the profile form.
# Exit code 0 when every check passed; 1 at the first that did not (with the end of the container log). Needs docker and curl.

set -euo pipefail

IMAGE="${1:-filament-catalog:smoke}"
NAME="filament-smoke-$$"
VOLUME="filament-smoke-data-$$"
PORT="${SMOKE_PORT:-3210}"
BASE="http://127.0.0.1:$PORT"
WAIT_SECONDS="${SMOKE_WAIT_SECONDS:-90}"
MARKER="Smoke Maker $$"

fail() {
  printf 'docker-smoke: FAILED: %s\n' "$*" >&2
  docker logs --tail 60 "$NAME" >&2 2>&1 || true
  exit 1
}
ok() { printf 'docker-smoke: ok: %s\n' "$*"; }

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

start_container() {
  # loopback only, like the compose example; the volume carries the data; extra arguments (-e NAME=value) go before the image
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:3000" -v "$VOLUME:/data" "$@" "$IMAGE" >/dev/null || fail "the container did not start"
}

wait_healthy() {
  local waited=0 status=unknown
  while [ "$waited" -lt "$WAIT_SECONDS" ]; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$NAME" 2>/dev/null || echo gone)"
    case "$status" in
      healthy) return 0 ;;
      none) fail "the image has no HEALTHCHECK" ;;
      gone) fail "the container is gone" ;;
    esac
    if [ "$(docker inspect --format '{{.State.Status}}' "$NAME")" = "exited" ]; then fail "the container exited"; fi
    sleep 2
    waited=$((waited + 2))
  done
  fail "not healthy after ${WAIT_SECONDS}s (status: $status)"
}

http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }

# The export is read into a variable first: "curl | grep -q" can end the pipe early, and with pipefail that is a false failure.
export_has_marker() {
  local body
  body="$(curl -s --max-time 10 "$BASE/api/export?format=json")" || return 1
  case "$body" in *"$MARKER"*) return 0 ;; *) return 1 ;; esac
}

docker volume create "$VOLUME" >/dev/null
start_container

# ---- 1. up, healthy, answering -------------------------------------------------------------------------------------------
wait_healthy
ok "the container is healthy (HEALTHCHECK)"
[ "$(http_code "$BASE/api/health")" = "200" ] || fail "GET /api/health is not 200"
[ "$(curl -s --max-time 10 "$BASE/api/health")" = '{"status":"ok","db":"ok"}' ] || fail "GET /api/health has an unexpected body"
[ "$(http_code "$BASE/")" = "200" ] || fail "GET / is not 200"
ok "GET /api/health and GET / answer 200 on an empty volume"

# The Host header is set by hand: curl sends it as given, so the app sees the name a browser or a reverse proxy would send.
# Without the setting only the three local names are accepted.
[ "$(http_code -H 'Host: evil.example' "$BASE/api/health")" = "403" ] || fail "a foreign Host (evil.example) is not refused with 403"
[ "$(http_code -H 'Host: filament.home' "$BASE/api/health")" = "403" ] || fail "filament.home is answered although FILAMENT_CATALOG_ALLOWED_HOSTS is not set"
[ "$(http_code -H 'Host: localhost:3210' "$BASE/api/health")" = "200" ] || fail "the local name localhost is not answered"
ok "a foreign Host is refused (403) and the local names are answered while FILAMENT_CATALOG_ALLOWED_HOSTS is not set"

# ---- 2. not root, quit off ----------------------------------------------------------------------------------------------
uid="$(docker exec "$NAME" id -u)"
[ "$uid" = "1000" ] || fail "the process runs as uid $uid, not 1000"
[ "$(docker inspect --format '{{.Config.User}}' "$NAME")" = "node" ] || fail "the image does not set USER node"
ok "the process is not root (uid $uid)"
[ "$(http_code -X POST -H 'x-fc-quit: 1' "$BASE/api/quit")" = "403" ] || fail "POST /api/quit is not refused: FILAMENT_CATALOG_ALLOW_QUIT must stay unset"
ok "POST /api/quit is refused"

# ---- 3. the data survives ------------------------------------------------------------------------------------------------
docker exec -e MARKER="$MARKER" "$NAME" node -e "
const Database = require('better-sqlite3');
const db = new Database(process.env.DATABASE_URL.replace(/^file:/, ''));
db.prepare('INSERT INTO material_profiles (manufacturer, product_name, material_family) VALUES (?, ?, ?)').run(process.env.MARKER, 'Smoke Product', 'PLA');
db.close();
" || fail "could not write a profile into the database"
export_has_marker || fail "the profile written into the database is not in the export of the running app"
ok "a profile is in the database and the app sees it"

check_persisted() {
  docker exec "$NAME" test -s /data/filament-catalog.db -o -s /data/filament-catalog.db-wal || fail "no database file on the volume ($1)"
  export_has_marker || fail "the profile is gone ($1)"
  ok "the database file is on the volume and the profile is still there ($1)"
}

docker restart "$NAME" >/dev/null || fail "docker restart failed"
wait_healthy
check_persisted "after a restart of the container"

# a new container (what "docker compose up -d" does after a rebuild) on the same volume
docker rm -f "$NAME" >/dev/null
start_container
wait_healthy
check_persisted "in a new container on the same volume"

# ---- 4. FILAMENT_CATALOG_ALLOWED_HOSTS, given when the container starts (a run-time setting, not a build-time one)
docker rm -f "$NAME" >/dev/null
start_container -e FILAMENT_CATALOG_ALLOWED_HOSTS=filament.home
wait_healthy
[ "$(http_code -H 'Host: filament.home' "$BASE/api/health")" = "200" ] || fail "the listed Host filament.home is not answered (200)"
[ "$(http_code -H 'Host: FILAMENT.HOME:3210' "$BASE/api/health")" = "200" ] || fail "the listed Host in capitals with a port is not answered (200)"
[ "$(http_code -H 'Host: filament.home' "$BASE/")" = "200" ] || fail "GET / on the listed Host is not 200"
[ "$(http_code -H 'Host: evil.filament.home' "$BASE/api/health")" = "403" ] || fail "a name that only ends in the listed one is not refused"
[ "$(http_code -H 'Host: evil.example' "$BASE/api/health")" = "403" ] || fail "a foreign Host is not refused with the setting given"
[ "$(http_code -H 'Host: 127.0.0.1' "$BASE/api/health")" = "200" ] || fail "the local name 127.0.0.1 stopped being answered with the setting given"
ok "with FILAMENT_CATALOG_ALLOWED_HOSTS=filament.home given at run time the listed name is answered and the others are refused"

printf 'docker-smoke: all checks passed for %s\n' "$IMAGE"
