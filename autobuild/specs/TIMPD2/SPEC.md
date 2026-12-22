# Spec of track TIMPD2: importing into a workspace that already has records

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-changes.md` ("the
design" below): D2 to D10, D15, sections 3 (`4040`), 4.3, 5.1, 5.2 and 9. This track puts the
decisions of TIMPD1 into the preview and the load, for files and for connected sources, and keeps
what a person must decide. Step ids are `TIMPD2S01` to `TIMPD2S10`. Migration `4040`; `4042` is
free for a repair. No online step. Branch `claude/final-build-timpd2`. Needs in `main`: TIMPDW,
TIMPD1, TIMPS (with TIMPS1), TIMPK. **Not T09F.** The chain rules are `autobuild/CHAIN.md` with the
differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPS: the preview `keys` then `check`, `prepareRow` (C8), the hand-over, and settling in a commit of its own
  (`settleRun`, `writtenBy`); a changed record is skipped as a whole (C11); a plan with `match.by = 'field'` is refused with
  `match_by_field_not_ready`.
- TIMPDW: a stored line may carry `version`. TIMPD1: `packages/server/src/intake/decide/`.
- T09F may or may not be in `main`. Its `match_field_id` stays null on every batch made here.

## Requirements

- **Q40.615 Table and columns.** `4040` as section 3 with exactly those columns, checks and indexes,
  protected, with its restore classes; the hook `intake.stop` closes open holds and empties their
  rows; two entries in `REPLAY_REQUIRED`.
- **Q40.616 The plan's new members.** `match.also` and `PlanField.wins` in `@erp/intake` (schema,
  `planIssues`), both optional; plans saved before stay valid; new codes
  `match_type_not_supported` and `type_too_large_to_match`; the server drops
  `match_field_not_indexed`; the limit counts only records the person can read.
- **Q40.617 Holders.** The phase `holders` as D9 and 5.1: with the person's store, bounded slices,
  the same after a stop; only for objects with a row without a link and a field match; hashes only.
- **Q40.618 Matching in the preview.** 5.1: link first; a holder is read and compared again before
  use; a name field only suggests; in an object without ids a corrected row finds its record and the
  link moves (D7), but never in a run of decisions; a key with a taken and a free holder is held; outcomes, reasons, counts and per-field numbers of D6; every row
  still ends in one of the four outcomes.
- **Q40.619 Field by field in the load.** 5.2: decided again just before writing; only `take` fields
  change; every other field keeps the value stored now; columns whose value would not survive
  leave the batch (D10).
- **Q40.620 A refused row.** `conflict` goes back to `open` with its command id and is decided again; the
  third refusal makes a hold `retry`. `changed_during` is 0 in every test.
- **Q40.621 The last look.** For rows taken for new and an indexed match field, one more look before
  the hand-over; a holder found then is treated as a match and the row decided again.
- **Q40.622 Links and bases.** 5.2: a link's `field_hashes` moves as the table of D5 says; a match
  without a change makes the link and writes no version. `source_changed_at` of a link moves only when
  nothing of the row waits. `content_hash` is no shortcut once `field_hashes` is there. The core's
  `settleRun` writes holds and bases too for a run that was cut off (a test stops one there).
- **Q40.623 Holds.** Written in the commit that settles the row (5.2: one of the core's two); at most
  20,000 open a project (`too_many_questions`); one per source row, the newest
  row; `holds.list` shows only what the person may read at that moment.
- **Q40.624 Deciding and applying.** `holds.decide` and `holds.apply` as 4.3 and D15; at most 200 in
  one call or one rule for all of a kind; nothing is written but by the run. The run takes the hold's
  `source_key`; a record changed since the hold's `record_version` is asked again (D15).
- **Q40.625 Never merged.** No code path of the intake writes two records into one or deletes a
  record because of a match; a test counts records before and after for every kind of hold.
- **Q40.626 Feature key.** `intake.matching`, off, needs `intake.core`; with it off everything
  answers and writes as TIMPS built it.
- **Q40.627 Clean-up.** Match keys go when the preview ends; match keys and holds in `intake.sweep`
  (D18), with `field_hashes` and `content_hash` of the links; removing a project removes both;
  `markStagingStale` closes holds, empties their rows and the hashes (section 3).
- **Q40.628 Undo.** Undoing a load that updated matched records puts the values back (TIMPS2, if in
  `main`; else its marked line) and sets their bases (D19).
- **Q40.629 Isolation and permissions.** K1 rows for the two tables, three procedures and the changed
  jobs; attack cases 1 to 8, 10, 28 to 31, 33 (its procedures) and 34 (its part) of section 9; the K2 cases for links by a field.
- **Q40.630 Speed.** KIMP55, holders.
- **Q40.631 No personal data beside staging and holds.** The search of TIMPS1's Q40.113 also covers
  match keys, link hashes, decisions, audit entries, events and logs.
- **Q40.632 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP50 matching | 5,000 rows against 5,000 records: 100 % of the certain pairs, 0 wrong links, 0 doubled | `pnpm test packages/server/test/intake/match.test.ts` |
| KIMP1 | every row ends as created, updated, unchanged or skipped with a reason, also with matches | TIMPS's command |
| KIMP55 speed, holders | 100,000 records within 3 minutes of job time | `pnpm kpi:intake --gate` |
| K1, K2, K3, K6 | whole; not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing: the key is off and there is no screen.

## Independent review

Step TIMPD2S09, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPD2 points of section 9. The track changes existing
records and may tell of records by a match, so it does not merge without the review.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- The schedule, deletions, cut-over (TIMPD). Scheduled imports, `match_field_id` and
  `connectorRows` (T09F). Joining two records that are here.
- Any screen (builder rule 16): the lines of section 8 marked [TIMPD2] go to
  `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

D1 to D10 and D15 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPD2S01 | What exists, plan members, key | build | A report comparing the merged TIMPS with the design's names; `match.also`, `wins` in `@erp/intake`; the feature key with its lists | sonnet, high | opus, high | Q40.616, Q40.626 |
| TIMPD2S02 | Tables | build | Migration 4040, `tenant-tables.ts`, `schema/tenant.ts`, `test/tenant-rows.ts`, client-role extras, counts, the restore hook | opus, high | opus, high | Q40.615 |
| TIMPD2S03 | Attack cases first | test | `test/isolation/intake-changes.test.ts` (the cases of Q40.629), inputs, the K2 cases; `match.test.ts` with a world of records; they fail | opus, high | opus, high | Q40.629 |
| TIMPD2S04 | Holders | build | `intake/holders.ts`, the phase in `preview.ts`, the reading of KIMP55 | opus, high | opus, high | Q40.617, Q40.630 |
| TIMPD2S05 | The preview decides | build | `rows.ts`, `preview.ts`, `contract/intake/` answers, `checkPlan` | opus, high | opus, high | Q40.618 |
| TIMPD2S06 | The load writes by field | build | `hand-over.ts` (`version`, columns left out, the last look), `settle.ts` (bases, refusals) | opus, high | opus, high | Q40.619 to Q40.622, Q40.625 |
| TIMPD2S07 | Holds | build | `intake/holds.ts`, `procedures/intake/holds.ts` and contract; runs from decisions | opus, high | opus, high | Q40.623 to Q40.625 |
| TIMPD2S08 | Clean-up, undo, no personal data | build | `intake-sweep.ts`, `projects.remove`, bases on undo, the search test | opus, high | opus, high | Q40.627, Q40.628, Q40.631 |
| TIMPD2S09 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.615 to Q40.631 |
| TIMPD2S10 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE (tables, intake), HOWTO, HUMAN_TODO, DECISIONS, BUILD_REPORT, UI_DEFERRED; the "ready" message with its `Deploy:` line (one additive migration, no variable) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `pnpm test packages/intake packages/config`; `pnpm check` |
| S02 | `pnpm db:migrate`; `pnpm test packages/db/test/tenant-tables.test.ts`; the restore tests of `packages/server-admin` |
| S03 | `node tools/verify.mjs --only typecheck`; the cases run and fail, listed in the report |
| S04 | `pnpm test T/intake/holders.test.ts`; `pnpm kpi:intake --gate` |
| S05 | `pnpm test T/intake/preview.test.ts T/intake/match.test.ts`; cases 1 to 4, 28 and 29 |
| S06 | `pnpm test T/intake/hand-over.test.ts T/intake/settle.test.ts` (T06C's real job); cases 5, 6 and 10 |
| S07 | `pnpm test T/intake/holds.test.ts`; cases 7, 8, 30, 31 and 33 |
| S08 | `pnpm test T/intake/sweep.test.ts T/intake/undo.test.ts` and the search test; case 34 |
| S09 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S10 | the commands in its row |

Order: as numbered. The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).
