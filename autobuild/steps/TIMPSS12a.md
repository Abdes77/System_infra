# TIMPSS12a · The independent review

## Outcome

Somebody who did not see the work has tried to break the rights and the isolation of preview, load and report, and what they found is repaired with a test each.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, "Requirements" and "Decisions"; the design section 6, "What the independent reviewer examines", TIMPS; docs/REQUIREMENTS.md section 12; docs/contracts/permissions.md
- The whole change: `git diff origin/main...HEAD -- packages apps tools`. Read it before any report. The reports only after your own findings are written down. A shallow clone cannot show it: `STATUS: BLOCKED`, the session makes the clone whole

## Owns

- packages/server/test/isolation/intake.test.ts and the folder isolation/intake-cases/ (the switch goes); packages/permissions/test/matrix/part-40-load.test.ts, part-40-load-oracle.ts, part-40-load-ready/; packages/server/test/intake/review-load.test.ts (new); autobuild/FABLE_OWED.md (one line)
- Repairs in this track's files, each on a line `Outside Owns:`; first ask `… owner <file>`

## Do not change

- T06C's files, frozen tests, TIMPS2's files. A test or check is never made weaker.

## Interfaces

Examine, by trying and not only by reading:

1. Whose rights a batch is written with, and when they are read: role, field, membership, a role given and taken between batches, a support session, an API key, a configuration preview.
2. The insert into `tenant.imports` against `importStart`: list each refusal of one and where the other has it, the 5 MB of `importStart` too; and both modes: does `create` or `upsert` give a role a write that `records.create` or `records.update` refuses?
3. Ids: a source that chooses them (case 6), equal ids in two projects, two workspaces, a command id that is known (TIMPS1-F3), a record id that is taken (`id_taken`).
4. Settling reads without a person's rights: does any answer, audit entry, event, error or notice carry what it read?
5. Cases 4, 5, 7, 16, 17; two people, one type, one moment; a forged event of each topic the load listens to.
6. Empty cells and defaults, cleared fields, unused columns and unmapped tables: is there a way to write or drop something the confirmation did not name? Can a link's hash belong to a row that was never written, or say `unchanged` where an update would change something (it is taken over the row as a create)?
7. Exactly once: each commit, each end, the sweep and a turn at the same moment.

8. Every answer that carries a run or its counts (`runs.get`, `runs.cancel`, `projects.get`, `projects.update`, `preview.get`, `report.get`, the notices): does it still name a field, a type or a sum hidden since the run?

Remove `ready.ts`, both ready folders and `TIMPS_CASES` (its line in `.env.example` too): every case runs always. **One** line in FABLE_OWED.md for the whole track: `| TIMPS | TIMPSS12a | whole track: isolation, permissions, the import mark (steps S02, S03, S05 to S09b), done on Opus at high | <commits> |`.

**The review on Fable** (COORDINATION section 13; chain session, 31 December 2026). An agent on Fable that did not see the work has examined the same change before this step; its findings are in `autobuild/reports/TIMPSS12a.fable.md`. Read that file only after your own findings are written down. Every MUST of it is repaired here with a test, or refuted with a test; each SHOULD is repaired or answered in `Findings:`. The steps of a fault that is also in main stay out of every file: number, area and severity only, and `Chain session:` in the report says that there is one. So the line of FABLE_OWED.md ends: `done on Fable at high before the step, repairs reviewed on Opus`; the session has the repairs read on Fable afterwards.

**Also in this step** (chain session and the review of S10, 1 January 2027):

- The red tests of the Fable review are in `/tmp/claude-0/s/347058023208/scratchpad/fable-review/packages/server/test/intake/` (`fable-load.test.ts`: `A1`, `A1b`; `fable-hidden.test.ts`: `P1`). Look at them only after your own findings. What they prove goes into `review-load.test.ts` in the style of the folder; no file named fable-* enters the repository. If the folder is gone, write them anew.
- **Quota, to be tried, not only read:** several loads of one workspace started at the same moment against one limit of `records.count`, and a load beside other creates. Does the workspace end above its limit? Repair it in the track's own files (finding 3) with a test that is red without the repair; rows already written stay, and the report and the notice say why the load ended. `Quota:` in the report gives the answer in one line: the chain session asked for it. A new code must be allowed by the contract as it is; a change of `contract/intake/{preview,load,report}.ts` is `STATUS: BLOCKED` with the exact line, because other tracks build on it. `importStart` itself is not touched.
- `KIMP4_SEED=<n>` (brief of S10): `.env.example` is yours here, so add its line and read it in `load-once.slow.test.ts` (ask `owner` first).
- `estimatedSeconds` is too low for a small load (1,000 records: says 10 s, takes 26 s): add the fixed part, if it is one constant in `preview-read.ts`.
- A repair of the load changes its mark; S13a then measures KIMP4 and KIMP5 again. Do not run them here beyond one seed.

## Done when

- The gate's `cases preview:7 preview:13 preview:16 load:2 load:4 load:5 load:6 load:16 load:17 load:18 report:14`, `matrix preview load`, `switched`, `owed`, `untouched` and `owns TIMPSS12a` pass
- `pnpm test packages/server/test/intake` passes
- `pnpm kpi:k1 --gate` (0 leaks, every procedure and job covered) and `pnpm kpi:k2 --gate` pass, after the prune
- The report has `Examined:` (the eight points, what was tried), `Findings:` (MUST, SHOULD, each with file and test, or why not), `K1:`, `K2:`, `Tenants:`, `Verdict:`
- typecheck, lint and check pass; no open MUST. The reviewer of this step reads the repairs and looks for what the eight points missed; it never runs the full verify

## Out of scope

- Undo (S11). The page (TIMPSB). New features. The full verify: S13's run covers this step.
