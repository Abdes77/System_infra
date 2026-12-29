# Review: T14F, merge of main 7e4746361 (23 December 2026)

**Approved.** Merge commit 35d4986ea keeps the work of both sides. I found no defect, so I changed no file. The commit on top (0b80e8a89, `tools/kpi/test/kpi.test.ts`) weakens nothing.

## Read and run

- Read: `git show --remerge-diff`, the two part 14 test files against each parent and the merge base, `money/entities.ts`, `money/entity-names.ts`, `src/packs/`, the contracts, the threat model, design part 14 section 5, the decision record.
- Run: the two part 14 files, `packages/server/test/money/entity-field-hardening.test.ts` and `tools/kpi/test/kpi.test.ts`: 129 passed, 0 failed, 0 skipped. `node tools/checks/frozen.mjs --reviewed`: exit 0. `typecheck` (answered from its cache), `lint` and `check` (`node tools/verify.mjs --only`): exit 0.
- Not run, as asked: the full verify, the browser suite, the KPIs.

## What was checked

1. **`packages/server/src/money/entities.ts`.** Every line either side added is there. The shown name comes from `entityName`; the pack rules (`packIssues`) and the three exports for `packs/` are main's, unchanged. No import cycle: `packs/applied.ts`, `packs/registry.ts` and `money/entity-names.ts` import nothing from `money/entities.ts`, `packs/index.ts` or `packs/apply.ts`. Reads and writes go through the caller's transaction as before, so there is no effect on isolation or permissions.
2. **Part 14 tests.** No title is missing except the four renumbered ones. The lines with `expect(` add up exactly: isolation 145 + 139 - 107 (base) = 177, matrix 96 + 53 - 36 = 113. The one assertion line of main that differs (the control of case 1) was changed by T14F before this merge: same assertion, and the row is deleted afterwards.
   - The `legalEntity` cases make a world of their own after the pack cases, so the packs change none of their fingerprints. The pack cases use the shared world last. The fingerprint reads all tenant tables, `country_pack_entities` too.
   - The test appliers are put back after each pack case. The job registries are filled only in the import cases and emptied at the end.
   - In the matrix file each K2 case 3 to 5 has workspaces of its own. The pack cases compare what is written before and after in their own workspace.
3. **Numbers.** Titles, `docs/THREAT_MODEL.md` (the introduction and TK-1 to TK-3) and `docs/design/part-14.md` section 5 agree on 14 to 17. Cases 10 and 11 are T14F's, 12 and 13 stay reserved for T14N (`autobuild/specs/T14N/SPEC.md`). No number is used twice. No tool, check or live document names a pack case by its old number.
4. **The added test** (an entity with an applied pack). It makes its own entity and record in the workspace its file builds, and took 0.35 s. The merge added no timeout, skip or retry.
5. **Frozen files.** The manifest equals the files. All lines both sides added to `configuration.md`, `records.md` and `tenancy.md` are there.
6. **`kpi.test.ts`.** Titles, assertions and the 10 s hook limit are the same. The nested run still starts a real Vitest through `pnpm test:contract`, with the same test environment, and runs the 3 cases of the sample test against the real database. Only the second global setup is gone; the outer run has already done it.

## Sabotage (6 faults, each restored)

| Fault | Red |
| --- | --- |
| The pack rule is not asked in `updateEntity` | the added test |
| Archiving raises the version of the pack row | the added test |
| Restoring leaves the entity archived | the added test and one older case |
| `money.packs.apply` answers an unknown id with 422 | K1 case 15 |
| An applier gets the database handle | K1 case 17 |
| The sample test fails | "runs the real contract suite on the sample test" |

## Findings

1. **Note, left:** the reason for the new `tools/kpi/test/sample.vitest.config.mjs` stands in the file and the commit, not in `docs/DECISIONS.md`. The entry there on the global setup ("Bundle 2") still describes the nested run with that setup. One line at the next change of that document is enough.
