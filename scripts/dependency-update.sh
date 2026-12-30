#!/usr/bin/env bash

# dependency_update ORIGINAL_LOCK OUTPUT_FILE
dependency_update() {
  local original_lock=$1 output_file=$2 status=0 mode=all error_code='' attempt
  local retry_cache=''
  local pnpm_config_cache_dir=${pnpm_config_cache_dir-}
  local -a error_codes=()

  for attempt in 1 2 3; do
    status=0
    if [[ $attempt -gt 1 ]]; then
      if [[ -z "$retry_cache" ]]; then
        retry_cache="$(mktemp -d "$(dirname -- "$original_lock")/pnpm-retry-cache.XXXXXX")" || {
          log 'Could not create an isolated pnpm metadata cache for retry.'
          return 1
        }
        log 'Retrying with an empty pnpm metadata cache to refresh registry data.'
      fi
      pnpm_config_cache_dir=$retry_cache
      export pnpm_config_cache_dir
    fi
    cp -- "$original_lock" pnpm-lock.yaml || return 1
    : >"$output_file"
    if [[ "$mode" == direct ]]; then
      timeout 10m pnpm update --no-save --lockfile-only --depth=0 >"$output_file" 2>&1 || status=$?
    else
      timeout 10m pnpm update --no-save --lockfile-only >"$output_file" 2>&1 || status=$?
    fi
    cat -- "$output_file"
    [[ $status -ne 0 ]] || {
      if [[ "$mode" == direct ]] && cmp -s -- "$original_lock" pnpm-lock.yaml; then
        log 'Direct dependency fallback produced no changes. The dependency update remains unresolved.'
        return 1
      fi
      [[ "$mode" != direct ]] || log 'Direct dependency updates succeeded. Transitive dependency updates are deferred to a later run.'
      return 0
    }

    error_code=''
    if [[ $status -eq 1 ]]; then
      mapfile -t error_codes < <(sed -n 's/^\(\[ERR_PNPM_[A-Z0-9_]*\]\).*/\1/p' "$output_file")
      if ((${#error_codes[@]} == 1)); then
        case "${error_codes[0]}" in
          '[ERR_PNPM_NO_MATCHING_VERSION]') error_code=NO_MATCHING_VERSION ;;
          '[ERR_PNPM_META_FETCH_FAIL]')
            if ! grep -Eiq '^\[ERR_PNPM_META_FETCH_FAIL\].*(401|403|unauthorized|forbidden)' "$output_file"; then
              error_code=META_FETCH_FAIL
            fi
            ;;
        esac
      fi
    fi
    [[ -n "$error_code" ]] || return "$status"

    if [[ $attempt -eq 1 ]]; then
      log "Dependency resolution failed with $error_code. Waiting 5 seconds before a full retry."
      sleep 5
      continue
    fi

    if [[ $attempt -eq 2 && "$error_code" == NO_MATCHING_VERSION ]]; then
      log 'The requested transitive version is still unavailable. Retrying direct dependencies only.'
      mode=direct
      continue
    fi
    return "$status"
  done

  log 'Dependency update retries were exhausted.'
  return 1
}
