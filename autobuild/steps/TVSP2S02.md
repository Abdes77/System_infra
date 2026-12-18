# TVSP2S02 · under-load.mjs: `--limit-ms` for a test that declares its own limit (default 5,000 ms)

## Outcome

TVSP's harness `tools/test/under-load.mjs` runs one test again and again while the phases of
`pnpm verify` load the machine, and counts a run only under vitest's default 5,000 ms. One of the
tests this track proves under load (KPI KVSP3) declares its own limit: `tools/tenant-restore/test/cli.test.ts`
"capture needs the fake source; sweep removes nothing young" runs under `CASE_MS` (90,000 ms). After
this step the harness takes an optional `--limit-ms <ms>` for such a test; without it nothing
changes. Later steps run, exactly:
`node tools/test/under-load.mjs --runs 20 --limit-ms 90000 --file tools/tenant-restore/test/cli.test.ts --name 'capture needs the fake source; sweep removes nothing young'`.

**The contract** (the gate's `node autobuild/checks/harness.mjs` calls these functions):
- `export const LIMIT_MS = 5000;` stays exactly so (the guard greps that line).
- `parseArgs(argv)` returns `{ runs, file, name, limitMs }`: `limitMs` is `LIMIT_MS` when
  `--limit-ms` is absent, else its value, which must be a whole number above 0 (`0`, `-1`, `1.5`,
  `abc` and an empty value are refused with an error, as unknown arguments are now). `--runs`,
  `--file` and `--name` behave as before.
- `judge(report, name, exitCode, limitMs = LIMIT_MS)`: as now, with `limitMs` in place of
  `LIMIT_MS` in the duration rule (a run at or over the limit does not count; its message names the
  limit used). Called with three arguments it behaves exactly as before.
- `main` passes the parsed `limitMs` to `judge`, prints it in the start line
  (`limit <ms> ms`), and the summary line keeps its form.
- The header comment documents the option: only for a test that declares its own limit, and the
  value is that limit; never a value above it.

`tools/test/under-load.test.ts` gets cases for: the default limit, the option parsed, each refused
value, a run judged against a given limit (counted below, not counted at it); no existing case is
removed or weakened. Builder rule 14 of `autobuild/RULES.md` does not apply: this is a small option
of the track's own tool.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- `tools/test/under-load.mjs`, `tools/test/under-load.test.ts`
- `autobuild/checks/harness.mjs` (what the gate checks)

## Owns

- `tools/test/under-load.mjs`, `tools/test/under-load.test.ts`; `autobuild/reports/TVSP2S02.md`

## Do not change

Everything else: the paths under `protect` for this step in `autobuild/plan.json`.

## Interfaces

- Provides `--limit-ms` to TVSP2S03, TVSP2S06, TVSP2S07 and TVSP2S08, whose gates run the harness.

## Done when

- Verify is not this step's gate. Do not run the harness under load: the later gates do.
- `node autobuild/checks/harness.mjs` passes.
- `pnpm exec vitest run tools/test/under-load.test.ts`, `pnpm typecheck` and `pnpm lint` pass.
- `node autobuild/checks/guards.mjs`, `loosening.mjs` and `scripts.mjs` pass.

## Out of scope

- Any test, any other tool; running the harness under load.
