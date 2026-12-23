# Spec of track TIMPCP: people of the old system and who owns what

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track lists the people of the old system, matches them to
members, and gives records and person fields to them, also when they join later. Step ids are
`TIMPCPS01` to `TIMPCPS11`. Migration `4011`; `4012` to `4019` are free for repairs. No
online step. Branch `claude/final-build-timpcp`. Needs: TIMPS and TIMPCO in `main`. The chain rules
are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `setRecordOwner` (TIMPCO) changes an owner. This track is its first and only caller.
- TIMPS loads records as the importer; its `prepareRow` leaves a person field empty with
  `unknown_person` when the address is no member's, or when the source names people by id.
- Inviting exists: `members.invite`. T12D changes `procedures/members.ts`: do not touch it.
- `tenant.intake_source_info` (TIMPS1) holds the `users` of a connected platform once TIMPVW is merged;
  this track fills it in its tests (P25).
- The event `member.add` with `{ id, userId }` is written when an invitation is accepted.
- `listTenantMembers`, `tenantMember` and `normalizeEmailKey` exist.

## Requirements

- **Q40.528 Tables.** `intake_people` and `intake_waiting` as section 3; the kind `people` is in core's `4000`.
- **Q40.529 The list.** Gathered at the end of a preview as 5.2, step 1; at most 2,000 people, then
  `too_many_people` as a notice of the run.
- **Q40.575 People of a platform.** `users` of source info fill the list with name, address, activity and
  old role; an existing row keeps its state; an item of a wrong shape is passed over and counted.
- **Q40.530 Procedures.** `intake.people.list`, `.save`, `.start` as 4.3, `mayHandOver` included.
- **Q40.531 Inviting stays outside.** No code here creates an invitation, names a role as a suggestion or
  answers whether an invitation exists (P16).
- **Q40.532 Known members at once.** `prepareRow` fills a person field from the list, by id too.
- **Q40.533 What waits.** Written in the commit that settles a batch, `settleRun` included, as 5.2, step 3: owners only for
  records the intake created. The record store refuses every other hand-over itself (P13).
- **Q40.534 The run.** `intake.people` as 5.2, steps 4 and 5: fields first, then the owner; ledger rows
  `handed` before the writes; `writtenBy` and link versions after them; new command ids in a later run
  (section 3, Ledger).
- **Q40.535 Joining.** `intake.joined` on `member.add` as 4.5; only people marked "asked" (P17); the member is found
  by the payload's `userId`. A run
  that is active or paused delays it; the daily sweep starts what is due.
- **Q40.536 Somebody else wins.** A filled field or another owner is never overwritten (P15).
- **Q40.537 Quiet.** The writes start no workflow, as the load's (C5).
- **Q40.538 Undo and a later import** treat records changed by a people run as unchanged.
- **Q40.539 Clean-up.** 90 days, as section 3; undone records leave no waiting row.
- **Q40.540 Isolation and permissions.** K1 rows; attack cases 44 to 52; K2 cases for a person field.
- **Q40.541 No personal data beside the two tables.** No name or address in a run, audit entry, event or
  log line.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1, K2 | whole; cases 44 to 52 refused | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| KIMP41 owners | 100 % of records with a known owner have that owner or a listed reason; stopped at 50 seeded points: 0 doubled writes | `pnpm test packages/server/test/intake/people.test.ts` |
| KIMP43 speed | 10,000 owners set within 20 minutes of job time | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/people.slow.test.ts` |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing until `intake.core` is on. Then records imported for a colleague become theirs after the load,
or when they join. `updated_at` of the record moves; its history shows no line, since no field changed.

## Independent review

Step TIMPCPS10, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPCP points of section 6. It decides who becomes an owner: the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Sending invitations, choosing roles, creating members. Teams and org units of the old system.
- Asking a platform for its users (TIMPVW).
- Any screen: the line of section 7a marked [TIMPCP] goes to `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

P14 to P18 and P25 of the design, with their reasons there. An inactive person of the old system is listed and not proposed for an invitation.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPCPS01 | What exists | build | A report: where TIMPS settles a batch, `prepareRow`, the constraint on `intake_runs.kind`, who writes `member.add` | sonnet, medium | opus, medium | Q40.528 |
| TIMPCPS02 | Tables | build | `4011_intake_people.sql` and its lists | sonnet, medium | opus, medium | Q40.528 |
| TIMPCPS03 | Attack cases first | test | `test/isolation/intake-people.test.ts`, `isolation-inputs`, `isolation-jobs`; they fail until S04 to S08 | opus, high | opus, high | Q40.540 |
| TIMPCPS04 | The list and its procedures | build | `intake/people.ts`, contract, procedures, one call at the end of a preview | opus, high | opus, high | Q40.529 to Q40.531, Q40.575 |
| TIMPCPS05 | Known members and what waits | build | `intake/waiting.ts`; one call each in `prepareRow` and in the settling | opus, high | opus, high | Q40.532, Q40.533 |
| TIMPCPS06 | The run | build | `intake/owners.ts`, `jobs/intake-people.ts`; TIMPCO's list of callers | opus, high | opus, high | Q40.534, Q40.536, Q40.537 |
| TIMPCPS07 | Joining | build | `intake.joined` | opus, high | opus, high | Q40.535 |
| TIMPCPS08 | Undo, second import, clean-up | build | Tests with TIMPS2's undo if merged, else at the link; the line in `intake.sweep` | opus, high | opus, high | Q40.538, Q40.539, Q40.541 |
| TIMPCPS09 | Stops and speed | test | The 50 seeded stops; the slow test | opus, high | opus, high | Q40.534 |
| TIMPCPS10 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.528 to Q40.541, Q40.575 |
| TIMPCPS11 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, UI_DEFERRED, DECISIONS; the "ready" message with its `Deploy:` line (one additive migration, no variable) and the deleted-files reading | sonnet, medium | opus, medium | all |

Order: as numbered.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
