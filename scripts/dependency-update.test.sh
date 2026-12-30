#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/dependency-update.sh"

test_dir="$(mktemp -d)"
trap 'rm -rf -- "$test_dir"' EXIT
cd "$test_dir"

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
log() { :; }
sleep() {
  [[ "$1" == 5 ]] || fail "unexpected sleep duration: $1"
  sleeps=$((sleeps + 1))
}

original="$test_dir/original.lock"
output="$test_dir/update.log"
existing_cache="$test_dir/existing-cache"
mkdir -p "$existing_cache"
printf 'keep this cache\n' >"$existing_cache/marker"
printf 'original lock\n' >"$original"

reset_case() {
  cp -- "$original" pnpm-lock.yaml
  : >"$output"
  calls=0
  sleeps=0
  call_log="$test_dir/calls"
  : >"$call_log"
  outcomes=()
  mutations=()
  cache_log="$test_dir/caches"
  : >"$cache_log"
  export pnpm_config_cache_dir="$existing_cache"
}

# Model pnpm and record every argument. Each attempt must begin from the
# original lockfile, including fallback attempts after a failed resolver.
pnpm() {
  [[ "$1" == update ]] || fail "unexpected pnpm command: $*"
  shift
  calls=$((calls + 1))
  [[ "$(cat pnpm-lock.yaml)" == "$(cat "$original")" ]] || fail "attempt $calls did not restore original lockfile"
  printf '%s\n' "$*" >>"$call_log"
  printf '%s\n' "$pnpm_config_cache_dir" >>"$cache_log"
  local result=${outcomes[$((calls - 1))]:-success}
  local mutation=${mutations[$((calls - 1))]:-updated}
  case "$result" in
    success)
      [[ "$mutation" == unchanged ]] || printf 'updated lock %s\n' "$calls" >pnpm-lock.yaml
      return 0
      ;;
    no-match) printf 'partial failed update\n' >pnpm-lock.yaml; printf '[ERR_PNPM_NO_MATCHING_VERSION] unavailable\n'; return 1 ;;
    metadata) printf 'partial failed update\n' >pnpm-lock.yaml; printf '[ERR_PNPM_META_FETCH_FAIL] registry unavailable\n'; return 1 ;;
    metadata-unauthorized) printf 'partial failed update\n' >pnpm-lock.yaml; printf '[ERR_PNPM_META_FETCH_FAIL] HTTP 401 unauthorized\n'; return 1 ;;
    auth) printf 'partial failed update\n' >pnpm-lock.yaml; printf '[ERR_PNPM_FETCH_401] unauthorized\n'; return 1 ;;
    integrity) printf 'partial failed update\n' >pnpm-lock.yaml; printf '[ERR_PNPM_TARBALL_INTEGRITY] mismatch\n'; return 1 ;;
    mixed) printf 'partial failed update\n' >pnpm-lock.yaml; printf '[ERR_PNPM_NO_MATCHING_VERSION] unavailable\n[ERR_PNPM_META_FETCH_FAIL] registry unavailable\n'; return 1 ;;
    timeout) printf 'partial failed update\n' >pnpm-lock.yaml; return 124 ;;
    *) fail "unknown mock outcome: $result" ;;
  esac
}

timeout() {
  [[ "$1" == 10m ]] || fail "unexpected timeout: $1"
  shift
  "$@"
}

assert_calls() {
  [[ "$calls" == "$1" ]] || fail "expected $1 pnpm calls, got $calls"
}
assert_retry_cache() {
  local expected_calls=$1 first second third
  [[ "$pnpm_config_cache_dir" == "$existing_cache" ]] || fail 'pnpm cache setting leaked beyond dependency_update'
  [[ -f "$existing_cache/marker" ]] || fail 'existing pnpm cache was modified or removed'
  first=$(sed -n '1p' "$cache_log")
  [[ "$first" == "$existing_cache" ]] || fail 'first attempt did not use the existing cache'
  if [[ $expected_calls -ge 2 ]]; then
    second=$(sed -n '2p' "$cache_log")
    [[ -n "$second" && "$second" != "$existing_cache" && -d "$second" ]] || fail 'retry did not use a new empty cache'
    [[ ! -e "$second/marker" ]] || fail 'retry cache was not empty'
  fi
  if [[ $expected_calls -eq 3 ]]; then
    third=$(sed -n '3p' "$cache_log")
    [[ "$third" == "$second" ]] || fail 'direct fallback did not reuse the refreshed retry cache'
  fi
}
assert_sleeps() {
  [[ "$sleeps" == "$1" ]] || fail "expected $1 retry sleeps, got $sleeps"
}

reset_case
dependency_update "$original" "$output" >/dev/null || fail 'ordinary success failed'
assert_calls 1
assert_sleeps 0
assert_retry_cache 1
grep -Fxq -- '--no-save --lockfile-only' "$call_log" || fail 'ordinary update flags changed'

reset_case
outcomes=(no-match success)
dependency_update "$original" "$output" >/dev/null || fail 'retry recovery failed'
assert_calls 2
assert_sleeps 1
assert_retry_cache 2
[[ $(wc -l <"$call_log") -eq 2 ]] || fail 'retry call was not recorded'
! grep -q -- '--depth=0' "$call_log" || fail 'unexpected direct fallback after recovery'

reset_case
outcomes=(no-match no-match success)
dependency_update "$original" "$output" >/dev/null || fail 'direct fallback success failed'
assert_calls 3
assert_sleeps 1
assert_retry_cache 3
[[ "$(sed -n '3p' "$call_log")" == '--no-save --lockfile-only --depth=0' ]] || fail 'third call did not use exactly the direct fallback flags'

reset_case
outcomes=(metadata metadata)
if dependency_update "$original" "$output" >/dev/null; then fail 'repeated metadata failure succeeded'; fi
assert_calls 2
assert_sleeps 1
assert_retry_cache 2

for outcome in auth integrity timeout mixed; do
  reset_case
  outcomes=("$outcome")
  if dependency_update "$original" "$output" >/dev/null; then fail "$outcome error succeeded"; fi
  assert_calls 1
  assert_sleeps 0
  assert_retry_cache 1
done

reset_case
outcomes=(no-match no-match auth)
if dependency_update "$original" "$output" >/dev/null; then fail 'failed direct fallback succeeded'; fi
assert_calls 3
assert_sleeps 1
assert_retry_cache 3

reset_case
outcomes=(no-match no-match success)
mutations=(ignored ignored unchanged)
if dependency_update "$original" "$output" >/dev/null; then fail 'unchanged fallback succeeded'; fi
assert_calls 3
assert_sleeps 1
assert_retry_cache 3

reset_case
outcomes=(metadata-unauthorized)
if dependency_update "$original" "$output" >/dev/null; then fail 'metadata auth error succeeded'; fi
assert_calls 1
assert_sleeps 0
assert_retry_cache 1

printf 'dependency-update regression checks passed\n'
