# TVSP2S05c · The tests that turn main's verify red on time limits, by cause (at most 8 files)

## Outcome

Main's `verify` on GitHub, and other tracks' full runs, fail on one or two tests that run out of
their time limit beside the whole suite; alone they pass. This step repairs them by cause, every
procedure, poll, case, assertion and name kept, so that they stand well clear of their limit
(QVSP2.9 of `autobuild/SPEC.md`). In this order, each measured first (alone, and once under load):

1. `packages/server/test/feed/memory.test.ts` "after a database answer, 1000 polls with nothing new
   cost 0 tenant statements": its own limit is 18 s; 9.9 s on GitHub in a good run, 6.4 s here beside the
   suite. 1,000 polls, ten
   at a time, each through the whole request path. All 1,000 stay polls through the real app.
2. `packages/server/test/request-path/request-path.test.ts` "a locked tenant answers 402 on every
   procedure except those marked lockExempt": 5 s limit; 3.7 to 5.0 s on GitHub, 2.8 s here. It calls every
   tenant procedure one after another, so it grows with each new one. The same calls a few at a
   time (fewer than the tenant's `db.concurrent` limit), or work repeated per call that no call
   changes, are candidates; every procedure is still called and judged, under its name in the
   message. Do not split the case: its name stays one test.
3. `packages/server/test/ai-eval/builder.test.ts` "plays every step of every script…": 5 s limit,
   5,002 ms on GitHub (run 51099320765), 3.1 s here; the next case then fails with `CONFLICT`, because the timed-out
   run still writes. Repair the first; say whether the second needs anything of its own.
4. `packages/server/test/procedures/builder.test.ts`, `packages/server/test/online/0301_record_links.test.ts`
   ("runs as the step file `pnpm db:online` loads…" first), `apps/client/test/page-data-settings.test.tsx`
   (one 5 s timeout and its follow-ons in the same file). In the run of 22 December their slowest cases
   took 0.6, 2.0 and 1.6 s, so they fail only on a machine busier than that: measure the slowest case
   of each with `tools/test/under-load.mjs --runs 5`. Over 3.0 s at its worst: repair it. Under: change
   nothing and give the numbers under `Not repaired:`.
5. `packages/server/test/isolation/print.test.ts` "T10A case 8": main repaired it (1ec1f01b: the jobs
   the setup left run in `beforeAll`). It took 0.4 s in the run of 22 December, so it needs
   nothing: say so under `Not repaired:`, unless TVSP2S05b's runs show it over 3.0 s.
6. Any other test TVSP2S05b's `Failed:` lines give to this step, and tests its `Limits:` marks within
   20 % of their own limit.
`packages/server/test/connectors/leak.test.ts` is slow only because old rows pile up: TVSP2S05e.

**The loop, the allowed repairs, the hook rule and the "Never" list are those of
`autobuild/steps/TVSP2S05.md`** (sections "The loop", "Allowed repairs", "Never"), with per-file
reports named `.tmp/tvsp2/s05c-file-<name>-before.json` and `…-after.json`. Two more:
- running independent read-only calls of one case a few at a time is allowed when no call can see
  another's effect and every answer is still asserted; say the number and why it is safe;
- an assertion whose text changes (a value held in a variable, a loop turned into a batch) gets a
  report line `Assertion reworded: <file>: <old text whole> => <new text>`; the check refuses a
  vanished assertion without one, and the reviewer judges each.
At most **8 repaired files**.

**One full run.** After the last code change, `node autobuild/checks/clean-db.mjs >> <log> 2>&1`,
`node autobuild/checks/tree-id.mjs >> <log>`, then `pnpm verify >> <log> 2>&1` to its end (about 20 minutes, in
the background; no limit stops it), log `.tmp/tvsp2/s05c-verify-<n>.log`, `.tmp/verify/vitest.json` copied to
`.tmp/tvsp2/s05c-verify-<n>.json`. Report line, exactly:
`Verify: exit <code> in <s> s | log <log> | report <json>` and, on exit 1, the failed files. Only
two files may have failed: `packages/db/test/contract/sql-isolation.test.ts` (TVSP2S05d) and
`tools/autobuild/coord.test.ts` (pull request 115). A test that runs out of time is
yours: repair it (within the 8 files) and run again. A failure that is neither time nor yours goes
under `For the chain session:` with its evidence, and the run is taken again; at most **3 full runs**,
each reported (`Full run <n>, failed: …` for the earlier ones).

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

- `autobuild/steps/TVSP2S05.md` (the sections named above)
- `autobuild/reports/TVSP2S05b.md` (`Failed:`, `Limits:`, `Slowest tests:`)
- `docs/HOWTO.md` ("Write a test that runs beside the whole suite"); then only the files you repair
  and their helpers

## Owns

- the test files named above and their test helpers (`packages/*/test/**`, `apps/client/test/**`),
  `packages/*/src/testing.ts`; non-sensitive product source only behaviour-identical and listed
- `docs/DECISIONS.md`: `- TVSP2S05c: …` lines (one per file: cause, repair, seconds before and after)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: the sensitive product sources,
`vitest.config.ts`, the verify runner, `tools/db/*.mjs`, the harness, the count tool and its baseline,
`.env.test*`, frozen contract files, `tools/accept/`, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes the baseline and `Failed:` of TVSP2S05b. With TVSP2S05, TVSP2S05b and TVSP2S05d this is
  the part the chain session may land first as a repair of main.

## Done when

- `node autobuild/checks/report-lines.mjs TVSP2S05c --repaired 8 'Not repaired:' 'under-load: ' 'For the
  chain session:'` passes: one `Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s` line per file
  (alone), the `under-load:` summaries, `Changed product files:`, `Changed sensitive files:`.
- `node autobuild/checks/step-files.mjs TVSP2S05c <the eight files of the plan's check>` passes, and with
  `--split`: every test passes, none of main's titles, assertions or baseline names is gone.
- `node autobuild/checks/verify-line.mjs TVSP2S05c …` (the plan's check) passes on your full run.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- Each of the first three tests passes 20 of 20 under load (the three `tools/test/under-load.mjs`
  commands of the gate); run each yourself with `--runs 5` first, the gate runs the 20.
- `docs/DECISIONS.md` ends with your lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer): compare each changed file with main's version
(`git diff $(node autobuild/checks/base.mjs) -- <file>`): every procedure, poll, script, case and
assertion still there and checking the same thing; calls run together cannot hide an order the test
was about; each `Assertion reworded:` line is true; no work moved into a hook to get under a limit.
Look hardest at `request-path.test.ts` and `feed/memory.test.ts` (the statement counters still see
every connection). Run the changed files with `step-files.mjs`; not the full verify or the harness.
A fix of yours after the full run is fine: the line stays tied to the build. Run clean-db last.

## Out of scope

- `sql-isolation.test.ts` (TVSP2S05d); split-only failures, old rows, idle pools (TVSP2S05e); the
  layout (TVSP2S06); `coord.test.ts` (pull request 115).
