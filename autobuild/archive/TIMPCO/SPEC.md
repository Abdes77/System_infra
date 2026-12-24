# Spec of track TIMPCO: handing a record to another owner

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track adds one function to the record store and nothing that
calls it. Step ids are `TIMPCOS01` to `TIMPCOS06`. No migration, no feature key. Branch
`claude/final-build-timpco`. Needs: nothing unmerged. It can start today. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

Corrected when the plan was written (22 December 2026, `main` d696835a), against the code:

- The new clause is records.md **§6.17**: T12D's unmerged branch has taken §6.16 (`allows`). Where section
  6a of the design says §6.16, read §6.17.
- `update` in `write.ts` does not have to change, and nothing of it has to be copied: `computedSets` of
  `store/computed.ts` already writes changed `save` values. `write.ts` gets only the word `export`.
- `owner.ts` is no member of the store, so it must itself apply `effectivePolicy` and forget the kept totals,
  as `createRecordStore` does (`store/index.ts`).
- Case 43: `ownerId` inside `values` is refused today (`unknown_field`); beside `values` it is dropped by the
  API's input shape without an error. Both leave the owner as it is; the test pins exactly that.
- `pnpm verify` takes 1,000 to 1,570 s here, so `pnpm accept:run --only verify` would end at its 1,000 s limit.
  The acceptance step runs one full `pnpm verify` to its end instead (`autobuild/CHAIN_C.md`, differences 5, 8).
- Case 73: the stored audit and history rows hold a computed value that changed, hidden or not (permissions.md
  §4.1, records.md §6.12, §6.13), as for `update`. What must omit it is the answer, every error and
  `store.history()` for that person.
- A computed field cannot be `unique` (`packages/records/src/formula/plans.ts`), so no `save` value of an owner is.
- TIMPCOS06 is reviewed by opus at **high**, not medium: its reviewer gives the last fresh look at any repair the
  reviewer of TIMPCOS05 made.
- The KPI ids KIMP30 to KIMP33 of the design's section 9 are now KIMP40 to KIMP43, in the same order. None
  belongs to this track.

## Where the track starts

- `create` in `packages/records/src/store/write.ts` sets `owner_id` to the actor. Nothing changes it
  later (records.md §6.8).
- `update` in the same file has everything needed: `locked()` finds and locks the row and asks the
  rule; the computed `save` values; `checkRules`; `afterSave` with the condition on the new row;
  `withCommand`. The parts are shared, not copied.
- Unmerged T12D changes `packages/records/src/index.ts`, `contract.ts`, `docs/contracts/records.md` and
  `permissions.md`, but not `store/write.ts`. Add lines there, move nothing.
- The CRM's sales role may change a record only where `ownerId` is the user.

## Requirements

- **Q40.500 The function.** `setRecordOwner(deps, typeId, id, { expectedVersion, ownerId, commandId? })`
  as section 4.2, exported by `@erp/records`, in `store/owner.ts`. It is not a member of
  `RecordStore`; `RecordStoreDeps` and every existing literal of a store stay as they are.
- **Q40.501 Rights.** The actor's user is `created_by` **and** `owner_id` of the stored row, else
  `ForbiddenError`; besides, the rights of `update`, on the stored row and on the row with the new owner,
  link rules included. Nobody can take a record or hand on another person's (P13). The errors and their order are those of `update`. A person limited to own records cannot
  give one away.
- **Q40.502 The write.** One `commitChange`: owner, `version` plus 1, `updated_at`, `updated_by`; `save`
  values and rules evaluated with the new owner; a history row always, with the command id; audit action `record.owner` with
  `owner: [old, new]`; event `record.updated` with its usual payload.
- **Q40.503 Version and repeat.** `expectedVersion` must be the stored version, no merge. With
  `commandId` a repeat writes nothing and answers the record. A later `update` with an older version
  still merges.
- **Q40.504 Callers.** A test reads the sources and fails when a file outside its list imports
  `setRecordOwner`. The list is empty in this track; TIMPCP adds one file.
- **Q40.505 Contracts.** The four clauses of section 6a with their record lines in `docs/DECISIONS.md`.
- **Q40.506 Isolation and permissions.** Attack cases 40 to 43 and 71 to 74 and the K2 cases of section 6 for the
  owner.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1, K2 | whole; cases 40 to 43, 71 to 74 refused | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| Rights | over 1,000 generated roles and records it succeeds exactly when the actor made and owns the record and the `update` rule holds on both rows | `pnpm test packages/records/test/owner` |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. No part of the app calls the function yet.

## Independent review

Step TIMPCOS05, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPCO points of section 6. This is a change to permissions: the track does not merge without it.

## Frozen clauses changed

The four clauses of section 6a of the design: records.md §6.8, §6.12, new §6.17, and permissions.md
§4.3. The files of `packages/*/test/contract/` do not change; the new tests are in
`packages/records/test/owner/`. If §6.17 is taken too when the clause is written, use the next free number.

## Out of scope

- Any caller, procedure, screen or bulk hand-over.
- `ownerId` as an input of `create` or `update`.

## Decisions taken by default

P13, with its reasons in section 2. The function does not check that the owner is a member, because
the record store knows no members; the clause says that the caller did. A caller who needs more than the hand-over of one's own records (the records of a person who leaves) needs its own clause and review. The same owner again is
written like an update without values; callers compare first.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPCOS01 | What exists | build | A report that names the parts of `write.ts` that are shared, every reader of `audit_log` actions, of `owner_id` and of empty `changes` in `packages/*/src`, and what each does with an owner change | sonnet, medium | opus, medium | Q40.500 |
| TIMPCOS02 | Attack cases and role table first | test | `packages/server/test/isolation/record-owner.test.ts`; `packages/permissions/test/matrix/part-40-settings.test.ts` with its oracle; `packages/records/test/owner/rights.test.ts`; they fail until S03 | opus, high | opus, high | Q40.501, Q40.506 |
| TIMPCOS03 | The function | build | `store/owner.ts`, the shared parts of `write.ts` exported, one line in `index.ts`; tests for version, repeat, rules, `save` values, history, audit, event | opus, high | opus, high | Q40.500 to Q40.503 |
| TIMPCOS04 | Contracts and callers | build | The four clauses, `pnpm contract:record`, `callers.test.ts` | opus, high | opus, high | Q40.504, Q40.505 |
| TIMPCOS05 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole; the review of the clauses in `autobuild/reports/` | opus, high | opus, high | Q40.500 to Q40.506 |
| TIMPCOS06 | Acceptance and documents | accept | One full `pnpm verify`; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; the KPIs; ARCHITECTURE (record store), BUILD_REPORT, HOWTO ("Give a record another owner"), DECISIONS; the "ready" message with its `Deploy:` line (no migration, no variable) and the deleted-files reading | sonnet, medium | opus, high | all |

Order: as numbered.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
