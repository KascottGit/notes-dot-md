#!/usr/bin/env bash
# Stop hook: Claude may only finish when type check, lint and tests pass. Silent when they do.
# Skipped when nothing changed since main, or since the last time they passed.
set -uo pipefail

input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

if [[ -z $(git status --porcelain) && $(git rev-parse HEAD) == $(git rev-parse -q --verify origin/main) ]]; then
  exit 0
fi

passed=$(git rev-parse --git-path claude-checks-passed)
state=$(git ls-files -co --exclude-standard -z | xargs -0 sha1sum 2>/dev/null | sha1sum)
[[ -f $passed && $(<"$passed") == "$state" ]] && exit 0

if [[ ! -d node_modules ]]; then
  output='node_modules is missing: run npm ci.'
elif output=$({ npm run -s check && npm run -s lint && npm run -s test; } 2>&1); then
  echo "$state" >"$passed"
  exit 0
fi

# Blocked once already: let Claude stop and report instead of looping.
grep -q '"stop_hook_active": *true' <<<"$input" && exit 0

printf 'Checks failed. Fix them, or say in your reply why you cannot.\n%s\n' "$(tail -n 40 <<<"$output")" >&2
exit 2
