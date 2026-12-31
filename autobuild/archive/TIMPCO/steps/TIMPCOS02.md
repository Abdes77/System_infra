# TIMPCOS02 · Attack cases and role table first (tests only)

## Outcome

The rights of `setRecordOwner` are fixed as tests before the function exists. They fail until TIMPCOS03, where
they are frozen. The function hands over **only** a record whose stored `created_by` and `owner_id` are both the
actor's user, else `ForbiddenError`; **and** the `update` rule holds on the stored row and on the row with the new
owner. A test that also passes on a wider function has failed its purpose.

## Read

- autobuild/SPEC.md; autobuild/reports/TIMPCOS01.md
- docs/design/part-40-settings.md P13, P15, section 6 ("Owner", "K2"), 6a; part-40-settings-review.md finding 1
- docs/contracts/records.md §6.9 to §6.14, permissions.md §1.5, §3.10, §4.2 to §4.5, §8
- packages/records/src/store/{write,access}.ts; packages/records/src/testing.ts (`insertRawRecord`)
- packages/permissions/test/matrix/part-36.test.ts, part-36-oracle.ts; packages/permissions/test/contract/support.ts
- packages/server/test/isolation/comments.test.ts (first 200 lines), world.ts (first 200), api.ts
- docs/HOWTO.md "Write a test that runs beside the whole suite"

## Owns

- packages/records/test/owner/set-owner.ts, packages/records/test/owner/rights.test.ts
- packages/permissions/test/matrix/part-40-settings.test.ts, part-40-settings-oracle.ts
- packages/server/test/isolation/record-owner.test.ts (these five files, no other: they are frozen in TIMPCOS03 by name)
- docs/DECISIONS.md: `- TIMPCOS02:` lines at the end of the track's section

## Do not change

- packages/*/src, packages/*/test/contract, docs/contracts, other tests, tools. The gate compares them.

## Interfaces

**The function under test:** `setRecordOwner(deps: RecordStoreDeps, typeId, id, { expectedVersion, ownerId,
commandId? }): Promise<RecordRow>`, exported by `@erp/records`. `set-owner.ts` declares that type and exports a
wrapper that takes it from `import * as records from '@erp/records'` through a cast, and throws
`new Error('setRecordOwner is not exported by @erp/records yet')` while it is missing. So the files typecheck, lint
and are collected now. All three test files use this wrapper (relative import; tests here import across packages
already). Outcome helpers name only `NotFoundError`, `ForbiddenError`, `ValidationError`, `ConflictError`;
any other error is thrown on, so a missing function never looks like a refusal: **every** test that fails now carries the
wrapper's message. So no `beforeAll` calls the function, and a test of the counts reads the model only.

**`record-owner.test.ts`:** one test for each case, title starting `case <n>:`. After each refusal the stored
row, its history, audit rows and outbox are unchanged. Each refusal has a control showing the allowed form works.

- 40\. A record of another workspace, a deleted one, an unreadable one: all `NOT_FOUND`, alike.
- 41\. A person who may change only their own records hands one to a colleague: refused, nothing kept.
- 42\. A person who may read but not change, or not write at all (read-only preview, `readOnlyPolicy`): refused.
- 43\. No procedure, block, workflow step, script or AI tool reaches `setRecordOwner`. Here: a store of
  `createRecordStore` has no such member, no procedure of the contract takes a new owner, and `ownerId` sent to
  `records.create` and `records.update` changes no owner: inside `values` it is refused (`unknown_field`), beside
  `values` the input shape drops it. (TIMPCOS04 pins the list of importing files.)
- 71\. A person who may change every record takes a colleague's: refused. They hand on a colleague's record, or one
  they made that somebody else owns by now, or one they own but did not make: refused. (Four separate asserts.)
- 72\. A person whose role deletes only own records cannot gain that right on any record they did not already own:
  they name themselves owner of a colleague's record, refused, and `remove` is refused afterwards as before.
- 73\. A role in which every field is read-only or hidden: the answer is that of `update` for the record, and nothing
  about a hidden field shows. Precisely (permissions.md §4.1, §4.4, records.md §6.12, §6.13): the answer, every error,
  `ConflictError.current` and `store.history()` as the giver omit a hidden field and a computed field that reads one
  (`effectivePolicy`, permissions.md §3.10). The **stored** audit and history rows do hold a computed value that changed,
  hidden or not: they equal, `owner` and the action apart, what `update` writes for the same change.
- 74\. After the hand-over the giver's list, totals, files, comments and linked records follow the rules for the new
  owner at once, totals within 60 seconds. (A giver who can hand over and then loses sight has `read` on
  own records and `update` on all.) With a `via` rule a hand-over also opens and closes **child** records that third
  persons made (permissions.md §3.2): test reading and updating such a child, as giver and as new owner, before and after.

Plus actors: a system actor (`userId` null) on a row whose owner and creator are null, refused; the same for a staff
actor (`staffId` only); a support session (`userId` and `staffId`) has the rights of that user, no more; a workflow run as a
role (`userId` null, `buildServicePolicy`), refused; a run as a person, that person's rights and no more.

**`part-40-settings-oracle.ts` and its test (K2):** roles with every mix of read, change, "own records only", field
hidden, field read-only, over records by who made them and who owns them (the user, another, nobody) and new owners
(the user, another). The oracle is a reference model of its own: it uses neither `buildAccessPolicy` nor the store
nor `evaluate`. Outcome `done`, `forbidden` or `not_found`; `done` only if the actor made and owns the record and the
`update` rule holds before and after. Both storage settings. At least 200 cases per setting.

**`rights.test.ts`:** at least 1,000 generated roles and records from a fixed seed, against a model written in the
test. Rules (policies built directly, `@erp/records` cannot import `@erp/permissions`) are conditions on
`ownerId`, `createdBy`, a field, `ne` as well as `eq`, and `via` branches; so there are rules that fail on the stored row and
hold on the new one, and the reverse. One test whose title contains `1,000 generated` asserts the number, and that
each class is there often enough to mean something: at least 100 successes, at least 100 refusals where only the
creator is wrong, 100 where only the owner is wrong, 50 where only the stored row fails, 50 where only the new row fails.
The order too: a colleague's record with a bad `ownerId` or version is `ForbiddenError`, not `ValidationError`.

**Prove the tests before they are frozen.** Nobody can repair them in TIMPCOS03. Write a throw-away
`setRecordOwner` in `packages/records/src`, see all three files pass, in the old layout too
(`RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run <the three files>`), then make it wrong in each way below and see
a named test fail; then remove it (`git status --short -- packages/*/src` is empty). In the report, one line each:
`Wide form W1: fails <title>`, the exact title of one test right behind `fails ` (no describe name, no quotes; more may
follow). Do not put the throw-away code into the report.

- W1 only `owner_id` = actor; W2 only `created_by` = actor; W3 neither; W4 one of the two is enough
- W5 null equals null (a system or staff actor passes); W6 no test on the new row; W7 no test on the stored row
- W8 `deps.policy` used without `effectivePolicy`; W9 validation before the guard

**Speed.** Every single `it` takes under 2 s alone: `vitest` stops one at 5 s, and `pnpm verify` runs it on a loaded machine.
The 1,000 generated cases stay complete: share the set-up, or split them over several `it`. While the throw-away function is there,
take the slowest test of the three files and run
`node tools/test/under-load.mjs --runs 5 --file <file> --name '<full name>'` (in the background with a log; it loads the
machine itself, so nothing beside it). Report `Slowest case: <ms> ms <title>` and `Under load:` with the tool's last line (`5/5 passed`).

**Fixed lines.** The gate reads the lines named here. Each starts a line of the report, spelled exactly so, with its
content behind it on that same line (never as a heading with the text below). A list mark, `#` or backticks before it do no harm.

**Running things here.** `pg_ctlcluster 16 main start` first. The container has 4 CPUs: put independent slow commands
into one call at the same time when they share no database and leave CPUs free (typecheck, lint and check beside one
test run); otherwise one after another. Two test runs share the database `erp_test`: never at the same time. Run
every check named here, leave none out. Each new test file ends well under a minute (batch the raw rows; many small
`it` of under 5 s each rather than one long one) unless a reliable result needs longer; say so then.
A command over ten minutes runs in the background with its output in a log file. Tests beside the three phases:
  `(node tools/verify.mjs --only typecheck && node tools/verify.mjs --only lint && node tools/verify.mjs --only check) > .tmp/lane.log 2>&1 & p=$!; pnpm test <paths>; t=$?; wait $p; l=$?; echo "tests $t lane $l"; [ $t -eq 0 ] && [ $l -eq 0 ]`

## Done when

- the three test files are collected (`pnpm test:collect` with their paths) and hold no `skip`, `only`, `todo`
- run now, each file has failures, and every one is "setRecordOwner is not exported"; cases 40 to 43 and 71 to 74 exist
- the report has `Green on the throw-away function:` and `Green on the throw-away function, legacy:`, each with the vitest
  summary and duration, and `Slowest case:` (under 2,000 ms) and `Under load:` with every run passed
- the report has the nine lines `Wide form W1:` to `Wide form W9:`, each naming the failing tests
- `packages/*/src` is unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

No full `pnpm verify` in this step: these tests must fail until TIMPCOS03. The rest of the suite is not touched.

## Out of scope

- The function (TIMPCOS03); tests of version, repeat, rules, history, audit, event (TIMPCOS03); the list of importing
  files and the clauses (TIMPCOS04); `intake_*`, procedures, members (TIMPCP).
