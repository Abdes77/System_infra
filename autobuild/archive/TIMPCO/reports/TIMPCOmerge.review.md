# TIMPCO: independent review of the merge of main b97228fc, and of the commit after it

Reviewed: merge commit d933e8a2c (parents fcd627633 and b97228fce, base 869ea4c4) and the commit after it, dfbd020f7.
I took no part in the work and judged code and clauses, not the track's reports.

**Verdict: approved.** No defect in the code, the clauses or the merge. One small test gap (L1), one thing to know
before the record lines are written (P1), and four notes.

| Frozen file | sha256 reviewed | Verdict |
| --- | --- | --- |
| `docs/contracts/records.md` (§6.8, §6.12, §6.17, §8, beside main's §6.16) | 4eb138eb…2248 | approved |
| `docs/contracts/permissions.md` (§4.3, beside main's §1.4, §2.9 to §2.14, §3.11) | 9e2d7485…cf2d | approved |
| `packages/records/test/contract/owner-callers.allow.json` (new, `[]`) | 37517e5f…b570 | approved |

## 1. Do the rights on both rows still mean what the clauses say? Yes

Paths below are in `packages/records/src/` unless they are written in full.

- **Both rows.** The stored row: `locked(ctx, type, id, 'update')` (`store/owner.ts:78`, `store/write.ts:414-433`: read rule and
  lock, then the `update` rule). The new row: the same compiled condition, tested after the write (`store/owner.ts:149-152`).
  The guard compares the locked row (`store/owner.ts:84-92`) and does not depend on the policy.
- **Tag rules.** They are turned into `hidden` and `readonly` before the store sees a policy; a role that is not expanded gives
  nothing. `setRecordOwner` then applies `effectivePolicy` (`store/owner.ts:72`), so a computed field over a tagged field is hidden
  at any depth. Probed with the real `expandTagRules` and `buildAccessPolicy`: role-wide and per-type tags hide the field and the
  computed one; an unexpanded role and a malformed tag map answer `NotFoundError`; a `readonly` tag does not stop a hand-over,
  which is right, because the owner is a system field (permissions.md §1.4).
- **Named actions.** `setRecordOwner` reads `update` only (`store/access.ts`, `writeAccessOrNull`). `effectivePolicy` keeps `actions`
  and changes no action rule. No key gives the hand-over, and a refused `export` takes it from nobody.
- **Several branches, `via`.** Probed over two roles: the hand-over goes through exactly when another branch holds on the new
  row. Link rules use the same `compileRule` as `update`; `rights.test.ts` and `review.test.ts` cover them on both rows.
- **Preview and read-only.** `readOnlyPolicy`, also over an intersection (`packages/config/src/server/loader.ts:437,444`), makes `update`
  `{ allow: false }`: `ForbiddenError`. The same for the result of `actionPolicy`.
- **Limited principals.** `intersectPolicies` drops `via` and refuses a condition on a field the other side hides: refused. A run as
  a role has no user: refused by the guard, whatever its policy.
- **Hidden fields.** The answer, the conflict and the repeat go through the read access (`step.row`, `readAgain`). A rule about a
  hidden field refuses with `path: ''`.
- **`commandId`, kept totals.** Unchanged by main, and still as §6.14 and §6.17 say (`store/owner.ts:168-175`).

## 2. Did `update` change in a way `setRecordOwner` should follow? No

- Main did not touch `store/write.ts`, `access.ts`, `condition.ts`, `commands.ts`, `merge.ts` or `links.ts`. The track's only change to
  `write.ts` is the word `export` on six helpers.
- Line by line the two share: `locked`, `expectedVersionIssues`, `computeStored` with `changedComputed`, `checkRules`, `step.write`,
  `step.row`, `callerVersion`, `afterSave` with the new-row check, `withCommand`. They differ where §6.17 says so: the guard, no merge,
  the owner in the row the rules see, `computedSets` for the changed `save` values (never a long text).
- Main changed `afterSave` inside (`claimFiles` gets the staff id). Both paths call it; a hand-over never changes an attachment field.
- The context built in `store/owner.ts:69-76` has the same members as the one in `store/index.ts:20-27`. Main added none.
- **Reporting handle.** Probed: `setRecordOwner` and `update` fail with the same error ("the reporting copy is read-only"), nothing is
  written and no total is forgotten.
- **Audit detail.** `auditDetailsFor` goes by the object kind, not the action. It cuts `changes` to the fields the reader sees
  (`store/audit-detail.ts:114`) and keeps `owner` as written (`:122`). The ids in it are values of a system field, which is never hidden,
  and a reader who cannot read the record now gets `{}`. Tested in the new file.
- **`restrictStore`** (`packages/server/src/binding/by-keys.ts`) cannot restrict the function, since it is no method (N1).

## 3. Is the merged contract text consistent? Yes

- §6.16 (`allows`) and §6.17 stand once each, in order. §6.17 has main's §6.16 before it and no lost line. The number 6.13 occurs
  twice; it did so at the merge base.
- Permissions §2.9 "refuses every write (§4)", §3.11 and §2.13 are true for `setRecordOwner` as well (question 1). Nothing in T12D names
  the owner as an action or promises a right to it.
- §6.12 "each successful write is one `Change`" holds and has its row. §6.13 lists `create`, `update` and `remove`; §6.17 adds the
  history row of the hand-over. §6.8 "only `setRecordOwner` changes `owner_id` afterwards" is true of the record store and of all sources scanned.

## 4. Did the merge lose or change anything? No

- The files that differ between main and the merge are exactly those the track changed.
- Each file only the track changed is equal to the track's. Eleven files were changed by both. Their added and removed line counts
  against each parent equal what the other parent did, except `docs/DECISIONS.md` (the merge's own section, one blank line) and
  `autobuild/FABLE_OWED.md` (the track's line became a table row).
- The re-merge shows only conflict markers taken out, §6.16 put before §6.17, and the two new hashes. No marker is left.
- Both `merge of` record lines of d933e8a2c name the hashes of the two parents.

## 5. Do the attack tests still fail on wider forms? Yes, but for one (L1)

21 mutants, one at a time in a separate worktree, against the six existing test files that call the function and the new one:

| Mutant | Caught by the existing tests | By the new file |
| --- | --- | --- |
| guard: maker only; owner only; no user not refused; a support session skips it; the maker may take back; nobody owns | all 6 | none |
| guard skipped for an unconditional `update`, or for a `delete` right | both | both |
| guard skipped with a named action `owner` | **no** | yes |
| new row not checked | yes | yes |
| new row not checked when the rule has `via` | yes | no |
| new row not checked when the policy has `actions` | **no** | yes |
| new row not checked when the new owner is the giver | **no** | **no** (L1) |
| stored row: `create` rule asked | yes | yes |
| stored row: not checked | yes | no |
| `update` replaced by a named action; a refused `export` refuses | **no**, both | yes, both |
| `effectivePolicy` left out; totals not forgotten | both | none |
| hidden values in the answer; in the conflict | both | both |

The tests of the track did not cover named actions, so I added **`packages/records/test/owner/tags-actions.test.ts`** (6 tests on each
storage setting): named actions neither give nor take the hand-over; a field hidden by its tag, and what is computed from it, shows in no
answer, conflict, repeat, rule refusal or audit detail. `@erp/records` cannot import `@erp/permissions`, so it uses the expanded form of
the policy; the real expansion was probed in a throwaway test.

## 6. The commit dfbd020f7

- **`packages/db/src/generated/render.ts`: the entry is right.** It names `owner_id` twice: in the list of base columns a generated table
  must have (line 86) and in the index on it (line 292). It renders definitions of tables and indexes, never a write to a row.
- **`tools/perf/csv.ts`: the entry is right.** Lines 154 to 160 insert new rows with `gen_random_uuid()` ids and the owner of the copied row,
  in a workspace of the measurement. No stored record changes.
- The entries hide nothing: `assignsOwner` reads the same files on its own and still finds `store/owner.ts` alone.
- **The frozen list is stricter than before.** The list was a constant in a test that is not frozen; now a change needs a record
  line with a review too. Tried: a caller without a line fails `callers.test.ts`; with a line that test passes and the frozen check
  names the file; a line without a use fails; a missing file fails the frozen check.
- **§6.17 and §8 are true** as changed: the list is empty, the test holds the sources to it, and nothing calls the function.
- As I was told, I count neither the failing `node tools/checks/frozen.mjs` nor the removed line in `autobuild/FABLE_OWED.md` as a finding. I
  did not check the approval of the latter; no line for TIMPCO is left there.

## Findings

Blocking, high, medium: none.

**L1 (low, test gap).** No test asks the `update` rule on the new row when the new owner is the giver. The code is right. A later shortcut
"same owner, nothing to check" would let a person write a new version where `update` refuses them: a rule on `updatedBy` can hold on the
stored row and not on the new one. Proposed: in `packages/records/test/owner/review.test.ts`, a record made by ME, updated once by ANN; ME has
`update` when `updatedBy` is ANN; `update` without values and `setRecordOwner` to ME are both `forbidden`. I ran this case: it passes on the code
and fails on the mutant.

**P1 (before the record lines).** `tools/checks/frozen.mjs:26` accepts only `autobuild/reports/<letters and digits>.review.md` as the review of a
record line. The name of this report has a hyphen, so a line that cites it as it is named is refused. Rename the report, for example to
`TIMPCOmerge.review.md`, and cite `autobuild/reports/TIMPCOmerge.review.md`; the check also finds it in this archive folder.

Notes, no change asked for:

- **N1.** Main's rule that every wrapper restricting types also restricts `allows` cannot reach a function that is no method. The first
  caller that works for a type-restricted store must check the type itself. Put that into §6.17 with that caller.
- **N2.** The header of `store/audit-detail.ts` lists the files whose writes it reads (`write.ts`, `links.ts`, `numbering.ts`); `owner.ts` is one
  more. The code needs no change.
- **N3.** `typesWrittenByOthers` (`store/history.ts:92`) goes by who wrote, so a record handed to somebody who has not written it yet counts as
  the giver's. That fits configuration.md §7.14 as written, and all its content is the giver's.
- **N4.** `packages/records/test/owner/callers.test.ts`, which applies the frozen list, is itself not frozen, as before.

## What I ran

- In a worktree of dfbd020f7 (removed since): the owner tests, `part-40-settings.test.ts` and both `record-owner*.test.ts`: 8 files, 1,553 tests passed.
  Then the 21 mutants, the caller-list trials, and a throwaway probe (8 tests passed, removed). Two probe tests failed at first,
  because I called `getTenantDb` without its role; corrected, they passed.
- The new test file: 12 passed on the split layout and 12 on `RECORDS_TEST_LAYOUT=legacy`; `biome check` clean. No type check covers it, because
  `packages/records/tsconfig.json` includes `src` only.
- In the main tree with the new file: the same tests with `audit.test.ts`, `types-written-by-others.test.ts` and `named-actions`: 12 files,
  1,604 tests passed.
- `node tools/checks/frozen.mjs`: fails on the two record lines still to be written, and on nothing else.
- Not run: `pnpm verify` and the browser suites.
