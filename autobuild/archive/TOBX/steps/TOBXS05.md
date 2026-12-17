# TOBXS05 · Acceptance of track TOBX

## Outcome

The track's acceptance commands pass on this machine, and your report records each reading.
TOBXS06 copies those readings into `docs/BUILD_REPORT.md`. This step repairs nothing: the code of
TOBXS01 to TOBXS04 was reviewed, and every code and document path is protected for you.

**The order** is that of this step's checks in `autobuild/plan.json`, cheapest first:
1. `e2e` unchanged against `origin/main` (three-dot diff and the working tree).
2. No migration.
3. Frozen contracts and the browser-suite gate.
4. Reviews applied in `autobuild/state.json`.
5. The route check.
6. The track's tests (KX1).
7. The K1 case.
8. `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict`.

Checks 1 to 3 first make sure `origin/main` and its merge base with `HEAD` exist (deepening the
fetch once if they do not).

**Run checks 1 to 7 yourself**, one at a time, copying each command from `autobuild/plan.json`,
and note the exit code, the duration and the summary line.
- A test file that fails: run that file once more alone. If it passes, it is a flake: note it
  under "For the chain session" and go on. If it fails again, change nothing and report
  `STATUS: BLOCKED` with the command and the last thirty lines of its output.
- Never weaken a test or a check, never edit a protected path.

**Do not run check 8 yourself.** The gate runs it after you. It runs:
- `pnpm verify`;
- the browser suite (`pnpm test:e2e`, about 40 minutes);
- `pnpm check:selftest`;
- `pnpm kpi:k1`: the `kpi:k1` suite of `tools/accept/suites.json` runs it without `--gate`, and
  `--strict` fails a reading that misses its target.

It writes `docs/acceptance/suites.json` and `autobuild/kpi.json`.

**On an attempt after the first**, read the failure the gate gave you:
- If a gate check failed, do not rerun `accept:run`.
- If it was a browser spec, run that spec alone once (`pnpm test:e2e <spec path>`):
  - it fails: report `STATUS: BLOCKED` with its output;
  - it passes: report `STATUS: DONE` and list it as a flake.
- Any other failed gate check: run that one command once and report what it says; never repair.

**Your report** (`autobuild/reports/TOBXS05.md`) holds a table `| Command | Result |` with
checks 1 to 7 and their readings, and:
- **KX1:** the passed tests of `packages/server/test/health/readiness.test.ts` and
  `ready-route.test.ts`, and whether every readiness code has its own case, with and without the
  token;
- **Browser suite:** the output of check 1 (empty);
- **No migration:** the output of check 2;
- **Reviews:** check 4 passing means TOBXS01 to TOBXS04 have `"review": "applied"`. TOBXS02's
  and TOBXS04's reviews are the independent reviews of the open routes;
- **For the chain session:** every item of the lists "For the chain session" in the reports of
  TOBXS01 to TOBXS04 and their reviews, and any flake;
- that check 8 is left to the gate.

## Read

- `autobuild/SPEC.md`, section "KPIs of this track"; `autobuild/plan.json`, the KPIs and this
  step's checks
- `autobuild/reports/TOBXS01.md` to `TOBXS04.md` and their `.review.md` files (status, deviations,
  "For the chain session")

Rule 14 does not come into play: no code is written.

## Owns

- `autobuild/reports/TOBXS05.md` only.

## Do not change

- Everything else: `packages`, `apps`, `tools`, `e2e`, `templates`, every document. A failure is
  reported with `STATUS: BLOCKED`, never repaired.

## Interfaces

- Provides the readings TOBXS06 writes into `docs/BUILD_REPORT.md`.

## Done when

- Checks 1 to 4 of this step exit 0: `e2e` unchanged, no migration, frozen contracts and the e2e
  gate, reviews applied.
- Check 5 (the route with a stub gather: 200/503, codes with the token only, `no-store`, no
  secret, one gathering for 20 calls) exits 0.
- Check 6, the track's tests (`pnpm test packages/server/test/health …`, KX1 and the neighbours
  of the track's changes), passes.
- Check 7, `pnpm test:contract packages/server/test/isolation/health-ready.test.ts`, passes.
- The report says check 8 is the gate's.

## Out of scope

- Writing `docs/BUILD_REPORT.md` or any other document (TOBXS06); repairs of any kind.
