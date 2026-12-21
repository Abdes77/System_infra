# Spec of track TIMPS2: undo of an import

Part 40 (`docs/design/part-40.md`), the second of three tracks of the intake core. The detailed
design is `docs/design/part-40-core.md` ("the design" below; section numbers are its). This track
takes back what one load wrote and lists what it had to keep. Step ids are `TIMPS2S01` to
`TIMPS2S07`. Migration `4006` only if one is needed. No online step. Branch
`claude/final-build-timps2`. Needs: TIMPS1 in `main`; not T06C and not TIMPS, beside which it can be
built. The chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPS1 made `intake_runs`, `intake_links` and `intake_writes` (the ledger) with the columns undo
  needs, and the mark, which covers `undo_command_id`.
- The record store has `remove`, `update` and `history`, but no restore of a deleted record and no
  revert. `packages/records/src/store/links.ts` has the private `blockedBy` to follow.
- No load exists yet. The tests make one with `test/intake/loaded-run.ts`: it writes records
  through the store with command ids, and the run, links and ledger rows as section 5.4 describes.
  TIMPS runs the same proof over a real load (Q40.143).
- Files shared with TIMPS, one line each: `contract/intake/index.ts`, `intake/jobs.ts`, the
  isolation inputs, `docs/ARCHITECTURE.md` section 10. Whoever merges second keeps both lines.
- `pnpm verify` takes 1,150 to 1,370 s on a track's machine.

## Requirements

- **Q40.160 Is something pointing at it.** `isPointedAt` in `@erp/records` as 5.6: any delete rule,
  live records only, itself not counted, yes or no only.
- **Q40.161 Start.** `intake.undo.start` with the refusals of 5.6.
- **Q40.162 Created records** are removed newest first, only at the version the import left and
  only when nothing points at them (C19). No `clear` or `cascade` rule is ever set off by undo.
- **Q40.163 Updated records** get their old values back; later changes to other fields stay; a
  later change to the same field keeps the record as it is.
- **Q40.164 Kept records** have one of the reasons of 5.6 and are listed by `intake.undo.kept`,
  only as far as the person may read them.
- **Q40.165 Once, and quiet.** A stop at any point and a second run write nothing twice; no
  workflow starts from an undo unless the run was set to.
- **Q40.166 After undo.** Links of removed records are gone, a new preview offers the rows as new,
  and an earlier load of the project can be undone next.
- **Q40.167 Rights.** Undo acts with the person's rights of the moment; attack case 12 and the undo
  part of cases 1, 5 and 13 of section 6; the K2 matrix for undo in a file of its own,
  `packages/permissions/test/matrix/part-40-undo.test.ts`.
- **Q40.168 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP6 undo | counts per type and every value of the records there before equal those before the run, over 2,000 records of three types with references, 30 seeded stops | `pnpm test packages/server/test/intake/undo.test.ts` |
| K1, K2 | whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K6 | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing while `intake.core` is off. With it on, an import can be taken back for 30 days after it
finished.

## Independent review

Step TIMPS2S06, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`): the TIMPS2 points of section 6 of the design. Undo deletes records from
a job, so the track does not merge without it.

## Frozen clauses changed

None. `isPointedAt` adds an export and changes no clause of `docs/contracts/records.md`.

## Out of scope

- Undo of new types and fields (TIMPC) and of a run of changes (TIMPD).
- Bringing back records a person deleted. Any screen (builder rule 16): the line of section 7
  marked [TIMPS2] goes to `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

C19 and C5 of the design. Only the newest load that is not undone can be undone, so that the old
values in the history are the ones that stood before it.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPS2S01 | What exists, and a loaded run | test | A report of what is reused, no new npm package (rule 14); `test/intake/loaded-run.ts`; the attack cases and matrix of Q40.167, failing until S05 | opus, high | opus, high | Q40.167 |
| TIMPS2S02 | `isPointedAt` | build | The function, its export, its tests with every delete rule | opus, medium | opus, high | Q40.160 |
| TIMPS2S03 | Undo of created records | build | `intake/undo.ts`, `jobs/intake-undo.ts` | opus, high | opus, high | Q40.162, Q40.165 |
| TIMPS2S04 | Undo of updated records | build | The old values from history, merge and refusal | opus, high | opus, high | Q40.163, Q40.166 |
| TIMPS2S05 | Procedures and the list of the kept | build | `contract/intake/undo.ts`, `procedures/intake/undo.ts`; the notice, if TIMPS has not added its kinds yet: both kinds as 4.4; KIMP6 | opus, high | opus, high | Q40.161, Q40.164 |
| TIMPS2S06 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.160 to Q40.167 |
| TIMPS2S07 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, HOWTO ("Undo a bulk write"), DECISIONS, UI_DEFERRED; the "ready" message with its `Deploy:` line (nothing, unless 4006 was used) and the deleted-files reading | sonnet, medium | opus, medium | all |

Order: as numbered. The gates of the build steps are the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report line
`Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).
