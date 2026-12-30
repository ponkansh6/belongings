#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly PROJECT_ROOT
source "$PROJECT_ROOT/scripts/lib/sync-local-checkout.sh"
readonly APPROVED_REMOTE='https://github.com/ponkansh6/belongings.git'
readonly BRANCH='master'
readonly STATE_DIR="$PROJECT_ROOT/.dependency-maintenance"

umask 077
mkdir -p -- "$STATE_DIR/logs" "$STATE_DIR/tmp" "$STATE_DIR/cache" "$STATE_DIR/state" "$STATE_DIR/corepack"
chmod 700 "$STATE_DIR" "$STATE_DIR/logs" "$STATE_DIR/tmp" "$STATE_DIR/cache" "$STATE_DIR/state" "$STATE_DIR/corepack"
LOG_FILE="$STATE_DIR/logs/$(date +%Y-%m-%d_%H-%M-%S).log"
exec >>"$LOG_FILE" 2>&1
export TMPDIR="$STATE_DIR/tmp" XDG_CACHE_HOME="$STATE_DIR/cache" XDG_STATE_HOME="$STATE_DIR/state"
export COREPACK_HOME="$STATE_DIR/corepack" npm_config_cache="$STATE_DIR/cache/npm"
export pnpm_config_cache_dir="$STATE_DIR/cache/pnpm" pnpm_config_state_dir="$STATE_DIR/state/pnpm"

log() { printf '[dependency-maintenance] %s\n' "$*"; }
fail() { log "ERROR: $*" >&2; exit 1; }

for cmd in git flock timeout; do command -v "$cmd" >/dev/null || fail "$cmd is required"; done
export PATH="${HOME:?}/.local/bin:${PATH}"
export GIT_TERMINAL_PROMPT=0 CI=true
command -v pnpm >/dev/null || fail 'pnpm is required'
command -v node >/dev/null || fail 'Node.js is required'

git -C "$PROJECT_ROOT" rev-parse --is-inside-work-tree >/dev/null || fail 'project is not a git checkout'
exec 9>"$STATE_DIR/dependency-maintenance.lock"
flock -n 9 || fail 'another maintenance run is already active'

PNPM_STORE_PATH="$(pnpm store path)"
[[ -n "$PNPM_STORE_PATH" ]] || fail 'pnpm store path is empty'
[[ -d "$PNPM_STORE_PATH" && -w "$PROJECT_ROOT" ]] || fail 'project directory must be writable and pnpm store must exist'
WORK_DIR="$(mktemp -d "$STATE_DIR/work.XXXXXX")" || fail 'could not create temporary work directory in project directory'
trap 'rm -rf -- "$WORK_DIR"' EXIT
[[ "$(stat -c '%d' -- "$WORK_DIR")" == "$(stat -c '%d' -- "$PNPM_STORE_PATH")" ]] || fail 'temporary work directory and pnpm store are on different filesystems'
log 'Creating an isolated checkout'
git clone --quiet --single-branch --branch "$BRANCH" "$APPROVED_REMOTE" "$WORK_DIR/repo"
cd "$WORK_DIR/repo"
[[ "$(git remote get-url origin)" == "$APPROVED_REMOTE" && "$(git remote get-url --push origin)" == "$APPROVED_REMOTE" ]] || fail 'clone remotes do not match the approved repository'

run_audit() {
  local report="$WORK_DIR/audit-$1.json" status=0 enforce=${2:-false}
  log "Running $1 dependency audit"
  timeout 60s pnpm audit --json >"$report" 2>/dev/null || status=$?
  [[ $status -eq 0 || $status -eq 1 ]] || fail "audit failed or timed out (exit $status)"
  node - "$report" "$enforce" <<'NODE'
const fs = require('node:fs');
const report = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const v = report?.metadata?.vulnerabilities;
if (!v || !['info', 'low', 'moderate', 'high', 'critical'].every(k => Number.isInteger(v[k]))) process.exit(2);
console.log(`[dependency-maintenance] findings: ${v.info + v.low + v.moderate + v.high + v.critical} total, ${v.high} high, ${v.critical} critical`);
if (process.argv[3] === 'true' && (v.high > 0 || v.critical > 0)) process.exit(1);
NODE
}

source "$PROJECT_ROOT/scripts/dependency-update.sh"
run_audit before-update
log 'Updating dependencies within manifest ranges'
cp -- pnpm-lock.yaml "$WORK_DIR/original-pnpm-lock.yaml"
dependency_update "$WORK_DIR/original-pnpm-lock.yaml" "$WORK_DIR/update-output.log" || fail 'dependency update failed'
git diff --check || fail 'dependency update produced whitespace errors'
status="$(git status --porcelain=v1 --untracked-files=all)" || fail 'could not inspect update output'
[[ -z "$status" || "$status" == ' M pnpm-lock.yaml' ]] || fail "unexpected update output: $status"
if [[ -z "$status" ]]; then
  node - "$WORK_DIR/audit-before-update.json" <<'NODE' || fail 'no compatible updates are available and the audit found high or critical vulnerabilities'
const report = require(process.argv[2]);
const v = report?.metadata?.vulnerabilities;
if (!v || !['high', 'critical'].every(k => Number.isInteger(v[k]))) process.exit(2);
if (v.high > 0 || v.critical > 0) process.exit(1);
NODE
  log 'No compatible updates are available and no high or critical vulnerabilities were found'
  exit 0
fi

timeout 10m pnpm install --frozen-lockfile
run_audit after-update true
pnpm run security-check
git add -- pnpm-lock.yaml
git diff --cached --quiet && { log 'No lockfile changes remain'; exit 0; }
git commit -m 'chore(deps): update compatible dependencies'
committed_files="$(git diff-tree --no-commit-id --name-only -r HEAD)" || fail 'could not inspect dependency commit'
[[ "$committed_files" == pnpm-lock.yaml ]] || fail 'dependency commit contains unexpected paths'
status="$(git status --porcelain=v1 --untracked-files=all)" || fail 'could not inspect post-commit state'
[[ -z "$status" ]] || fail "unexpected post-commit changes: $status"


# Install the browser revision required by the just-updated lockfile into the
# same private cache used by this run.
timeout 10m pnpm exec playwright install --only-shell chromium

# Keep the project's test config intact, while isolating this scheduled run
# from any server already listening on the developer's usual port.
[[ -f playwright.config.ts && ! -e playwright.maintenance.base.config.ts ]] || fail 'unexpected Playwright config layout'
mv -- playwright.config.ts playwright.maintenance.base.config.ts
BELONGINGS_PLAYWRIGHT_PORT="$(node <<'NODE'
const net = require('node:net');
const server = net.createServer();
server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  server.close((error) => {
    if (error) process.exitCode = 1;
    else console.log(port);
  });
});
NODE
)" || fail 'could not select an isolated Playwright port'
export BELONGINGS_PLAYWRIGHT_PORT
log "Using isolated Playwright server at 127.0.0.1:$BELONGINGS_PLAYWRIGHT_PORT"
cat > playwright.config.ts <<'TS'
import base from './playwright.maintenance.base.config.ts';

const port = Number(process.env.BELONGINGS_PLAYWRIGHT_PORT);
const server = base.webServer;
if (Array.isArray(server) || !server || server.command !== 'pnpm dev' ||
    !Number.isInteger(server.port) || 'url' in server ||
    typeof base.use?.baseURL !== 'string' ||
    !Number.isInteger(base.workers) || base.workers < 1 ||
    !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Unsupported Playwright config for isolated dependency maintenance');
}

export default {
  ...base,
  webServer: {
    ...server,
    command: `pnpm dev --hostname 127.0.0.1 --port ${port}`,
    port,
    reuseExistingServer: false,
  },
  use: { ...base.use, baseURL: `http://127.0.0.1:${port}` },
  workers: Math.min(base.workers, 2),
};
TS
PUSHED_SHA="$(git rev-parse HEAD)"
git push origin "HEAD:refs/heads/$BRANCH"
log "Updated dependencies pushed to origin/$BRANCH"
sync_local_checkout "$PROJECT_ROOT" "$PUSHED_SHA" || log 'Remote push succeeded, but local post-push steps did not complete'
