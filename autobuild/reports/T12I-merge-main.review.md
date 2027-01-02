Verdict: **PASS.** No MUST, two SHOULD, three NOTE. Nothing of either side is lost.

# Merge of main (TOF1, second half) into T12I · independent review

Merge `ea61e67d47`, parents `efd43003cd` (T12I) and `b752dd3993` (main), base `26459410f7`. After it `f0171ed063` (keeper-74). Read only: no test, check or typecheck was run for this review.

## Findings

1. **SHOULD (before the erasing is put to use, not for this merge). An offer limited to some kinds of record would also stop an erasure.** Main now narrows the policy of a company to the kinds its offer names (`withinKinds`, `limitWrites`, permissions.md 2.18): for every other kind `update` is `{ allow: false }`. `mayErase` asks for that same `update` rule, so for a person kept in a kind the offer leaves out it answers `false` to everybody, the administrator too, and the design says that this answer looks like "does not exist". The person could be deleted but not emptied. `eraseRecordValues` itself takes no policy and is not affected. Nothing calls either today. The step that builds the procedure should ask `mayErase` with the policy before it is narrowed (or decide otherwise in words) and have a test with a limited offer. It should also decide what holds in the read-only time after an offer.
2. **SHOULD. A report says something was repaired that is not in the commit.** `autobuild/reports/T12IS03j.review.md` came in with the merge commit and is in neither parent. It says that the `audit` row of `docs/ARCHITECTURE.md` got the words on an erased value. In the merge and in HEAD that row does not have them; the change lies uncommitted in the working tree. Commit it. Document only.
3. **NOTE. The reason at `platform.trial_uses` is behind.** `PERSON_ELSEWHERE` says "hashes, kept so that a trial is given once". Main also finds the company's address hash there to count open workspaces and to give the next offer. The rule (`ids`) is still right; the words could say so.
4. **NOTE. The address of an offer to one person can no longer be emptied in place.** Migration 4202 refuses a change of `trial_offers.email` once the offer is published; only the whole row can be deleted. This agrees with the entry (`stays`). Whoever changes that entry later must know it.
5. **NOTE. An emptied record still counts** towards the small record limit of an offer (`countLiveUpTo` counts what is not deleted). That is consistent: the record is still there.

## 1. Nothing lost

Own script over all files of the four trees.

- Changed by one side alone: 93 files of T12I, 334 of main. Each is that side's blob. The only file that is in no parent is the report of finding 2.
- Changed by both: 14 files. Four of `autobuild/` (`plan.json`, `SPEC.md`, `PLAN_REVIEW.md`, `state.json`) are the branch's blob, as intended.
- The other ten: for every line, its count is that of the base plus what each side added or took away. No difference in any.

| File | base | T12I | main | merge |
| --- | --- | --- | --- | --- |
| docs/ARCHITECTURE.md | 19281 | 19281 | 19308 | 19308 |
| docs/DECISIONS.md | 22939 | 22972 | 23052 | 23085 |
| docs/HOWTO.md | 5592 | 5600 | 5605 | 5613 |
| packages/db/src/index.ts | 269 | 296 | 270 | 297 |
| packages/db/test/write-path/exports.test.ts | 577 | 593 | 582 | 598 |
| packages/i18n/locales/en.json, ar-XB.json (each) | 15634 | 15635 | 15799 | 15800 |
| packages/records/src/index.ts | 206 | 207 | 211 | 212 |
| tools/checks/index.json | 54 | 55 | 56 | 57 |
| tools/contract-frozen.json | 60 | 60 | 60 | 60 |

- Both catalogs were also compared key by key: the union of both sides. No conflict marks outside `autobuild/`.
- keeper-74 changes `packages/server/test/domains/names-noted.test.ts` alone, and the merge has its blob.

## 2. Frozen hashes

All 54 match the sha256 of the file, in the merge and in HEAD. `records.md` has T12I's hash, `permissions.md` and `tenancy.md` main's; only one side changed each. All three stand in `docs/DECISIONS.md`.

## 3. Right alone, wrong together

- `audit-chain.ts` imports `node:crypto` only. `erase.ts`, `history.ts` and `audit-detail.ts` import nothing from `counts.ts`, `connection-failure.ts` or `platform-api.ts`. What they take from `@erp/db` and the record store did not change in main. Main's `contract.ts` changes types of offers and billing only. In `packages/records/src` main changed `counts.ts` and the index, both additions.
- The one thing that meets is the narrowed policy: finding 1.
- Main makes no table, and no tenant migration. New columns: on `platform.trial_offers` `record_types`, `family`, `offered`, `next_family`, `per_person`, `title`, `description`; on `platform.trial_uses` `no_end`; on `platform.tenant_billing` `offer_taken_at`. None holds a person. All three tables have an entry, so the test on `email` and `email_hash` has what it asks for.
- Main's new audit row `billing.offer` and its event hold plan, offer ids and a time.
- No file outside tests imports `@erp/records/erase`, main's new code included.

## 4. For users

Nothing beyond main. Product code that differs from main: the optional member `erased` of a history entry, and the line "This value was erased." in the timeline. Both show only where the mark of an erased value is stored, and only the erasing writes it. No migration, feature key or procedure is added. The two changed helpers of page tests (keeper-73, on this branch and not yet in main) touch tests only.
