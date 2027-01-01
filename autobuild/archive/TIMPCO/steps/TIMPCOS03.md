# TIMPCOS03 · The function

## Outcome

`setRecordOwner` exists in `packages/records/src/store/owner.ts`, is exported by `@erp/records`, and passes the
frozen tests of TIMPCOS02 unchanged. It gives a record another owner, and only a record whose stored `created_by`
and `owner_id` are both the actor's user. Nothing calls it. `update` stays exactly as it is.

## Read

- autobuild/SPEC.md; autobuild/reports/TIMPCOS01.md (`Shared parts:`, `Two things createRecordStore does:`)
- docs/design/part-40-settings.md P13, section 4.2 (first shape), 6a
- docs/contracts/records.md §6.9, §6.11 to §6.14; permissions.md §3.10, §4.3 to §4.5
- packages/records/src/store/: write.ts, index.ts, access.ts, after-write.ts, commands.ts; computed.ts lines
  330 to 622 and `checkRules`; links.ts lines 300 to 450 (how `computedSets` is used)
- the TIMPCOS02 tests; packages/records/test/history/command-id.test.ts, test/store/rules.test.ts,
  test/totals-memory.test.ts (patterns)

## Owns

- packages/records/src/store/owner.ts (new)
- packages/records/src/store/write.ts: only the word `export` before parts `owner.ts` shares (and a comment line)
- packages/records/src/index.ts: one added line, `export { type SetOwnerInput, setRecordOwner } from './store/owner.ts';`
- packages/records/test/owner/write.test.ts (new)
- docs/DECISIONS.md: `- TIMPCOS03:` lines at the end of the track's section

## Do not change

- The tests of TIMPCOS02: they are the specification of this step, already proven on a throw-away function.
- packages/*/test/contract, docs/contracts (TIMPCOS04), packages/records/src/contract.ts, src/store/index.ts:
  `RecordStore`, `RecordStoreDeps` and every store literal stay as they are. Unmerged branches change
  `index.ts` and `contract.ts`, so add the one line and move nothing.

## Interfaces

`SetOwnerInput { expectedVersion: number; ownerId: string; commandId?: string }` and
`setRecordOwner(deps: RecordStoreDeps, typeId, id, input): Promise<RecordRow>`. One `Change` through `withCommand`,
built like `update`, in this order:

1. Context from `deps` as `createRecordStore` makes it, with `effectivePolicy(deps.policy, deps.schema)`.
2. `authorize`: `locked(ctx, type, id, 'update').authorize` (not found or unreadable is `NotFoundError`; the `update`
   rule on the stored row), then the guard: the actor's `userId` is a string, and equals `created_by` **and**
   `owner_id` of the locked row, else `ForbiddenError`. An actor without a user (system, staff) is refused, also on a row without owner.
   The guard reads the row `locked` returned under its lock, never a value of the caller or an earlier read.
3. `validate`: `expectedVersion` as `update`; `ownerId` a lower-case UUID, else `{ path: 'ownerId', code: 'invalid_id' }`;
   both reported together. No look at members: the store knows none.
4. `apply`: stored version other than `expectedVersion` (older too) is `ConflictError` with the row as the caller may see it, no
   `fields`, no merge. Then the `save` fields and the rules on the row as it will be (new owner, `updated_by`,
   `updated_at`, version plus 1), as `update` does. Then `step.write` with `owner_id`, `updated_at`, `updated_by`, `version` and the
   changed computed values through `computedSets`, as `links.ts` writes them. Then `afterSave` with the
   condition on the new row; `changes` holds only the computed values that changed, mostly `{}`; the history row is
   always written, action `update` (the table allows only create, update, delete), with the command id.
5. Audit action `record.owner`, detail `{ typeId, version, changes, owner: [old, new] }`; event `record.updated`
   with `{ typeId, id, version }`.
6. `withCommand` with object `{ kind: 'record', id }`; a repeat writes nothing and answers through `readAgain`. A
   giver who may no longer read the record gets `NotFoundError` on a repeat, as `update` gives.
7. After the commit, forget the tenant's kept totals when `deps.totals` is given (`totalsKeyPrefix`), as the store does.

Share, do not copy: no second version of the locking, the checks or the SQL of `update`. The same owner again is
written like an update without values.

`write.test.ts`, on both storage settings, each `it` under 2 s alone:
- **Version.** Wrong, older and newer: `ConflictError` without `fields`; its `current` holds no hidden field and no computed one that
  reads a hidden field (permissions.md §4.4). A later `update` with the version from before the hand-over still merges.
- **Repeat.** `withCommand` claims the id **before** `authorize`, so on a repeat only `readAgain` protects. Same `commandId`: one
  write, one audit row, one event, the id in the history row. The giver lost `read` since: `NotFoundError`. The record was deleted
  since: `NotFoundError`. A field hidden since, and a computed field that reads it: absent. Another user, or a support
  session of the same user (other `staffId`), or another action with that id: `key_reused`, nothing of the record in the error. The same id with
  a **different** `ownerId`: no error, nothing written, the record with the first new owner. A malformed id.
- **Rules and values.** `invalid_id`; a `save` field that reads `ownerId` is stored anew and stands in `changes`; when it is indexed and
  searchable, list and search find the record under the new value and no longer under the old (a computed field cannot be `unique`, `plans.ts` refuses it);
  a `job` field of a linked record that reads the owner follows once the job has run; a rule on `ownerId` refuses
  (`rule_failed`), nothing kept; `currency_mix`.
- **What is written.** History row, audit row (`owner: [old, new]`) and event exactly; kept totals are forgotten; an
  owner filter in `list` sees the change.
- **At the same time,** steered by a lock another connection holds, not by luck: two hand-overs, the loser can still read, `ForbiddenError`;
  a hand-over against `remove`, and against `update`, each in both orders: one consistent end, no half write.

**Mutation check on the real code.** Break the code in each way below, run the tests of the track, note which fail, restore.
One line each, `Mutant W1: killed by <title>`: the exact title of one test of the track right behind `killed by ` (no
describe name, no quotes; more may follow).
- W1 only `owner_id` is compared; W2 only `created_by`; W3 no guard; W4 one of the two is enough; W5 null equals null;
  W6 no test on the new row; W7 no `update` rule on the stored row; W8 `deps.policy` without `effectivePolicy`;
  W9 validation before the guard
- W10 an older version is accepted or merged; W11 no history row when `changes` is `{}`; W12 `save` values or rules computed
  with the old owner; W13 kept totals not forgotten; W14 `owner` missing from the audit detail; W15 the
  `commandId` not stored; W16 the guard reads the row before the lock

A surviving mutant means a missing test: add it to `write.test.ts`. Never while another run is going, and all restored before
the full verify.

**Fixed lines.** The gate reads the lines named here. Each starts a line of the report, spelled exactly so, with its
content behind it on that same line (never as a heading with the text below). A list mark, `#` or backticks before it do no harm.

**Running things here.** `pg_ctlcluster 16 main start` first. 4 CPUs: run independent slow commands at the same time in one
call when they share no database and leave CPUs free (typecheck, lint, check beside one test run), otherwise one after
another; two test runs share `erp_test`, so never together. Run every check named here, leave none out. New tests end
well under a minute unless a reliable result needs longer.
Tests beside the three phases:
  `(node tools/verify.mjs --only typecheck && node tools/verify.mjs --only lint && node tools/verify.mjs --only check) > .tmp/lane.log 2>&1 & p=$!; pnpm test <paths>; t=$?; wait $p; l=$?; echo "tests $t lane $l"; [ $t -eq 0 ] && [ $l -eq 0 ]`
**The full verify** takes 17 to 26 minutes and a call waits ten at most: run it once, last, alone, in the background with
its output in a log file (`pnpm verify > .tmp/verify-run.log 2>&1; echo "exit $?" >> .tmp/verify-run.log`), and wait for it. Never two at once. After exit 0,
`cp -p .tmp/verify/vitest.json .tmp/timpco-verify-TIMPCOS03.json` and write the line `Verify: exit 0` (time and
counts in the next line). Any failing test is a failure; repeat the run after the repair. The gate refuses a copy that is missing (a new
container) or older than any file under packages, apps, tools, templates or docs/contracts: run the verify again then. No limit is raised, no test
removed or loosened. The reviewer runs it too, after the last change, and refreshes the copy.

## Done when

- every TIMPCOS02 test passes unchanged, none skipped; `write.test.ts` passes
- `pnpm test packages/records packages/permissions` passes
- the tests of the track pass in the old layout too (`RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run` with their paths)
- `git diff` of `write.ts` shows only `export` and comment lines; `index.ts` has one line more; no other product file of the
  repository (`packages/*/src`, `apps`, `templates`, `e2e`) changed
- the report has `Mutant W1:` to `Mutant W16:`, each `killed by` a named test, and says the file was restored
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- one full `pnpm verify` exits 0; the report has `Verify: exit 0` and the copy of its vitest report exists

## Out of scope

- Any caller, procedure, screen or bulk hand-over; `ownerId` as input of `create` or `update`; the clauses and the
  list of callers (TIMPCOS04); documents (TIMPCOS06).
