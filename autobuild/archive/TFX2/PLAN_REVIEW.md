# Plan review of track TFX2

One round (9–10 December 2026). Three read-only critics in parallel, each on `opus` at `high`
(the completeness critic would be `fable`; the owner's rule "Fable reviews wait for the owner"
puts it on Opus): completeness and architecture, step design, model/effort/cost. 33 merged
findings (6 MUST); the planning agent applied 31 in full, 2 in part, 1 not.

## Applied (summary)

- Proofs under `--load` run until 20 passed AND one whole background suite round finished
  (the first minute of load is the lightest); each run capped at 300 s; markers on any kill;
  one load at a time; load process group tracked and stale ones killed.
- Report guard regexes accept bullets and trailing text; `forced` reproductions need `Aid` lines
  and a pass of the aid on the repaired code; all-`no` steps may change no product file.
- `loosen` ignores strings/comments and `.retry` property calls; `}, N)` only for N ≥ 1000.
- `kept` covers every test file a step changes; new FACTs pin the `queue.stats()` assertions.
- SENSITIVE list extended (provision, server procedures, app, email adapters, staff tenants/delete/export).
- TFX2S01: `packages/server` out of its Owns (bug there goes to the chain session); effort high;
  section 12 reviewer instruction; product repairs keep results identical for every input.
- TFX2S01–S03: other failing cases of a proven file belong to the step; no `it.each` splitting or
  `Promise.all` to hide time; reviewer recipe handles added files.
- TFX2S02: `signInAs` keeps signing in through `authRouter()` with the emailed code.
- TFX2S03: controlled clock only for corpus runs; `speed.test.ts` kept; `clock.test.ts` checked.
- TFX2S04: browser suite through `tfx2-proof.mjs e2e-accept` with a tree-keyed marker; `flaky`
  refuses rerun passes of proofs, e2e and S04's verify; `accept-markers` first; `owned` check;
  report headings checked; K1/K2 logs written by the gate.
- TFX2S05: may add lines to `docs/FORMULAS.md`; records `flaky_checks`; names `generated.test.ts`
  as not repaired.

## Not applied or in part

- Proof timeouts stay 3600 s (not 1800 s): proofs now last 15–20 min with a full load round.
- TFX2S04's builder still runs `pnpm verify` (builder rule 7).
- `max_attempts` stays 4 (CHAIN.md step 3). While the Fable pause holds, attempts 3–4 run on
  `opus` at `high`.

## Validate warnings, answered

- No `harden` step: repair track with no new surface; sensitive repairs get the independent
  review and K1/K2 run again.
- Last step is `docs`, not `accept`: CHAIN.md puts the documents after the acceptance run; S05
  runs the report check.

## Found while planning

The `stats` case of `packages/db/test/queue-tables.test.ts` failed on the old code at run 95 under
load (`expected 16923 to be greater than or equal to 16925`): other files delete shared
`jobs.due` rows between its two reads.

## Added 10 December 2026, after TFX2S05: QFX2.4 (owner's conversation, from the chain session)

- Why after the original steps: QFX2.4 was approved while TFX2S01 to TFX2S05 were running, and
  `ab.mjs replan` refuses a replan while a step is in progress, so the version prepared then
  (a step TFX2S03a before the acceptance, K3 measured in TFX2S04's gate, its lines in TFX2S05)
  could not be applied. It is applied now, to the current files, as two steps in a new milestone
  M3; the entries and briefs of TFX2S01 to TFX2S05 are unchanged.
- The fault: the K3 readiness check of T08C
  (`origin/claude/final-build:autobuild/archive/T08C/plan.json` line 837, step T08CS10b) wraps
  `su postgres -c \"psql ...\"` in `$( )`: the escaped quotes reach `su` as literal characters,
  `su: invalid option -- 'd'` is hidden by `2>/dev/null`, and a ready index reads as not ready.
  Reproduced by the earlier planner (same quoting on database `postgres`: `ready=[]`; quoted
  right: `ready=[t]`). The command lives only in archived plans.
- TFX2S06 (sonnet, medium; review opus, high), the prepared TFX2S03a renamed:
  `tools/kpi/k3-ready.mjs` (no shell, exit 0/1/2) and its test, which fails with the old command in
  its `sh -c` case. Checks: `owned`/`loosen`/`kept`/`report` (the k3-ready lines), the eight case
  titles, a 5-run proof of the test and exit 2 on a missing database, and the command on the
  seeded `erp_perf` (exit 0; `RECORD_INDEX=off` exit 1).
- TFX2S07 (sonnet, medium, no review; kind `accept`), depends on TFX2S06: its builder runs
  `tfx2-proof.mjs k3-accept` once and copies the reading into added lines of `docs/BUILD_REPORT.md`
  (TFX2 section), one `- TFX2S07:` line of `docs/DECISIONS.md`, a `docs/HOWTO.md` section and a
  `docs/ARCHITECTURE.md` line. Its gate checks the lines (`k3-report`, searches, no removed line),
  runs `k3-accept` again ("not measured" fails, a missed target is reported), then `pnpm verify`
  (`skip_verify`, so verify sees `autobuild/kpi.json` and `docs/KPI_LOG.md` as committed), then
  `owned`, `k3-report` and the report and findings checks.
- `tfx2-proof.mjs`: additions only (`STEPS.TFX2S06`, `STEPS.TFX2S07`, the TFX2S06 report check,
  `k3-accept`, `k3-report`). Departures from the prepared version: TFX2S04's report check keeps
  its seven keys (no `k3-ready` key: TFX2S04 is done); `k3-report` accepts the reading of any
  successful `k3-accept` line of `.tmp/tfx2-accept-k3.log`, because the builder's run and the
  gate's run each write one, and it also requires `TFX2S06` in the section.
- Validate: no errors; the one warning (no `harden` step) is answered above. With TFX2S07 of kind
  `accept`, the earlier "last step is `docs`" warning no longer appears; M3 has two steps, so it
  needs no `integrate` step.
