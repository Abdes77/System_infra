VERDICT: APPROVED

Independent review of merge commit 95d1e17c26 (parent 1: 20f51933cf, track T15I; parent 2: d7398e82a0, bundle 22; base: main 76bcacd23a). The code, the migrations and the contract text are merged correctly. As committed, one static check that both parents pass is red (finding 1). Its repair was made while this review ran and is judged below; it is not committed yet.

**The approval holds for the commit together with that repair of `docs/DECISIONS.md`; without it the answer is no.** Findings 2 to 6 do not change what the product does; 2 has to be repaired before the track's acceptance.

## Findings

1. **HIGH, repaired in the working tree (see "The two record lines"): `node tools/checks/frozen.mjs` fails on the commit.** `docs/DECISIONS.md:20682` and `docs/DECISIONS.md:20750`.
   - 20682 (T15I, 30 December) names `142357704fe7...` as a parent; TS6B's merge line 18675 names it already.
   - 20750 (T15I, 31 December) names `057e429eb8f6...` as a parent; TS6B's merge line 20367 names it already.
   - A hash may be a merge parent once (`tools/checks/frozen.mjs:301`). Each parent alone passes; only the join fails. `node tools/checks/run.mjs` ends with `check failed: frozen`, its only failure; `--reviewed` fails for the same two lines.
   - Repair: as the track did at merges 2b, 3 and 7 (lines 20507, 20517, 20576), turn the two lines into change records (`clause`, `reason: ... written first as a merge line of ... and ...`, `review`), each with the review that read that merge. Tried on a copy, with a stand-in review path: `frozen ok`. The new line 20756 is right and can stay.

2. **MEDIUM: `node tools/checks/report.mjs` fails.** `docs/BUILD_REPORT.md:89` and `:112`. The check reads the first row of each suite. `docs/acceptance/suites.json` is bundle 22's (`test:e2e` and `kpi:k1` pass), but the first row of `kpi:k1` is now the track's `fail` (89) and that of `test:e2e` is TS6B's `fail` (112), because the track's place for the pass rows (132, 133) is below it. Both parents pass. It is not part of `pnpm check`. Repair: put the row that says what `suites.json` says first for both.

3. **LOW: a row doubled.** `docs/BUILD_REPORT.md:91` and `:159` are the same `kpi:k2` row (once in each parent). Remove 159.

4. **LOW: the count of questions is one short.** `docs/OPEN_QUESTIONS.md:11` says 103, with C47-7 as the only one added on 30 December. The track's C15I-2 (line 287) was added that day too and is named neither there nor in the paragraphs below. It is 102 + 2 = 104. The track's own sentence missed it before the merge.

5. **LOW: the seed's header contradicts itself.** `tools/seed/index.mjs:11` keeps the track's "(`PEOPLE`; no other user has one)". Bundle 22 took those words out because two users of `flows` have names (lines 21 to 23 and 75 of the same file). Leave out "; no other user has one". The rest of the header is true for both sides: no generic records of a document table, and the workspace `flows`.

6. **LOW: the rollback section does not know the regions.** `docs/RUNBOOK.md:4674` ("Roll back past the queue data `without`") says to run `pnpm jobs:rebuild`. Without `--tenant` that command visits one region only (`tools/jobs/rebuild.ts`, head). Add "once per region, with that project's variables", and that "each tenant database" includes those only the registry names. Nothing is harmed while `na` is closed.

7. **NOTE:** `docs/DECISIONS.md` has no entry for merge 18 beside the contract line; merges 15 to 17 each have one.

8. **NOTE, no fault of the merge:** the picker of "Create a record" (`packages/builder/src/workflow-editor/steps/CreateRecord.tsx`) does not look at whether a type's rows are the system's, so an invoice's tax rows can be chosen there. The record store refuses the write (`packages/records/src/store/system-fields.ts:49`), so the run fails and nothing is written.

## The two record lines (repair of finding 1)

File: `docs/contracts/tenancy.md`. Versions judged, found in the history by their SHA-256:

- `0a4b525695dc1198eafc2401924a555137a2a18cd84555ad5f3ed72b15703fc9`, against main's `142357704fe7cd288625d45dca723d13d895e99149596f088c3616f438a788e0`
- `c66bec3776ee07ee9712e59903d77ec946999164a9649909460d7cf647c78827`, against main's `057e429eb8f69e8983ccf55cb464960f6c3675c7ac0c6555f949e3a47a238df3`

Both APPROVED. Each differs from main's version in one line, §1.4, by the same two edits: the list of exceptions gets "and `tenant.invoicing_payments`, which has `SELECT, INSERT, UPDATE` only (a payment is voided, never deleted)" at its end, and the "and" before the exception that was last until then goes. Nothing else differs. The added words are those of the track's version `a3c5af29f5f24d10f09ad06b2546d01e000f35504110c9d2401d1ec8fc883774`, unchanged.

Clause and reason of both new lines are true: the clause is the only one touched; the two parents are those of the old merge lines; TS6B's merge lines 18675 and 20367 (written at its merges 0b4b1e4e16 and a37aa377ce) name the same parents; the hashes of the lines did not change. "Added unchanged to main's file" leaves out only the moved "and". With the repair `node tools/checks/frozen.mjs` and the same with `--reviewed` both exit 0.

## Repairs seen in the working tree, not committed

- Findings 3, 5 and 6 are repaired rightly.
- Finding 4: the total, 104, is right now. The sentence still gives one question to 30 December; C15I-2 is of that day too (102 and two).
- Finding 2 is open: `report.mjs` still fails for `test:e2e` and `kpi:k1`.

## 1. The conflicts

- Every line of the 53 files both sides changed was counted in base, parents and merge. Beside readings (`kpi.json`, `suites.json`: bundle 22's taken whole) and the joined sentences, only the row of finding 3 and the comment of finding 5 differ from "both changes applied".
- `packages/db/src/tenant-tables.ts`: `invoicing_settings` and `personal_pages` `restore`, `invoicing_payments` `guard`; 70 restore and eight guard are right (the test passes).
- `docs/contracts/tenancy.md` §1.4: the track's `invoicing_payments` and TS6B's `jobs.readiness_figures` are both there, the rest unchanged. Its hash equals `tools/contract-frozen.json` and the last line of `docs/DECISIONS.md`; the parents named are the two sides' hashes.
- `packages/blocks/src/hooks.ts`: `invoicing`, `outputs`, `emails` and their three hooks, each closed properly. `assistant/card.ts` and the three catalogues: both sides' keys.
- `docs/RUNBOOK.md`: TS6B's "Open the North American region" stands once (5182), as does "A request reached the wrong region" (5226); the old text is gone, the track's section is kept.

## 2. Together

- **Restore:** 3816 is the last of six versions of `tenant_fn.rule_of_restore` and nothing of bundle 22 re-creates it. `personal_pages` falls under its point 4 (`replace`), payments under `compare`. `REMOVALS` and `EMPTY_FORMS` (`restore/versions.ts`) hold both tables.
- **Kept archives:** 4175 repeats all kinds of 4172 and adds `payments`; no migration of bundle 22 touches that constraint.
- **Erasure and export:** `personal_pages` is out of the export whole, payments and settings have their column lists.
- **Queue:** both callers of `dispatchOnce` (`drain.ts:530`, `lane.ts:621`) still pass `build`. The gate asks the platform, which all regions share, and live builds are counted per database. Migration 3011 reads no job data, so `without` does not disturb it. The staff retry still moves `available_at`, by which `run.ts` queues the gated jobs again.
- **Prints and made files:** they read through the person's record store; a report is now built from the page the person sees. The track makes no printed invoice yet.
- **Own pages:** no invoice block exists in this commit. A stored page is cut to the reader's rights each time it is opened (`personal/pages.ts`, `openOwnPage`).
- **Workflows:** record steps write through the principal's store with the stored version (`steps/updateRecord.ts:88`), so a posted document answers `document_posted`. Payments are no record type and no step reaches them.
- **Deletion:** payments are kept as books. A tenant of another region is refused before anything is removed (`other_region`).

## 3. Order of the migrations

The runner applies, per database, every file not recorded there, in the order of the names, each in its own transaction. It never refuses a lower number that comes late (`packages/db/src/migrate.ts`, `migrateDatabase`). The platform database goes first.

| Database stands on | Platform | Tenant |
| --- | --- | --- |
| main 76bcacd23a | 3010, 3011, 3012, 3013, 3014, 3016, 3115, **4175** | **1520, 1521**, 3011, **3816**, 4730 |
| bundle 22 already | **4175** | **1520, 1521, 3816** |

Both end in the same schema: the track's files use only objects of main (1510, 1511, 3815, 4172), TS6B's and TUP3's files use none of the track's, and no object is re-created by both. Between 1520 and 3816 a restore is refused, not wrong. `pnpm db:versions` compares names and checksums, so it reports a bundle 22 database as `behind` until the files ran. `platform.database_versions.latest` says `4730_...` before and after; the count and the digest change.

## Run

- Green: `tenant-tables`, `restore/rule`, `queue-figures` (db); `assistant/card`, `test/health` (server); `invoicing-upgrade`, `restore/guard-payments` (server-admin); `region-databases` (jobs); `crm-seed` (tools). Type check of `blocks`, `jobs` and `runtime`.
- `node tools/checks/run.mjs` on the commit: everything but `frozen`. With the repair `frozen` was run alone and is green; the whole run was not repeated.

## Not checked

- No full `pnpm verify`, no browser suite, no K1 to K7. Type check of the other packages and lint were not run.
- The two migration orders were read, not run on fresh databases.
- The inner work of each side (invoicing, TS6B, TUI10, TUI04, TUP3) was read only where the two meet. Translations were not read.
- Later commits and the move of the invoicing runtime.
