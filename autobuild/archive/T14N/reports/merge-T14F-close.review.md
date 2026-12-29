# Review of the merge ebeb477eb (T14N with T14F 3fc225fca, which holds main 7e4746361)

Two problems of the joining were found and repaired in the working tree, plus one stale sentence.
Nothing was committed. No frozen contract file was changed by this review.

## Read

- The conflicts (`git show --cc HEAD`), the difference to each parent, and a line comparison of what
  each side changed since the merge base 9e49a6bf2 with what the merge holds, for every file both
  sides changed. No line of either side is lost or doubled; what differs is re-wrapped comments, the
  joined lines of tests, the measured numbers of `autobuild/kpi.json` and the new record lines.
- In full: `money/entities.ts`, `money/numbering.ts`, `packs/{apply,applied,appliers,index}.ts`,
  `procedures/audit.ts`, `records/src/store/audit-detail.ts`, the two isolation files of part 14 and
  `isolation-inputs/money.ts`. As differences: the rest of the listed files.

## Findings

1. **Serious (permissions), repaired.** `audit.list` and the audit export (second side) showed the
   values of each `money.counter.raise` row (first side) to every holder of `manageMembers`. The
   counter itself is answered only with `customize`, for a field the caller sees, and for a counter
   per record only when they can read that record. Neither side could see this alone. The detail is
   now `{}` for a reader who does not see the counter (`visibleCounterObjects` in
   `packages/server/src/money/numbering.ts`, used by `packages/server/src/procedures/audit.ts`). The
   row and its ids stay in the log. New test "numbering audit log" (list and export, four roles); it
   failed before the repair. Recorded in `docs/DECISIONS.md` and in TE-7 of `docs/THREAT_MODEL.md`.
   This is a permission change made by the reviewer: nobody independent has seen it yet.
2. **Medium (tests), repaired; reported by the coordinator during the review.** The diagnosis is
   right: the first app write of a tenant inserts its row in `hosting.tenants` (migration 3001) and
   other writes of the tenant wait for its commit. The two KN1 lock tests held that first write open.
   Three more KN1 lock cases and "two creates at once" of `numbers.test.ts` could pass on the hosting
   row instead of their own lock. `world()` of both files now commits one small write first. No
   assertion or timeout was changed.
   - Proof: with `for key share` taken out of `lockEntitiesIn` for a moment, the four KN1 cases
     that wait for the lock fail, and so do 3 cases of `numbering.test.ts` and 2 of
     `numbering-hardening.test.ts`. The source was put back (no difference). For `numbers.test.ts`
     (the counter row) no such trial was made.
   - No change needed: `numberWorkspace` commits configuration and roles through the app role first;
     `packs/hardening.test.ts` creates its entities first and counts only waits of type `advisory`.
   - Not checked: lock tests of other tracks that use `createTestTenant` (for example
     `permissions/test/org/*`, `records/test/unique/unique-build.test.ts`). They came from main
     together with the hosting table and are not part of this joining.
3. **Low, repaired.** `docs/ARCHITECTURE.md` (T14F, "For later parts") still said that `perFieldId`
   naming a `legalEntity` field is refused.

## Checked, no change needed

- **Fiscal year start.** Apart from a tenant restore (admitted in TE-7, point 3), `updateEntity` is
  the only code in `packages/*/src` that changes a stored month. It takes the entity lock, then the row `for update`, then asks both rules. `applyPack` takes
  the same two locks and writes only `country_pack_entities`; no applier is registered yet. No source
  file outside `records/src/store/numbering.ts` and `money/numbering.ts` writes a counter, again apart from a restore, which keeps the higher value. New
  test in `packs.test.ts`: with a pack applied and a fiscal counter, an allowed month is `locked`, one
  outside the pack is `locked` and `not_in_pack`, and the apply works beside the counter.
- **Procedures.** `money.numbering.*` and `money.packs.*` keep feature, scope, grant and effect.
- **Tests.** Case numbers are unique (1 to 17); no case or feature exclusion is lost.
  `part-14.test.ts` passes in file order and with the tests shuffled under seeds 7, 1, 2 and 3. The
  shuffle was within each describe; the order of the describes was not changed.
- **Records.** `tags` and `actions` do not touch numbering. Creates, imports, scheduled imports
  included, take numbers in the one `assignNumbers` of the store.
- **Contract.** `docs/contracts/records.md` 3.1, 3.2 and 6.8 hold both sides; the sha256 of the file
  is that of the record line in `docs/DECISIONS.md` and of the manifest.

## For the closing step

- `autobuild/kpi.json`: K1 says 250 of 250 procedures, the reading of the second side, without the
  two numbering procedures. It has to be measured again.
- For the first real applier (T15K, T18L): it runs under the entity's row lock. One that creates
  numbered records takes counter locks after the entity lock, while a create may hold a plain counter
  before it asks for the entity, so the two could deadlock. Also, a pack that allows fewer months can
  never be applied to an entity whose month is locked by a fiscal counter and not among them. The two
  shipped packs (SE, US) allow all twelve months, so this cannot happen today.

## Run (one file at a time, all passed after the repairs)

| File | Tests |
|---|---|
| `packages/records/test/store/numbers-entity.test.ts` | 68 |
| `packages/records/test/store/numbers.test.ts` | 65 |
| `packages/records/test/entity-field/type.test.ts` | 46 |
| `packages/server/test/money/numbering.test.ts` | 35 |
| `packages/server/test/money/numbering-hardening.test.ts` | 38 |
| `packages/server/test/money/entities.test.ts` | 32 |
| `packages/server/test/money/hardening.test.ts` | 20 |
| `packages/server/test/money/entity-field-hardening.test.ts` | 17 |
| `packages/server/test/packs/packs.test.ts` | 26 |
| `packages/server/test/packs/hardening.test.ts` | 15 |
| `packages/server/test/packs/integration.test.ts` | 3 |
| `packages/server/test/procedures/audit.test.ts` | 24 |
| `packages/server/test/procedures/audit-export.test.ts` | 17 |
| `packages/server/test/isolation/part-14.test.ts` | 38 |
| `packages/server/test/isolation/part-14-numbering.test.ts` | 6 |
| `packages/server/test/billing-stage/matrix.test.ts` | 19 |
| `packages/server/test/record-jobs/number-fill-entity.test.ts` | 1 |
| `packages/server/test/import-schedules/match-legal-entity.test.ts` | 6 |
| `packages/permissions/test/matrix/part-14.test.ts` | 52 |
| `packages/permissions/test/matrix/part-14-numbering.test.ts` | 10 |
| `packages/api-contract/test/contract.test.ts` | 19 |

`pnpm check`: ok. `tsc --noEmit` of `packages/server` and `packages/records`: no error. Not run: the
full `pnpm verify`, the browser suites, the generated isolation suites (`procedures.test.ts`,
`tables.test.ts`) and the tests under `packages/server/test/billing/`.
