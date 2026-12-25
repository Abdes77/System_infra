# Plan review of track TS10S (22 December 2026)

Three read-only critics (completeness and architecture; step design; model, effort and cost) read the plan;
their findings were checked against the code and applied to `plan.json`, the briefs and `SPEC.md`.

## The hold after TS10SS03

1. When `TS10SS03` is closed: `node autobuild/ab.mjs pause "waits for TS10A in main"`.
2. When the chain session says that TS10A is in main: `git fetch origin main && git merge --no-edit
   origin/main`, `pnpm install`, then rules 5, 6, 8 and 10 of `CHAIN.md` ("Rules that keep parallel tracks from
   colliding").
3. Compare the briefs of `TS10SS04` to `TS10SS06` with the merged code, correct them, `validate`.
4. `node autobuild/ab.mjs resume`, then `next`.

The check for migration 3300 in the gates of `TS10SS04` to `TS10SS07` is only the safety net.

## Merges of main

If a merge of `main` had a conflict in `roles.ts`, `contract.ts`, a `record-type-moves*` file, `audit.ts`, the
gate or migration 3310, an agent that did not resolve it reviews that resolution on `fable` at `high`
(fallback as below), before the track reports ready.

## Fable

Section 13 of `COORDINATION.md` (22 December 2026, branch `claude/fervent-bell-si90zv`) replaces "no Fable" in
`CHAIN.md` and in `CHAIN_C.md`, difference 4, for this track. It says that Fable is required for, and only for:

> 1. the independent review, before the merge, of a change to **tenant isolation, sign-in or
>    permissions** (`docs/REQUIREMENTS.md` section 12), which includes each user's own fields and
>    pages (part 47) and what the assistant may do for a user (part 46);
> 2. the review of code that **moves or limits money**: charges, advertising spending limits,
>    prices applied by a test;
> 3. the review of the **guards** of parts 43 and 44: the hard limits, the check before a version
>    acts, and the automatic return to the previous version;
> 4. one review of the **design of a new part** before it is cut into tracks.

> A chain starts a Fable review only while its account's Fable usage for the week is under 70 %; above that the
> review is written to `autobuild/FABLE_OWED.md` with the track, done on Opus so that the merge does not wait,
> and done again on Fable after the reset.

In this track that is one review: `TS10SS05`'s, which covers the permission change of `TS10SS01` to
`TS10SS05`, because the branch reaches main as a whole.

How the orchestrator does it:

- Before it starts a review that `ab.mjs` prints for `fable`: read the week's Fable usage from this session's
  rate-limit events (`list_events`, `kinds: ["rate_limit_event"]`, `rate_limit_info.usageScopes.*.utilization`).
- No reading: start it on `fable`. Under 70 %: start it on `fable`.
- At 70 % or more, or when the Fable agent ends on a usage limit: start the same printed agent on `opus` at
  `high`, and before the gate append the line to `autobuild/FABLE_OWED.md`: TS10S, the step, what Fable was to
  do, the commits.
- Retry ladder: a build of any step, or a third review try of `TS10SS01`, `TS10SS03`, `TS10SS04` or `TS10SS06`,
  that the script prints for `fable` runs on `opus` at `high`. No owed line.

These are the only exceptions to "do not change the model".

## Verify after a review

`RULES.md` (environment) calls `pnpm verify` "about four minutes"; on this machine it takes 15 to 23. A reviewer
who changed code, tests or documents runs it once to its end and writes the line `Verify: exit 0`; one who
changed nothing outside `autobuild/reports/` writes the line `No changes needed.` and runs only the step's own
tests. The gates of `TS10SS01`, `03`, `04` and `05` check it. `TS10SS06` has no full verify: `TS10SS07` follows
with one.

## Findings and what was done

| Finding | Done |
| --- | --- |
| A. `excluded.requested_at` is older than the wait | Applied, with one correction: `reported_at` is `now()` of the report's transaction, so it lies before `excluded.requested_at` too and the proposed comparison would pass with the fault (measured on PostgreSQL 16). The test also compares with a `clock_timestamp()` read by the holder just before its commit, while `prepare` is seen waiting |
| B. Title shared with TS10SS03's test | Applied: "store: every state against every request" |
| C. Nothing holds the run | Applied: `SPEC.md` "Where the track starts" and above |
| D. Room for K1 and K2 | Applied in TS10SS06, timeouts only. The brief asks 1.5 times; the gate, which measures once more on a possibly slower moment, fails under 1.3 times. TS10SS07 keeps `tools` protected: it changes nothing there |
| E. One permission review over the whole change | Applied: TS10SS05 fable, "For the reviewer"; TS10SS01 opus high; TS10SS02's reason corrected |
| F. Fable rule where the orchestrator reads it | Applied: above and one line in `docs/DECISIONS.md` |
| G. Verify proof after a review | Applied in briefs and gates. `RULES.md` itself is not edited (this planning task may not); the right time stands in the briefs and above |
| H. Interface for TS10B, runbook facts | Applied: TS10SS04 (DECISIONS), TS10SS08 (ARCHITECTURE, RUNBOOK) |
| I. Year 0000 in a cursor | Applied; confirmed on PostgreSQL 16 ("date/time field value out of range") |
| J. Time the procedure, no clock in the normal suite | Applied: `store.slow.test.ts` and `procedures.slow.test.ts` with `ERP_SLOW_TESTS=1`; a plan assertion stays in the normal suite; KPI KTS10S1 is the procedure's time |
| K. Order after the join; scratch connections | Applied; `withConn` does open `erp_test` |
| L. Exact titles for 3310 and the contract block | Applied, required in the gate |
| M. Refused settings input | Applied: `test/record-type-moves/inputs.ts`, `REFUSED_SETTINGS` |
| N. Titles in TS10SS06, no verify there | Applied: all 35 role and procedure titles are required |
| O. Long suites once | Applied: the gate checks fresh records; K3, K5, K6 and K7 need a fresh run, and a verdict in the report |
| P. Sharper greps, shorter reading | Applied |
| Q. `SPEC.md` note, design section 11 | Applied |
| R. This file | Applied |

## The validator's warnings

- No step of kind "harden": the track is seven procedures; races, a failing audit write, crafted cursors and
  the tenant boundary have named tests in TS10SS03 to TS10SS06, and TS10SS05 has the independent review.
- The last step is "docs", not "accept": the spec and `CHAIN.md` put the documents after the acceptance run,
  because they carry its readings.

## After the merge of main (24 December 2026)

The briefs of `TS10SS04` to `TS10SS08` and their entries in `plan.json` were compared with the merged code. No
requirement, test title, count or named test changed. What did:

- **All.** They start now. Migration 3300 is as the briefs assume; no later migration changes its tables. Line
  numbers, places and the time of `pnpm verify` (23 to 31 minutes) are the present ones. "No screen" stays: the
  page is track TUI20 of part 59 (steps 8 and 9, waiting for this track), so builder rule 16 is met there.
  Files of TS10B, which another chain builds, are named as not to be touched.
- **TS10SS04.** `auditListQuery` is in `packages/db/src/logs.ts`; `withConn` opens another database when it is given
  an environment. Tried on `erp_test`: a cursor time given as text keeps its microseconds as `$n::timestamptz`.
- **TS10SS05.** The title of the contract test lists the groups too; exact places of the new entries; which walking
  tests need none. The review stays on `fable` at `high`.
- **TS10SS06.** Finding D (room for K1 and K2) no longer holds: board orders 327 and 402 forbid any track to
  change these limits, and order 461 says that the acceptance budget is full. The part is gone, with the two
  gate checks on changed timeouts; the gate now fails when anything under `tools/` changed.
- **TS10SS06 and TS10SS07, K1 and K2 stopped on time alone.** The suite is run once more directly to its end, both
  readings are recorded, the step reports "missed on time, complete run passed". Both gates accept such a
  record only for `kpi:k1` and `kpi:k2`, only with `timedOut: true`, and only after their own complete run with
  `--gate` exits 0. A failing case never passes. The gate commands were tried with made-up records.
- **TS10SS07.** On a new container K3 is seeded by a direct run first; the floor of `test:e2e` is 191.
- **TS10SS08.** The page waits for TUI20, not for mock-ups; the line of `UI_DEFERRED.md` keeps its old step id,
  because row 186 of the part 59 design names it.

Left as they are, outside this correction: `SPEC.md`; the `kpis` block of `plan.json`, whose lines for K1 and K2
still say `--strict` (the rule above decides); `docs/design/**`. `test:e2e`, `test:a11y`, `check:selftest` and
`kpi:k4` stay strict on time as well: `test:e2e` read 2,089.5 s of 2,400 s.
