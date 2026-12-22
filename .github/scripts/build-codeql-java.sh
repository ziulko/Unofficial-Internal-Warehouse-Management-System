#!/usr/bin/env bash
# Kompiluję świeży checkout backendu pod nadzorem CodeQL, bez tworzenia JAR-a.
# Przyjmuję katalog backendu jako bieżący katalog oraz RUNNER_TEMP z GitHub Actions.
# Ponawiam tylko błąd HTTP 429 zapisany jako ERROR przez Maven, do trzech prób kompilacji.
# Zwracam kod Mavena; błędów kompilacji ani trwałego limitu pobierania nie maskuję.
set -euo pipefail

log=$(mktemp "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/codeql-maven.XXXXXX")
trap 'rm -f -- "$log"' EXIT

for attempt in 1 2 3; do
  if mvn --batch-mode --no-transfer-progress -DskipTests compile 2>&1 | tee "$log"; then
    exit 0
  else
    status=${PIPESTATUS[0]}
  fi
  # A failure to write the log must also fail the job, even if Maven succeeded.
  if [[ "$status" -eq 0 ]]; then
    exit 1
  fi
  if [[ "$attempt" -eq 3 ]] || ! grep -Eiq '^\[ERROR\].*(HTTP Status: 429|status code: 429|status: 429|status 429)' "$log"; then
    exit "$status"
  fi
  delay=$((attempt * 20))
  printf 'Maven Central HTTP 429: retrying compilation in %s seconds (attempt %s of 3).\n' "$delay" "$((attempt + 1))"
  sleep "$delay"
done
