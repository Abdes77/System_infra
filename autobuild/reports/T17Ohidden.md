STATUS: DONE

# T17Ohidden: no refusal of an order or a receipt tells its state to who may not see it

The tests of this step and all of purchasing have run and are green (30 December 2026, figures under "Ran"). `pnpm check`, K1, K2 and `pnpm verify` have not run, by order: they are the coordinator's, see "To run later".

## The first run of the tests, and what was red

The 33 cases below were red. No answer of the product was looser than contract 6.2; one text was missing. No expectation was loosened, no limit raised, nothing skipped.

| Red | Cause | At fault | Repair |
| --- | --- | --- | --- |
| `receipt-refusals.test.ts`, 23 | `testApp()` without a role cache of its own uses the one of the process, which keeps a member's roles for 30 s (`docs/contracts/permissions.md` 7.5). The file gives one member another role in each case, so the answers were those of the role before | set-up | an app whose cache keeps nothing, as the matrix and the upgrade tests have it |
| `hardening.test.ts`, 1: 200 in place of 403 | the same: the member had the role `purchasing` seconds before. The product gives old rights for at most 30 s, as the contract says | set-up | the same |
| `context.test.ts`, 2 | `adminWithout` wrote the hidden fields into the rule it was given, so the next call hid them too | set-up | it copies the rule |
| `flow.test.ts`, 1 | the sum of a number over no value was wanted as null; `docs/contracts/records.md` 6.7 says 0, and no amount for money | expectation | as the contract has it |
| `part-17.test.ts` case 4, 4 | giving the member other roles writes an audit row and an event; the count before was taken ahead of it. The difference was one of each for every change of roles, and commands, changes, numbers and versions stayed | set-up | counted anew after each change of roles (`leavesNothing`), so each role has its own proof |
| `part-17.test.ts` case 3, 1 | the copy of a template's type has a default value and an org unit field, whose features were off, so the draft was refused before the rule that is tested | set-up | `records.formulas` and `access.rules` are on in this file |
| `assistant/card.test.ts`, 1 | `expectedLines` of `receipts.post` had no label. The card of that action writes its own rows, so nobody saw it | product, a text | `assistant.card.expectedLines` in the server's catalog and in its copy for the screens, the test language made anew |

## Second repair (part two of `autobuild/reports/T17Ohidden.review.md`: approved, two shoulds, three notes)

- **Should 1, done.** Once a state of an order or of a receipt is hidden, `rightTells` counts any field that is hidden from the caller and that the rule of `post` names, in its own condition or in that of the record a link leads to, by the type of the target and not by the column. It asks nothing of the database. A rule that names visible fields only masks nothing. It goes a little further than the finding: hidden fields of the receipt and of other linked types count too, because a stored formula there may read the order. So a member with a state hidden, whose rule goes by a hidden field that has nothing to do with the state, now gets `hidden_field` in place of `FORBIDDEN` or the reason. Contract 6.2, hash, `- CONTRACT` line, TPO-4, `docs/DECISIONS.md` and the oracle follow. Tests: a role with `status` and `number` hidden and the rule "without a number"; and in `context.test.ts`, on copies of the schema, the function itself with a tenant's own links (order to order, receipt to order, order to receipt) and a formula, each with what must not be masked.
- **Should 2, done.** The refusals (21 calls) and the command id (18 calls on orders, 12 on receipts) are cases of their own for each role; `receipts.fromOrder` with a wrong id has one case; the last case is one for each role and one for the controls, its documents made in a hook. The three limits of 30 s are gone, and the 60 s of the hook this step added, which was not measured either. The limits from before this step stay. Nothing asked before is left out. The slowest case of case 4 took 2.8 s with 21 other files beside it, the split ones up to 2.2 s; not measured beside the whole suite.
- **Note 1, done**: `NOT_FOUND` in the second `- T17Ohidden:` line and TPO-4. **Note 3, done**: the comment of `orders.place`. **Note 2, left**, as ordered.

## First repair (part one of the review)

- **Must 1, done.** What is said of the command id rests on `status` of the document, for the right on this record is asked before it; `receipts.fromOrder` says it always, as before. Corrected: the contract §6.2 with its hash and `- CONTRACT` line, the second `- T17Ohidden:` line, TPO-4, the comments, the table below. Tests: `asked()` sends a malformed and a used id for the five commands in each state, a fourth role posts posted documents alone, and the oracle has the rule (`expectedOfId`).
- **Should 1, done in the narrower form the review names, and for every refusal.** Letting only the missing right rest on more would not have closed it: a wrong version or a malformed id would still have been answered where the right holds and hidden where it does not. So where the rule of `post` itself names the hidden `status` or `closed_at` of the order, by its condition or through the link of a receipt to its order, every refusal is `hidden_field` at `id` (`rightTells` in `orders.ts`). For everybody else nothing changes. In 6.2, TPO-4 and the oracle. Widened by the second repair.
- **Should 2, done.** Two answers are taken for `remove` and `remove order` alone; a save of an older version is exactly `document_posted`.
- **Should 3, done.** `close.test.ts` cancels an order that is invoiced and not received, without `status` (hidden) and with it (`has_invoices`).
- **Notes 1, 4 and 5, done**: the comments of `placeOrder` and `postReceipt` in `hooks.ts`, the T17OS17 row of `UI_DEFERRED.md`, and time and errors that are no refusal in TPO-4.
- **Note 3, left.** When the read that asks for hidden rows fails, it is not known whether the refusal may be told, so answering the refusal itself would open what the mask closes. Its cost is one more short read for a refusal.
- **Notes 2, 6, 7 and 8, left**: the review asks nothing of this step there.

## Piece 1: the procedures of `purchasing.*`

Shape of T15I (`forPoster` in its `packages/server/src/invoicing/post.ts`, step T15IS17, commit ea04c2df81): from whom `status` is hidden, a refusal is `hidden_field` at `id`. Its function is private to invoices and its commit is not in our branch, so ours (`forMember` in `orders.ts`) was widened; nothing is copied.

- `packages/server/src/purchasing/orders.ts`: `forMember` judges `CONFLICT` and `FORBIDDEN` as well as `VALIDATION`; `stale()` carries which member of the input is wrong (server only, never sent); the check of the right on this record moved inside the masking; `has_receipts` and `has_invoices` rest on `status` too.
- `packages/server/src/purchasing/receipts.ts`: other lines than shown rest on the state of the receipt and of its order, another version on that of the receipt alone; the special case of `receipts.fromOrder` for `FORBIDDEN` is gone, `forMember` does it.
- `packages/api-contract/src/contract/purchasing.ts`: comments only.
- `docs/contracts/permissions.md` §6.2 (frozen; `tools/contract-frozen.json` written anew, `- CONTRACT` line in `docs/DECISIONS.md`), `docs/THREAT_MODEL.md` TPO-4, two `- T17Ohidden:` lines in `docs/DECISIONS.md`.

`packages/permissions/src` has nothing about purchasing and is unchanged. For who sees the state no answer and no order of checks changed.

### Answers to a caller without `status`

"hidden" is `VALIDATION` `hidden_field` at `id`. Read from the code, not from a run. "Was" is named only where it differs.

| Procedure, what is wrong | draft | placed / posted | cancelled / reversed |
| --- | --- | --- | --- |
| `orders.calculate` | `FORBIDDEN` | `FORBIDDEN` | `FORBIDDEN` |
| `orders.place`, wrong version | hidden (was `stale_version`) | hidden | hidden |
| `orders.place`, wrong total | hidden (was `stale_version`) | hidden | hidden |
| `orders.place`, supplier or products changed meanwhile | hidden (was `stale_version`) | hidden | hidden |
| `orders.place`, anything else against it | hidden | hidden | hidden |
| `orders.place`, nothing wrong | carried out | hidden | hidden |
| `orders.close`, a line that is none | hidden | hidden | hidden |
| `orders.close`, nothing wrong | hidden | carried out | hidden |
| `orders.cancel`, goods received or invoiced | hidden | hidden (was `has_receipts`, `has_invoices`) | hidden |
| `orders.cancel`, nothing wrong | hidden | carried out | hidden |
| `receipts.post`, wrong version or other lines | hidden (was `stale_version`) | hidden | hidden |
| `receipts.post`, anything else against it | hidden | hidden | hidden |
| `receipts.post`, nothing wrong | carried out | hidden | hidden |
| `receipts.reverse`, goods invoiced | hidden | hidden | hidden |
| `receipts.reverse`, nothing wrong | hidden | carried out | hidden |
| `place`, `close`, `cancel`, `post`, `reverse`: `post` on other records, not on this one | hidden (was `FORBIDDEN`) | hidden (was `FORBIDDEN`) | hidden (was `FORBIDDEN`) |
| the same five: `post` on no record of the type | `FORBIDDEN` | `FORBIDDEN` | `FORBIDDEN` |
| the same five: command id malformed or used for something else | hidden (was `invalid_format`, `key_reused`) | hidden (was the same) | hidden (was the same) |

Two answers rest on the state of the order, which is `status` and `closed_at`, for who may not see one of the two:

| Procedure | order open | order a draft, closed or cancelled |
| --- | --- | --- |
| `receipts.fromOrder`, anything against it, a right that fails on the new rows too | `hidden_field` at `orderId` | `hidden_field` at `orderId` |
| `receipts.fromOrder`, no right to create at all | `FORBIDDEN` | `FORBIDDEN` |
| `receipts.fromOrder`, command id malformed or used for something else | `invalid_format`, `key_reused` at `commandId` | the same |
| `receipts.post`, other lines than shown | hidden (was `stale_version`) | hidden |
| `receipts.post`, wrong version, the state of the receipt seen | `stale_version` | `stale_version` |
| `place`, `close`, `cancel`, `post`, `reverse`, anything against it, a state hidden and the rule of `post` names a hidden field | hidden | hidden |

### Still told

- A command that is carried out, and the same command sent again, which is answered.
- `NOT_FOUND`, where the rule for reading itself names the state, and `unknown_order` for the order of a receipt. The record is then not there for them at all.
- The other fields a role shows (`number`, `posted_at`, the counters).
- `records.update` and `records.remove` with a wrong version: the record store, T15IS17a of track T15I, until it is merged.
- How long a refusal takes, and errors that are no refusal. Named in TPO-4, not closed.

### Tests of piece 1

- `packages/permissions/test/matrix/part-17.test.ts`: "a wrong version tells who may not see the state a draft from the rest ..." is turned round. Seven refusals and ten of the command id, each asked of three states: one answer, for four roles (no state; no state and `post` on drafts alone, or on posted documents alone; no state and no `post`), the same of who sees the state as the control, and the older part on totals, lines, goods and supplier as a case of its own. Several cases in place of one, none with a limit of its own; the documents are made once in a hook. The case on the state of an order wants `hidden_field` for wrong lines and has a role that sees the receipt's state.
- `part-17-oracle.ts`: a wrong total, wrong lines and a right missing on this record are hidden where the state is. `part-17-support.ts`: one more caller, "no state, post on some documents" (7 more cells of case 1), and seven roles of case 4. `actions-oracle.ts`: the model knows the operator `empty`.
- `packages/server/test/purchasing/place.test.ts`, `close.test.ts`, `receipts.test.ts`: the same through the functions, in every state, with who sees the state beside it.

## Piece 2: the store's order of "wrong version" and `document_posted`

- `packages/records/test/documents/operational-lines.test.ts`, "operational locks: the system ... and a member waits": the member names versions now. For each of the three steps that leave a fixed order there are two cases. With the versions the system leaves, nothing but the state stands against the write: exactly `document_posted`. With those from before, both refusals are true for a removal: exactly `CONFLICT` or `document_posted`; a save, which is merged and so has only the state against it, a new line, which has no version, and a removal of an order nobody wrote stay exactly `document_posted`. That the member waits, that no line is locked meanwhile and that nothing changes is asked in all of them. The row about a draft is as it was.
- The same file, "a member comes first on a posted order": the removal of the order named version 1 while the order stood at 2, so both were true. It names 2 now, and the exact code stays.
- `part-17.test.ts`, case 2: the removal with `version + 7` is taken out. It proved only that the state is said before the version, which is the order that changes. The removal with the right version stays, exact.

Read and left as they are:

- `place`, `close` and `receipts.test.ts` (saves beside a command, 20 rounds): they take a `ConflictError` or `document_posted` and nothing else, where both can be.
- `flow.test.ts`, `crm-template.test.ts`: the version is read just before, so it is the right one.
- `concurrency.test.ts`: a call that gets `CONFLICT` is sent again with the version read anew, and ends in `document_posted`. See "Unverified".
- `packages/server-admin/test` (`purchasing-upgrade`, `lifecycle/purchasing-documents`) and `packages/db/test/documents/purchasing-guards.test.ts`: none asks the store for this. The last speaks to the guards of the database directly.

## Ran

Tests, 30 December 2026, after the last change:

- `pnpm test` of `packages/server/test/purchasing`, both `part-17` files of the matrix, `isolation/part-17.test.ts` and `assistant/card.test.ts`: 22 files, 928 passed, none red.
- `pnpm test` of `isolation/part-17.test.ts`, `packages/server/test/assistant`, `packages/api-contract/test`, `packages/runtime/test/purchasing` and the two purchasing files of `packages/server-admin/test`: with `packages/i18n/test`, 47 files, 1920 passed, none red.
- By the coordinator, on what did not change since: `operational-lines.test.ts` with `purchasing-guards.test.ts` 457 passed, the contract tests of permissions 831 passed.
- The masks were taken out for a moment, to see that a test holds each: `rightTells` (6 cases red), the command id (2), `has_invoices` (1). The file is as it was.

Static:

- `tsc --noEmit` of `packages/server`, `packages/permissions`, `packages/api-contract`: exit 0. These leave tests out, so the five touched test files, with the oracle and support files they import, were also checked with a configuration of their own: no error in them. It shows four errors in three files this step did not touch (`packages/records/test/documents/support.ts` 467, `packages/server/test/procedures/support.ts` 9 and 101, `packages/server/test/purchasing/support.ts` 550).
- biome on the touched folders and files: no error; one warning in `packages/blocks/src/hooks.ts` (the unused import `Values`), which was there before.
- After the repair: `tsc` of the four packages (`packages/blocks` too) and of the touched test files, biome, `frozen`, `neutral-words`, `markers`, `literal-text`, `imports`, `no-crm-code`, `contract` ran again, with the same results. The others of the next line ran before it only.
- After the second repair: `tsc` of `packages/server`, `packages/permissions`, `packages/api-contract` and of the touched test files (no error in the new lines; `context.test.ts` shows eleven old ones on `RecordRow | null` under that configuration), biome (clean), and the same checks: exit 0.
- `frozen` ("54 frozen files match the manifest"), `neutral-words`, `markers`, `literal-text`, `imports`, `no-crm-code`, `contract`, `settings-docs`, `owner-docs`, `egress-only`, `no-eval` of `tools/checks`: exit 0.

## To run later

1. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm verify`.
2. After track T15I's T15IS17a is merged: `concurrency.test.ts`, the two `part-17` files of the matrix and `operational-lines.test.ts` again.
3. `node tools/test/under-load.mjs --runs 20 --file packages/permissions/test/matrix/part-17.test.ts --name '<case>'` for the split cases of case 4 (every run under 5 s).
4. `node tools/checks/frozen.mjs --reviewed`; the reviewer found it red for the review files of T17OS07a, T17OS08 and T17OS10, which are not under `autobuild/reports`.

## For track T15I

- Its brief T15IS17a lists the tests that lean on the old order and cannot name ours, for they are not in its branch: `operational-lines.test.ts`, `part-17.test.ts` case 2 and `concurrency.test.ts`. The first two hold with either order now.
- Finding T17O-F9 (three refusals of a posting left unmasked) looks closed by its T15IS17: `forPoster` asks for the status before `isBeside`. Read in its branch, not tested; the row in `autobuild/FINDINGS.md` is not changed here.
- It masks `key_reused`; ours does too now, and `invalid_format` at `commandId`. Whether a rule of `post` that names a hidden state of another record (should 1) matters for invoices was not looked at.
- Both tracks change `docs/contracts/permissions.md` §6.2, one long line: the merge will conflict there.

## Unverified

- How the cases do beside the whole suite. In the run above the walk of `flow.test.ts` took 34 s with 21 files beside it, of the 120 s it has had since T17OS17. Its 4.9 s in the first run were only the way to the first stage, where it was red. Some other old cases of purchasing take 5 s to 21 s there.
- `concurrency.test.ts` after T15IS17a: a removal of a line of a placed order may then get `CONFLICT` and be sent again while receipts move that line. The test allows ten repeats; by reading that is enough, but it was not measured.
- The review has not seen the second repair: `rightTells` as it is now, and the new words of 6.2.

`Deviations:` `has_receipts` and `has_invoices` of `orders.cancel` are hidden too. T17OS17 had ruled that they may be told, because the counters say as much; the order for this step allows no answer that tells the state. The removal of that exception is in the contract and in `docs/DECISIONS.md`.

`Skipped:` no live check exists for this step.

`Searched:` nothing outside: platform-specific code (rule 14).
