# Review of TIMPS2S02 · Three questions about records, for jobs

Verdict: the code is right and was not changed. One gap in the tests was closed and one sentence of the builder's report is wrong.

## Found

1. **Low, fixed: two conditions of the shared query were held by no test.** With `l.from_type_id = $4` or `r.type_id = $4` (`pointedAtBy`, `packages/records/src/store/links.ts`) taken out, every test of the step and of the delete rules stayed green. The store itself writes no row that shows the difference; a wrong or left-over link row would. New case in `packages/records/test/links-pointed.test.ts`, "a link row under another type than its record", in both layouts: a right row counts, a row under another type than its record's does not, in both directions. Each condition taken out now fails 2 tests.
2. **Low, not changed (the builder's report is not mine to edit): a wrong note.** It says `liveAmong` finds an id asked in upper case and gives it back in lower case. `UUID` in `store/get.ts` takes lower case only, so such an id is malformed: `liveAmong` leaves it out, and `isPointedAt` answers `false` without a query. **For S03 and S04:** pass ids as the database writes them. For `isPointedAt` a `false` from a badly written id would read as "nothing points at it".

No frozen contract file was changed, by the step or by this review.

## Ran

- `timps2-gate.mjs beside` with the four paths of "Done when": before my change 248 passed, after it 250 passed, `beside: ok` both times.
- `timps2-gate.mjs fences`: ok, before and after.
- `biome check` of the changed test file: clean.
- The whole run was started detached as the last command, because a test file changed. It was at work when this was written; its result is not known here, the gate judges it.

## Tried

30 changes to the code, one at a time, each put back, against the two new test files and `test/links`. 28 were caught at once; the other two are finding 1.

- `isPointedAt`, `blockedBy`: itself counted; the same id of another type left out; fields, link type, record type or `deleted_at` not asked; `blockedBy` for any rule; `isPointedAt` for `block` only, without `cascade`, or only with an explicit rule; unknown type and malformed id let through; any target type; no end at the first hit.
- `liveAmong`: type, `deleted_at`, the ids or the check of their form left out.
- `writesSince`: `>=` for `>`; no order; newest first; no cap; field ids in the other order; type or record not asked; the whole cause or none; `changes` given out; each id check left out.

## The count baseline (commit 84e897df31, inside the reviewed range)

It was written from this step's own run, so I compared the old and new files myself. No file is lost and none has fewer tests. Exactly 12 titles are gone, in six files. I looked at the new titles of all six: each lost title has a counterpart in the same file with a changed number, range or list. That covers the three files the builder's report says it did not open. I compared titles, not the bodies of those tests.

## Only read

- `blockedBy` keeps its signature, its two callers (`links.ts`, `write.ts`) and its rule; `fieldsTargeting` asks the same two things as the filter it replaced.
- `tableOf` is called inside `read` in both functions, all SQL values are parameters, and every statement names the tenant.
- `changedSince`, `writtenBy` and `untouchedSince` are untouched; the exports match the brief's interfaces.
- `writesSince` with a version that is no 32-bit integer is refused by the database with an error. The callers will pass versions of the ledger, so I left it.
- No copied file, so no row in `THIRD_PARTY.md` is due. No stub, no secret, no work of a later step.
