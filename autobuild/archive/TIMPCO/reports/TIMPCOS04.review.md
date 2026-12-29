# TIMPCOS04: review

No product code and no contract test is wrong. Two sentences of the new clause §6.17 did not say exactly what the code does; both are corrected. One limit of the scan was not stated; it is now.

Clause against code: none (after the two corrections)
Verify: exit 0
1,512.3 s, once, after the last change. Test Files 1448 passed, 26 skipped (1474); Tests 53542 passed, 48 skipped (53590). Copy refreshed: `.tmp/timpco-verify-TIMPCOS04.json`.

## Found and changed

1. **Minor, clause narrower than the code: `via` rules for writing.** `docs/contracts/records.md` §6.17, last point, said "a read rule with `via`" follows the new owner. The brief says "a `via` rule", and `update` and `delete` rules follow it too: `writeAccessOrNull` compiles them with the same `compileRule`. Whoever adds a caller must know that a hand-over can also open or close changing third persons' records, not only reading them. Now: "A rule with `via` (permissions.md §3.2, §4.3), for reading and for writing". Already proven for `update` by the third test of case 74 in `packages/server/test/isolation/record-owner.test.ts` (`update` of the task has `via`; the colleague can save it, the giver no longer can).
2. **Trivial, clause wider than the code: kept totals after a repeat.** The clause said they are forgotten "after a repeat". A repeat that ends in `NotFoundError` throws before that line of `owner.ts`. Now: "after a repeat that is answered with the record". Nothing was written then, so the behaviour is harmless and the code stays.
3. **Trivial, unstated limit of a scan.** `callers.test.ts` reads `ownerId` only inside `.set(...)`, as the brief asks, so `.set(patch)` with the object built elsewhere passes. The comment at the head of the file now says so. No source outside tests and check fixtures matched my searches for a Drizzle `.update(records)` or an import of `schema/tenant`.

For 1 and 2: `pnpm contract:record` ran again, and the hash in the record line of records.md in `docs/DECISIONS.md` is corrected to `78b1bff8...`. Clause, reason and review of that line are unchanged. No test was added: no behaviour changed.

## Changed frozen files of the step

- `docs/contracts/records.md` (by the step, and again by this review)
- `docs/contracts/permissions.md` (by the step; unchanged by this review)

Their independent review is TIMPCOS05, as the record lines say.

## Checked

- §6.17, §6.8, §6.12 and permissions.md §4.3 against `owner.ts`, `write.ts`, `commands.ts`, `computed.ts`, `access.ts`, `after-write.ts` and `unique.ts`: order of refusals, claim before the lookup, the guard, the conflict without `fields`, first answer and repeat, history, audit and event. `not_unique` is rightly absent: a computed field with `unique` is an invalid setting (`plans.ts`).
- The number: after `git fetch origin`, only this track's own branch holds §6.17, and T12D holds §6.16.
- The four scans on a real file: a temporary `packages/server/src/zz-review-proof.ts` with a renamed import of `setRecordOwner`, an import of `locked` and an `owner_id =` made 4 tests fail, each naming the file. It was removed; 50 of 50 pass. The builder had proven only the first scan this way.
- The folders the scan skips: under `packages`, `apps` and `templates` the only nested folder with a test name that ships is `packages/server/src/inbox/channels/test`, and it is read.
- `docs/DECISIONS.md`: the line for TIMPCP is there, and both record lines name `autobuild/reports/TIMPCOS05.review.md`.
- Nothing under `packages/*/src` or `packages/*/test/contract` changed.

## Commands

- All 16 checks of TIMPCOS04 in `autobuild/plan.json`, after the full verify: 16 exit 0. They include typecheck, lint, check and `node tools/checks/frozen.mjs`.

For the next merge of main: the record line of records.md must again be the last one for that file in `docs/DECISIONS.md` (the builder's report says why).

Copied files: none.
