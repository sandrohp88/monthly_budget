#!/usr/bin/env bash
# monthly-budget (FINANCE_OS) software-factory gate.
#
# `factory/bin/gate` runs this main-checkout copy inside the job worktree. It is a protected
# path: builders cannot edit it. Run it by hand from any checkout with `factory/checks.sh`.
#
#   1. Node 22 (better-sqlite3 ABI; package.json engines ">=22 <23") through mise.
#   2. npm ci in fresh worktrees.
#   3. Diff guards (fast): no console.log, no float money parsing, no toFixed on cents.
#   4. npm run check: tsc, eslint, vitest, next build.
#   5. knip ratchet: no unused file/export/dependency that is not in factory/knip-baseline.json.
#   6. Migrations are append-only and the Drizzle journal matches the SQL files.
#   7. Optional Playwright (FACTORY_E2E=1). CI runs the full e2e suite on every PR anyway.
set -euo pipefail

BASE_REF="${FACTORY_BASE_REF:-origin/main}"
git rev-parse --verify --quiet "$BASE_REF" >/dev/null || BASE_REF="main"
MAIN_ROOT="${FACTORY_MAIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
KNIP_BASELINE="$MAIN_ROOT/factory/knip-baseline.json"
KNIP_VERSION="5.88.1"
MIGRATIONS="lib/db/migrations"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# 1. Node 22 ---------------------------------------------------------------------------------
if command -v mise >/dev/null 2>&1; then
  eval "$(mise env -s bash node@22 2>/dev/null)" || true
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo none)"
if [ "$NODE_MAJOR" != "22" ]; then
  echo "FAIL: Node 22 is required (found: $NODE_MAJOR). Run: mise install node@22" >&2
  exit 1
fi
echo "==> node $(node -v)"

# 2. Dependencies ----------------------------------------------------------------------------
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  echo "==> npm ci"
  npm ci --no-audit --no-fund --prefer-offline
fi

# 3. Diff guards first: cheap, fail fast (added lines in non-test sources only) ----------
echo "==> diff guards against ${BASE_REF}"
ADDED="$(git diff -U0 "${BASE_REF}...HEAD" -- '*.ts' '*.tsx' '*.js' '*.mjs' \
  ':!*.test.ts' ':!*.test.tsx' ':!tests/**' | grep -E '^\+[^+]' || true)"
fail_on() {
  local label="$1" pattern="$2" hits
  hits="$(printf '%s\n' "$ADDED" | grep -nE "$pattern" || true)"
  if [ -n "$hits" ]; then
    echo "FAIL: $label:" >&2
    printf '%s\n' "$hits" >&2
    exit 1
  fi
}
fail_on "stray console.log() added" '\bconsole\.log\s*\('
fail_on "float money parsing added (money is integer cents)" \
  'parse(Float|Int)\([^)]*([Aa]mount|[Cc]ents|[Bb]alance|[Tt]otal|[Pp]rice|[Ff]ee)'
fail_on "Number() on a cents value added" 'Number\([^)]*[Cc]ents'
fail_on "toFixed() on a cents value (format through the money helpers)" '[Cc]ents[A-Za-z_]*\)?\.toFixed\('

# 4. Typecheck, lint, unit tests, production build -------------------------------------------
echo "==> npm run check"
npm run check

# 5. knip ratchet ----------------------------------------------------------------------------
echo "==> knip@$KNIP_VERSION ratchet against factory/knip-baseline.json"
npx -y "knip@$KNIP_VERSION" --no-progress --reporter json >"$TMP_DIR/knip.json" 2>/dev/null || true
node "$MAIN_ROOT/factory/knip-ratchet.cjs" "$TMP_DIR/knip.json" "$KNIP_BASELINE"

# 6. Migrations: append-only + journal parity ------------------------------------------------
echo "==> migrations append-only and journal parity ($MIGRATIONS)"
CHANGED="$(git diff --name-status "${BASE_REF}...HEAD" -- "$MIGRATIONS" || true)"
if [ -n "$CHANGED" ]; then
  BAD="$(printf '%s\n' "$CHANGED" | awk '$1 ~ /^(D|R|C)/ || ($1 == "M" && $2 !~ /meta\/_journal\.json$/)')"
  if [ -n "$BAD" ]; then
    echo "FAIL: existing migrations must not be edited, renamed or deleted:" >&2
    printf '%s\n' "$BAD" >&2
    exit 1
  fi
fi
git show "${BASE_REF}:${MIGRATIONS}/meta/_journal.json" >"$TMP_DIR/base-journal.json" 2>/dev/null \
  || echo '{"entries":[]}' >"$TMP_DIR/base-journal.json"
node - "$MIGRATIONS" "$TMP_DIR/base-journal.json" <<'NODE'
const fs = require("fs");
const path = require("path");
const [dir, basePath] = process.argv.slice(2);
const journal = JSON.parse(fs.readFileSync(path.join(dir, "meta", "_journal.json"), "utf8"));
const base = JSON.parse(fs.readFileSync(basePath, "utf8"));
const entries = journal.entries || [];
(base.entries || []).forEach((old, i) => {
  if (!entries[i] || entries[i].tag !== old.tag || entries[i].idx !== old.idx) {
    console.error(`FAIL: journal entry ${i} (${old.tag}) changed; the journal is append-only`);
    process.exit(1);
  }
});
const tags = new Set(entries.map((e) => `${e.tag}.sql`));
const sql = fs.readdirSync(dir).filter((f) => f.endsWith(".sql"));
for (const f of sql) if (!tags.has(f)) { console.error(`FAIL: ${dir}/${f} has no journal entry`); process.exit(1); }
for (const t of tags) if (!sql.includes(t)) { console.error(`FAIL: journal entry ${t} has no SQL file`); process.exit(1); }
console.log(`migrations: ${sql.length} SQL files, journal in parity`);
NODE

# 7. Optional browser tests ------------------------------------------------------------------
if [ "${FACTORY_E2E:-0}" = "1" ]; then
  echo "==> playwright (E2E_PORT=${FACTORY_E2E_PORT:-3200})"
  E2E_PORT="${FACTORY_E2E_PORT:-3200}" npx playwright test
fi

echo "checks.sh: all gates passed"
