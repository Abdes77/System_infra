# TOBXS05 · Acceptance of track TOBX

## Outcome

The track's acceptance commands pass on this machine, and your report records each reading.
TOBXS06 copies those readings into `docs/BUILD_REPORT.md`. This step repairs nothing:
- the code of TOBXS01 to TOBXS04 was reviewed independently;
- every code and document path is protected for you.

**Run** the commands under "Done when", one at a time, and note each result: exit code, duration,
the summary line.

- If a test file fails, run that file once more alone. If it passes the second time, it is a
  flake: note it under "For the chain session" and go on.
- If it fails again, change nothing. Report `STATUS: BLOCKED` with the command and the last thirty
  lines of its output.
- Never weaken a test or a check, never edit a protected path. A failure is reported, not
  repaired.

**Do not run `pnpm accept:run` yourself.** It runs `pnpm verify`, the whole browser suite
(`pnpm test:e2e`, about 40 minutes), `pnpm check:selftest` and `pnpm kpi:k1`. The gate runs it
after you (check 1 of this step, `--strict`), and it writes:
- `docs/acceptance/suites.json` (the entries of those four suites);
- `autobuild/kpi.json` (K1).

TOBXS06 reads both. Run everything else.

**The suite ids:** this command line names the real ids in `tools/accept/suites.json`: `verify`,
`test:e2e`, `check:selftest`, `kpi:k1`. `pnpm kpi:k1 --gate` is the K1 runner the `kpi:k1` suite
calls. The spec's command needed no correction.

**Your report** (`autobuild/reports/TOBXS05.md`) holds a table `| Command | Result |` with every
command below and its reading, and these readings:
- **KX1:** the number of passed tests in `packages/server/test/health/readiness.test.ts` and
  `ready-route.test.ts`, and whether every readiness code has its own case;
- **Browser suite:** the output of `git diff --stat origin/main -- e2e`, which must be empty;
- **No migration:** the output of the migrations command;
- **Reviews:** that `autobuild/reports/TOBXS01.review.md` to `TOBXS04.review.md` exist. The review
  of TOBXS02 is the independent review of the limiter in front of the open routes.
- **For the chain session:** every item of the lists "For the chain session" in the reports of
  TOBXS01 to TOBXS04 and their reviews, and any flake.

## Read

- `autobuild/SPEC.md`, section "KPIs of this track"
- `autobuild/plan.json`: the KPIs and the checks of this step
- `autobuild/reports/TOBXS01.md` to `TOBXS04.md` and their `.review.md` files (status, deviations,
  "For the chain session")

Rule 14 does not come into play: no code is written.

## Owns

- `autobuild/reports/TOBXS05.md` only.

## Do not change

- Everything else: `packages`, `apps`, `tools`, `e2e`, `templates`, every document. This step
  measures. A failure is reported with `STATUS: BLOCKED`.

## Interfaces

- Provides the readings TOBXS06 writes into `docs/BUILD_REPORT.md`.

## Done when

- `pg_ctlcluster 16 main start; pnpm test packages/server/test/health packages/server/test/adapters/scrub.test.ts packages/server/test/request-path packages/server/test/security/F-12-scrub.test.ts packages/server/test/security/F-03-rate-limit.test.ts packages/server/test/workflows/hooks.test.ts packages/server/test/inbox/hooks-test.test.ts`
  passes (KX1 and the neighbours of the track's changes).
- `test -z "$(git diff --stat origin/main -- e2e)"` exits 0: no new or changed browser test.
- `test -z "$(git diff --name-only origin/main...HEAD -- packages/db/migrations)" && test -z "$(git status --porcelain -- packages/db/migrations)"`
  exits 0: no migration.
- Check 5 of this step exits 0 (`node tools/checks/frozen.mjs`, `node tools/checks/e2e-gate.mjs --reviewed`,
  and no frozen contract file changed against `origin/main`). `frozen.mjs --reviewed` is not
  used: this clone is shallow, and that mode looks for merge commits of earlier tracks that are
  not in it. It fails on main as it is, and the track changes no frozen contract.
- The four review reports exist (check 6 of this step).
- The gate's `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict` is left to the
  gate (check 1). Say so in the report.

## Out of scope

- Writing `docs/BUILD_REPORT.md` or any other document (TOBXS06).
- Repairs of any kind.
