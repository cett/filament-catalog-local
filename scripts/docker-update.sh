#!/usr/bin/env bash
# Manual update of a Filament Catalog that runs in Docker (docs/en/3-operations.md, "Running in Docker").
#
#   scripts/docker-update.sh [--force]
#
# Run it by hand on the machine that runs the container, from the folder of the compose file. Steps, in this order:
#   1. git pull --ff-only in the clone of the repository; nothing new, no --force and the last run finished: "already up to
#      date", exit 0. (A run that did not finish, a failed build for example, is tried again: state in .docker-update.state.)
#   2. docker compose build, WHILE THE OLD CONTAINER KEEPS RUNNING. A failed build leaves the old container as it is.
#   3. docker compose stop, then a snapshot of the three database files (.db, -wal, -shm) in <data>/backups/pre-update-<time>/;
#      only the newest KEEP snapshots stay.
#   4. docker compose up -d.
#   5. Wait until the container is healthy (at most HEALTH_TIMEOUT seconds).
# It NEVER rolls back by itself: the migrations of the new version only go forward, so going back is a decision of yours
# (the snapshot and the way back are printed when the new version does not come up healthy).
#
# Settings (environment variables), all optional:
#   REPO_DIR        the clone of the repository (default: the parent folder of this script)
#   COMPOSE_DIR     the folder of compose.yaml / compose.yml / docker-compose.yml / docker-compose.yaml (default: the current folder)
#   DATA_DIR        the folder mounted as /data (default: $COMPOSE_DIR/data)
#   DB_FILE         the file name of the database in DATA_DIR (default: filament-catalog.db, the one of the image)
#   SERVICE         one service of the compose file (default: all of them; a compose file with one service needs none)
#   KEEP            how many snapshots to keep, a whole number of at least 1 (default: 5)
#   HEALTH_TIMEOUT  seconds to wait for a healthy container (default: 120)
#   HEALTH_INTERVAL seconds between two looks (default: 2)
# Exit codes: 0 updated or already up to date; 1 anything that went wrong; 2 wrong usage.
#
# No scheduling is installed by this script. Only bash, git and "docker compose" are needed.

set -euo pipefail

# A cron or timer run has nobody to type a password: let git fail instead of waiting for one.
export GIT_TERMINAL_PROMPT=0

say() { printf '%s\n' "$*"; }
err() { printf 'docker-update: %s\n' "$*" >&2; }
die() {
  err "$*"
  exit 1
}

FORCE=0
for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    -h | --help)
      sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      err "unknown argument: $arg (usage: docker-update.sh [--force])"
      exit 2
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="${REPO_DIR:-$(dirname "$SCRIPT_DIR")}"
COMPOSE_DIR="${COMPOSE_DIR:-$PWD}"
DATA_DIR="${DATA_DIR:-$COMPOSE_DIR/data}"
DB_FILE="${DB_FILE:-filament-catalog.db}"
SERVICE="${SERVICE:-}"
KEEP="${KEEP:-5}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
HEALTH_INTERVAL="${HEALTH_INTERVAL:-2}"

case "$KEEP" in '' | *[!0-9]*) die "KEEP must be a whole number of at least 1 (got: $KEEP)" ;; esac
[ "$KEEP" -ge 1 ] || die "KEEP must be a whole number of at least 1 (got: $KEEP)"
case "$HEALTH_TIMEOUT" in '' | *[!0-9]*) die "HEALTH_TIMEOUT must be a whole number of seconds (got: $HEALTH_TIMEOUT)" ;; esac
case "$HEALTH_INTERVAL" in '' | *[!0-9.]*) die "HEALTH_INTERVAL must be a number of seconds (got: $HEALTH_INTERVAL)" ;; esac
# the database file name is a name, never a path: it is joined to DATA_DIR and copied
case "$DB_FILE" in */* | '') die "DB_FILE must be a file name without a folder (got: $DB_FILE)" ;; esac

# Absolute paths from here on: the script changes into COMPOSE_DIR below.
[ -d "$COMPOSE_DIR" ] || die "COMPOSE_DIR is not a folder: $COMPOSE_DIR"
COMPOSE_DIR="$(cd "$COMPOSE_DIR" && pwd)"
case "$DATA_DIR" in /*) ;; *) DATA_DIR="$COMPOSE_DIR/$DATA_DIR" ;; esac # a relative DATA_DIR is relative to COMPOSE_DIR
REPO_DIR="$(cd "$REPO_DIR" 2>/dev/null && pwd)" || die "REPO_DIR is not a folder"
git -C "$REPO_DIR" rev-parse --git-dir >/dev/null 2>&1 || die "REPO_DIR is not a git clone: $REPO_DIR"

found_compose=""
for name in compose.yaml compose.yml docker-compose.yml docker-compose.yaml; do
  if [ -f "$COMPOSE_DIR/$name" ]; then
    found_compose="$name"
    break
  fi
done
[ -n "$found_compose" ] || die "no compose.yaml, compose.yml, docker-compose.yml or docker-compose.yaml in $COMPOSE_DIR (copy docker-compose.example.yml there)"

command -v docker >/dev/null 2>&1 || die "docker is not installed or not on the PATH"
docker compose version >/dev/null 2>&1 || die "the \"docker compose\" plugin is not available"

cd "$COMPOSE_DIR"
compose() { docker compose "$@"; }

# One update at a time (a scheduled run must not start while a manual one is waiting for the health check). mkdir is atomic.
LOCK="$COMPOSE_DIR/.docker-update.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  die "another update is running, or a stopped one left $LOCK behind: if none is running, remove that folder"
fi
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

# ---- 1. new code --------------------------------------------------------------------------------------------------------
old_head="$(git -C "$REPO_DIR" rev-parse HEAD)"
say "Pulling $REPO_DIR (fast-forward only) ..."
git -C "$REPO_DIR" pull --ff-only || die "git pull --ff-only failed: nothing was built or stopped"
new_head="$(git -C "$REPO_DIR" rev-parse HEAD)"

# A pull that brought nothing new means "up to date" only when the last run finished. A build that failed, or a version that did
# not come up healthy, leaves "started <commit>" in the state file, and then the clone already holds the new code although the
# container does not run it: the next run must try again instead of reporting that there is nothing to do.
STATE_FILE="$COMPOSE_DIR/.docker-update.state"
unfinished=0
if [ -f "$STATE_FILE" ] && [ "$(cut -d' ' -f1 "$STATE_FILE")" = "started" ]; then unfinished=1; fi

if [ "$old_head" = "$new_head" ] && [ "$FORCE" -eq 0 ] && [ "$unfinished" -eq 0 ]; then
  say "Already up to date ($(printf '%.9s' "$new_head")). Use --force to build anyway."
  exit 0
fi
if [ "$old_head" = "$new_head" ] && [ "$unfinished" -eq 1 ]; then
  say "Nothing new in git, but the last update did not finish: trying again."
fi
say "Code: $(printf '%.9s' "$old_head") -> $(printf '%.9s' "$new_head")"
printf 'started %s\n' "$new_head" >"$STATE_FILE" || die "cannot write $STATE_FILE"

# ---- 2. build while the old container runs -------------------------------------------------------------------------------
say "Building the image; the old container keeps running ..."
if ! compose build ${SERVICE:+"$SERVICE"}; then
  die "the build failed; the old container was not touched and keeps running"
fi

# ---- 3. stop and snapshot -----------------------------------------------------------------------------------------------
say "Stopping the container ..."
compose stop ${SERVICE:+"$SERVICE"} || die "docker compose stop failed; nothing else was changed"

# The database lives in three files: the changes of the last minutes can still be in the -wal file, so the .db alone is not a copy.
# A function, not a brace group: "return 1" hands the failure to the caller, which must put the old container back.
#
# The container can write into DATA_DIR (as uid 1000), and this script runs as you, maybe as root. So nothing inside DATA_DIR is
# trusted to be what its name says: a symbolic link in place of the backups folder or of a database file would make the copy read
# a file outside the data folder, or make the copy and the pruning write and delete outside it. Such a link stops the update
# (DATA_DIR itself may be a link: the container cannot replace it, it is the mount point).
take_snapshot() {
  if [ -L "$DATA_DIR/backups" ]; then
    err "$DATA_DIR/backups is a symbolic link: refusing to write snapshots through it"
    return 1
  fi
  for suffix in "" -wal -shm; do
    if [ -L "$DATA_DIR/$DB_FILE$suffix" ]; then
      err "$DATA_DIR/$DB_FILE$suffix is a symbolic link: refusing to copy it"
      return 1
    fi
  done
  mkdir -p "$1" || return 1
  for suffix in "" -wal -shm; do
    if [ -f "$DATA_DIR/$DB_FILE$suffix" ]; then
      if ! cp -pP "$DATA_DIR/$DB_FILE$suffix" "$1/"; then
        # a half copy must not pass for a snapshot later (the folder was made just above, by this call)
        rm -rf -- "${1:?}"
        return 1
      fi
    fi
  done
}

# Keep the newest KEEP snapshots. The names sort by time (C locale: the order must not depend on the language of the machine);
# only real folders named exactly as this script names them (pre-update-YYYYMMDD-HHMMSS, with an optional -N) in
# DATA_DIR/backups are ever looked at, so a file or a folder of your own in there is neither counted nor removed.
# A symbolic link is not a folder here: it is neither counted, followed nor removed.
prune_snapshots() {
  local names total excess name entry
  names=""
  for entry in "$DATA_DIR"/backups/pre-update-*; do
    if [ -d "$entry" ] && [ ! -L "$entry" ]; then names="$names$(basename "$entry")"$'\n'; fi
  done
  names="$(printf '%s' "$names" | LC_ALL=C grep -E '^pre-update-[0-9]{8}-[0-9]{6}(-[0-9]+)?$' | LC_ALL=C sort || true)"
  [ -n "$names" ] || return 0
  total="$(printf '%s\n' "$names" | wc -l | tr -d ' ')"
  excess=$((total - KEEP))
  [ "$excess" -gt 0 ] || return 0
  for name in $(printf '%s\n' "$names" | head -n "$excess"); do
    rm -rf -- "${DATA_DIR:?}/backups/$name"
    say "Removed the old snapshot $name"
  done
}

snapshot=""
if [ -f "$DATA_DIR/$DB_FILE" ] || [ -f "$DATA_DIR/$DB_FILE-wal" ] || [ -f "$DATA_DIR/$DB_FILE-shm" ]; then
  stamp="$(date +%Y%m%d-%H%M%S)"
  snapshot="$DATA_DIR/backups/pre-update-$stamp"
  n=0
  # two updates inside one second would share a name: add a counter (it sorts after the plain name)
  while [ -e "$snapshot" ]; do
    n=$((n + 1))
    snapshot="$DATA_DIR/backups/pre-update-$stamp-$n"
  done
  if ! take_snapshot "$snapshot"; then
    err "the snapshot failed ($snapshot): the new version is NOT started; starting the old container again"
    compose start ${SERVICE:+"$SERVICE"} || err "could not start the old container either: start it by hand"
    exit 1
  fi
  say "Snapshot: $snapshot"
  prune_snapshots
else
  say "No database file in $DATA_DIR yet: nothing to snapshot."
fi

# ---- 4. start the new version -------------------------------------------------------------------------------------------
say "Starting the new version ..."
compose up -d ${SERVICE:+"$SERVICE"} || die "docker compose up -d failed${snapshot:+ (snapshot: $snapshot)}; there is NO automatic rollback"

# ---- 5. wait for the health ---------------------------------------------------------------------------------------------
# On a failure: the reason, the end of the log, the snapshot and the way back, then a non-zero exit. Nothing is restored.
failure_help() {
  err "$1"
  err "Last lines of the log:"
  compose logs --tail 40 ${SERVICE:+"$SERVICE"} >&2 || true
  if [ -n "$snapshot" ]; then err "Snapshot of the database before the update: $snapshot"; fi
  err "There is NO automatic rollback: the migrations only go forward. To go back, stop the container, check out the older"
  err "commit, restore the database files from the snapshot into $DATA_DIR and build again. Decide that on purpose."
  exit 1
}

SECONDS=0
while :; do
  ids="$(compose ps -q ${SERVICE:+"$SERVICE"} 2>/dev/null || true)"
  [ -n "$ids" ] || failure_help "no container is running after up -d"

  all_healthy=1
  for id in $ids; do
    state="$(docker inspect --format '{{.State.Status}}' "$id" 2>/dev/null || echo unknown)"
    health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null || echo unknown)"
    case "$state" in
      exited | dead) failure_help "container $id is $state" ;;
    esac
    case "$health" in
      healthy) ;;
      none) failure_help "container $id has no health check, so its health cannot be confirmed" ;;
      *) all_healthy=0 ;;
    esac
  done

  if [ "$all_healthy" -eq 1 ]; then
    printf 'deployed %s\n' "$new_head" >"$STATE_FILE" || err "cannot write $STATE_FILE"
    say "Healthy after ${SECONDS}s. Update done: now at $(printf '%.9s' "$new_head")."
    exit 0
  fi
  if [ "$SECONDS" -ge "$HEALTH_TIMEOUT" ]; then
    failure_help "the container is not healthy after ${HEALTH_TIMEOUT}s"
  fi
  sleep "$HEALTH_INTERVAL"
done
