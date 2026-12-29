# Spec of track TIMPS2: undo of an import

Part 40 (`docs/design/part-40.md`), the second of three tracks of the intake core. The detailed
design is `docs/design/part-40-core.md` ("the design" below; section numbers are its). This track
takes back what one load wrote and lists what it had to keep. Step ids are `TIMPS2S01` to
`TIMPS2S07`, with `TIMPS2S02b` and `TIMPS2S05b`. One migration, `4007_intake_writes_record` (`4006` is TIMPS1's, `4008` is
kept for TIMPS). No online step. Branch
`claude/final-build-timps2`. Needs: TIMPS1 in `main`; not TIMPS, beside which it can be
built. The chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPS1 made `intake_runs`, `intake_links` and `intake_writes` (the ledger) with the columns undo
  needs, the mark, which covers `undo_command_id`, and `writtenBy` and `settleRun` (5.4), which the
  job calls first.
- The record store has `remove`, `update` and `history`, but no restore of a deleted record and no
  revert. `packages/records/src/store/links.ts` has the private `blockedBy` to follow.
- No load exists yet. The tests make one with `test/intake/loaded-run.ts`: it writes records
  through the store with command ids, and the run, links and ledger rows as section 5.4 describes.
  TIMPS runs the same proof over a real load (Q40.143).
- Files shared with TIMPS, one line each: `contract/intake/index.ts`, `intake/jobs.ts`, the
  isolation inputs, `docs/ARCHITECTURE.md` section 10. Whoever merges second keeps both lines.
- A whole `pnpm verify` takes 2,900 to 4,300 s on a track's machine (docs/DECISIONS.md, 25 to 29 December 2026).

## Requirements

- **Q40.160 Is something pointing at it.** `isPointedAt` in `@erp/records` as 5.6: any delete rule,
  live records only, itself not counted, yes or no only.
- **Q40.161 Start.** `intake.undo.start` with the refusals of 5.6.
- **Q40.162 Created records** are removed newest first, only at the version the import left and
  only when nothing points at them, asked directly before each delete (C19). Test: a record another
  record points at with `block`, `clear` and `cascade` in turn is kept, and the pointing record keeps
  its version.
- **Q40.163 Updated records** get their old values back; later changes to other fields stay; a
  later change to the same field, or more than 50 later saves, keeps the record as it is. Computed
  and numbered fields are not written back; an update that changed nothing is counted as undone
  without a write.
- **Q40.164 Kept records** have one of the reasons of 5.6 and are listed by `intake.undo.kept`,
  only as far as the person may read them.
- **Q40.165 Once, and quiet.** A stop at any point and a second run write nothing twice, also when
  the command log was emptied in between; an undo that failed or was cancelled can be started again
  and finishes; no
  workflow starts from an undo unless the run was set to. The job yields between slices (4.5).
- **Q40.166 After undo.** Links of removed records are gone, a new preview offers the rows as new,
  and an earlier load of the project can be undone next.
- **Q40.167 Rights.** Undo acts with the person's rights of the moment; attack cases 12 and 18 (the undo half)
  and the undo part of cases 1, 5, 13 and 16 of section 6; the K2 matrix for undo in a file of its own,
  `packages/permissions/test/matrix/part-40-undo.test.ts`.
- **Q40.168 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP6 undo | counts per type and every value of the records there before equal those before the run, over 2,000 records of three types with references, 30 seeded stops | `pnpm test packages/server/test/intake/undo.test.ts` |
| K1, K2 | whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K6 | at target; beside the reading of the start, row `TIMPS2START` (p95 103.7 ms, shell 344.84 kB) | `K6_STEP=TIMPS2S07 pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing while `intake.core` is off. With it on, an import can be taken back for 30 days after it
finished.

## Independent review

Step TIMPS2S06, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`): the TIMPS2 points of section 6 of the design. Undo deletes records from
a job, so the track does not merge without it.

## Frozen clauses changed

None. `isPointedAt`, `liveAmong` and `writesSince` add exports and change no clause of `docs/contracts/records.md`.

## Out of scope

- Undo of new types and fields (TIMPC) and of a run of changes (TIMPD).
- Bringing back records a person deleted. Any screen (builder rule 16): the closing report of S07 names the
  undo screen (the line of section 7 marked [TIMPS2]) to the chain session; `autobuild/UI_DEFERRED.md` gets no row.

## Decisions taken by default

C19 and C5 of the design. Only the newest load that is not undone can be undone, so that the old
values in the history are the ones that stood before it.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPS2S01 | What exists, and a loaded run | test | A report of what is reused, no new npm package (rule 14); `test/intake/loaded-run.ts`; the attack cases and matrix of Q40.167, failing until S05 | opus, high | opus, high | Q40.167 |
| TIMPS2S02 | Three questions about records | build | `isPointedAt`, `liveAmong`, `writesSince`, their exports and tests | opus, high | opus, high | Q40.160, Q40.163 |
| TIMPS2S02b | The mark of undo's own write, and the index | build | The rule in `mark.ts`; migration 4007 | opus, high | opus, high | Q40.165 |
| TIMPS2S03 | Undo of created records | build | `intake/undo.ts`, `jobs/intake-undo.ts` | opus, high | opus, high | Q40.162, Q40.165 |
| TIMPS2S04 | Undo of updated records | build | The old values from history, merge and refusal | opus, high | opus, high | Q40.163, Q40.166 |
| TIMPS2S05 | Starting an undo, and the list of the kept | build | `contract/intake/undo.ts`, `procedures/intake/undo.ts`; every attack case green | opus, high | opus, high | Q40.161, Q40.164, Q40.167 |
| TIMPS2S05b | The notices, and KIMP6 | integrate | Both notice kinds as 4.4, `test/intake/undo.test.ts` | opus, high | opus, high | Q40.162, Q40.163, Q40.165 |
| TIMPS2S06 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.160 to Q40.167 |
| TIMPS2S07 | Acceptance and documents | accept | One whole `pnpm verify` to its end, judged by the track's gate script, in place of the suite `verify` of `accept:run`, which stops at 1,000 s; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, HOWTO ("Undo a bulk write"), DECISIONS; the "ready" message with its `Deploy:` line (migration 4007) and the deleted-files reading | sonnet, medium | opus, high | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `node tools/verify.mjs --only typecheck`; the new cases run and fail for the missing procedures, listed in the report |
| S02 | `pnpm test packages/records/test/links-pointed.test.ts packages/records/test/writes-since.test.ts` |
| S02b | `pnpm test T/intake/mark.test.ts packages/db/test/intake-tables.test.ts` |
| S03 | `pnpm test T/intake/undo-created.test.ts` |
| S04 | `pnpm test T/intake/undo-updated.test.ts` |
| S05 | `pnpm test T/intake/undo-start.test.ts T/isolation/intake.test.ts`; `pnpm kpi:k2 --gate` |
| S05b | `pnpm test T/intake/undo.test.ts` |
| S06 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S07 | the commands in its row |

Order: as numbered. The gates of the build steps are the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report line
`Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8), which `autobuild/steps/timps2-gate.mjs` writes after it has judged a
detached whole run of exactly these files.
