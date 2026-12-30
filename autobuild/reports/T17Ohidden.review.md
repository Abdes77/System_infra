Verdict: approved after the second repair 856e2afd92, by reading; no must is left. Both shoulds of part two are closed. One small should is open (part three): a closed order is no longer asked for a wrong command id of `receipts.fromOrder`. No test ran, so the approval holds only once the report's test list is green.

First round (f819e8f3ec, e832208b60): changes needed, one must and three shoulds. All four are closed, see part two.

Second round (ffdd3a335b): approved, two shoulds. Both are closed, see part three.

# T17Ohidden, no refusal of an order or a receipt tells its state · Review

Read: commits f819e8f3ec and e832208b60 against 6f9b83b0ea, the two purchasing files whole, the store functions they call, the write path, the command journal, the guards 1700 to 1702, the runtime, the touched tests, and T15I's `forPoster` (ea04c2df81) and brief T15IS17a (ebf98c8214).

Code changed: no

## Found

### Must

1. **The id of the command tells the state** (`packages/server/src/purchasing/orders.ts:470` to `:473`, `:528`, `:563`; `receipts.ts:131`).
   - `command` asks for the right on this record first and claims the command id after it. `isBeside` lets what is said of the id through. The two answers therefore differ by whether the right holds, and the rule of the right may name the state. That is the role the builder's own test has: "no state, post on drafts alone" (`part-17-support.ts:352`).
   - Scenario: that member calls `orders.place` with a command id in capitals (the input schema takes it, `claimCommand` does not), or with one they used before.

     | Order | Answer |
     | --- | --- |
     | a draft | `VALIDATION` `invalid_format` (or `key_reused`) at `commandId` |
     | placed or cancelled | `VALIDATION` `hidden_field` at `id` |

     Nothing is written, so it can be asked of any order they may read, as often as they like. `receipts.post` is the same. With a rule "posted alone", `close`, `cancel` and `reverse` tell a placed or posted document from the rest.
   - It was so before this change (`FORBIDDEN` against `key_reused`), but the change claims to end it. These say it wrongly: the contract 6.2 ("What is said of the command id stays, for it is judged before the document is"), the second `- T17Ohidden:` line of `docs/DECISIONS.md` ("the same in every state"), TPO-4 ("only a command that is carried out tells them the state"), the comments at `orders.ts:527` and `:876`, and the report's table. The report calls T15I's masking of `key_reused` "a small difference"; it is what closes this.
   - Repair: in `ORDER.restsOn` and `RECEIPT.restsOn` an issue at `commandId` rests on `status` of the document (`{ order: ['status'] }`, `{ receipt: ['status'] }`) and not on nothing. Who sees the state is told as before, in the same order. `FROM_ORDER` stays as it is: there the claim comes before everything that is asked of the order. Correct the five texts, the hash and the CONTRACT line. Test: add to `asked()` in `part-17.test.ts` a command id in capitals and a used one, for `place`, `close`, `cancel`, `post` and `reverse`, in each state; and a role whose `post` holds on posted documents alone.

### Should

1. **`FORBIDDEN` for a missing right rests on `status` of the document alone, though the rule may read other hidden state** (`orders.ts:516`, `receipts.ts:135` to `:142`).
   - Receipts through their order: a role may post the receipts whose order it may change (`via` the order with `action: 'update'`), and may change orders while they are drafts, a rule the template already has for other documents. It sees the state of receipts and not that of orders. `receipts.post` on a draft receipt then answers `FORBIDDEN` when the order is placed or cancelled and `hidden_field` when it is a draft (`order_not_open`, masked). So it tells the state of the order.
   - `closed_at`: a role that sees `status`, not `closed_at`, and may post orders "not closed" gets `FORBIDDEN` of a closed order from `close` and `cancel`, and is carried out on an open one.
   - Repair: for a missing right on a receipt, rest on `OPEN.order` too; for one on an order, on `status` and `closed_at`. Or, narrower, only when the rule of `post` has a link or names a hidden field. If it is not repaired, say it as admitted in 6.2 and TPO-4.
2. **`operational-lines.test.ts` is loosened where only one answer is true** (`packages/records/test/documents/operational-lines.test.ts:869` to `:874`). The pair {`CONFLICT`, `document_posted`} is taken for a **save** with an older version too. A save that shares no field with what came meanwhile merges (`docs/contracts/records.md` 6.9), and the row "prices a draft" of the same table proves it (`save: 'ok'`). The system changes counters and figures, the member the description, so nothing but the state stands against the save. T15IS17a keeps this exact too: "only when the plan would merge is a posted document `document_posted`". Before the change the test was exact. Repair: allow the pair for `remove` and `remove order` alone; `save` stays exactly `document_posted`.
3. **No test holds the mask of `has_invoices`** (`orders.ts:568` to `:571`). `asked()` cancels an order that has goods received and invoiced, and `has_receipts` always comes first; `close.test.ts:426` has goods received as well. Take `order: ['status']` out of the `has_invoices` branch and every test stays green. Repair: in `close.test.ts`, "tell no reason that rests on what is hidden", cancel an order that is invoiced and not received as `noStatus`, want `HIDDEN`.

### Notes

1. **What a person now meets on a page that is out of date.** `packages/blocks/src/hooks.ts:881` and `:901` still say only "on `stale_version` load the draft again". Who may not see the state now gets `hidden_field` at `id`. It is usable: the runtime reads every record again after a failure too (`packages/runtime/src/data/purchasing.ts:58` to `:69`), nothing is sent again by itself, and a second press sends the new version. But the only words there are for this code (invoicing, `en.json:6047`) send the person to somebody else. Say in both comments, and in the T17OS17 row of `autobuild/UI_DEFERRED.md` for part 59, that `hidden_field` at `id` may only mean "changed meanwhile", so the text says: look again, then ask somebody. No page or block calls these procedures yet.
2. The schema that changed meanwhile (`orders.ts:406`) is `stale()` as well and is now `hidden_field` for who may not see the state, at `receipts.fromOrder` too. It is the same in every state, so the mask is not needed; it does no harm.
3. A `FORBIDDEN` or `CONFLICT` for somebody who sees the state now opens one more read transaction that asks nothing (`orders.ts:612` to `:615`). If that read fails, the caller gets its error in place of the refusal. Skipping it when only headers are named avoids both.
4. Errors that are not judged reach the caller as they are, and some are reached in one state only: a query that is too slow (`QUERY_LIMIT` from the counting of lines), the end of the transaction at 5,000 ms near 1,000 lines (T17O-F7), a deadlock, the plain error at `receipts.ts:627`. None can be brought about at will on an ordinary document. One sentence in TPO-4 would do.
5. Time: a wrong total or other lines of a draft cost the reading and locking of its lines, a placed order is refused after one lock. With hundreds of lines that can be measured. The report says it was not looked at; the threat model does not name it.
6. `orders.cancel` with `has_receipts` tells who sees the order's state and counters, but not the state of receipts, that some receipt is posted. The counter says the same to them. TPO-4 covers it in sense, not in words.
7. The removal with a wrong version left case 2 of `part-17.test.ts` while `records.md` 6.10 still says "before the version rule". Nothing is lost today: `packages/records/test/documents/store-writes.test.ts:662` holds it, and T15IS17a changes that line. After its merge the pair in `operational-lines.test.ts` can be exact again (`CONFLICT`).
8. `frozen.mjs --reviewed` names T17OS07a, T17OS08 and T17OS10 besides this review: their review files are not under `autobuild/reports`. Not of this step.

## The five questions

1. **Every procedure, statement by statement.** "Same" means one answer in every state for who may not see it.

   | What | Result |
   | --- | --- |
   | `orders.calculate`, `status` hidden | same: `FORBIDDEN` before the state is read. `closed_at` is not read |
   | `place`, `close`, `cancel`, `post`, `reverse`, `status` hidden, `post` without a condition | same: every `ValidationError`, `CONFLICT` and `FORBIDDEN` is `hidden_field` at `id`; the command id is judged first, alike in every state |
   | the same, the rule of `post` names the state | **differs by the command id** (must 1) |
   | `closed_at` hidden, or `status` of the order alone | same for `fromOrder` and `post`, `stale_version` for other lines too. A wrong version of the receipt comes before the order and is the same. Rest: should 1 |
   | `status` of the receipt alone hidden | same for `post` and `reverse`; note 6 |
   | rules on own records | not readable: `NOT_FOUND`. Readable without the right: `hidden_field`, whatever the state |
   | no `post` on the type | `FORBIDDEN`, whatever the state |
   | not readable, not there, another tenant's, malformed id | `NOT_FOUND`, word for word the same. A rule for reading that names the state tells it, as the contract admits |
   | a command sent again | answered only to who has the right today; it was carried out by them |
   | refusals of the guards 1700 to 1702 | the four codes become a `ValidationError` at `id` and are masked. There is no deferred trigger, so none comes at the commit. A database error of another kind passes (note 4) |

   HTTP status and data: 422 with one issue, no `current`, no `reason`; `Stale.at` never leaves the server. Side effects of a refusal: none stays. Claim, audit row, events, change log and number are one transaction and are undone; the counter is a row, not a sequence. So the same command id can be used again.
2. **Masked too much: no.** The owner and who sees the state are told as before, in the same order; no staff path calls these functions. The runtime passes the codes on and depends on none; no loop and no repeat (note 1).
3. **`has_receipts` and `has_invoices`: the reversal is right.** They are answers a draft does not give, and the order for this step allows none; the counters may still show it, which TPO-4 now says. Contract, threat model and `DECISIONS.md` agree with each other, except for the command id (must 1). The older T17OS08, T17OS14 and T17OS17 lines stay and are named as ended. No brief of a later step (T17OS20 to T17OS22) names the codes. The hash 0ab39898 is right in the manifest and in the CONTRACT line; the line names its clause and reason.
4. **Tests.** The turned case 4 demands equal answers: seven refusals, three states, three roles, with the control beside it. The oracle takes its rule from 6.2 and imports nothing of the product; it knows nothing of the command id, so the matrix cannot find must 1. Taking away the mask of the version, the total, the lines, the missing right or `has_receipts` turns a test red; that of `has_invoices` does not (should 3). Loosened: should 2. No other test was found that would now be red: the old answers in `packages/server/test`, `packages/runtime/test`, `packages/api-contract`, `apps`, `e2e` and `templates` are asked by callers who see the state, or are mocks.
5. **Style: good.** Widening `forMember` was the small way: one place for all seven, and the special case of `fromOrder` is gone. `NO_RIGHT` and `Stale.at` stay inside the server.

## Ran

Without any database: `tsc --noEmit` of `packages/server`, `packages/permissions`, `packages/api-contract`, no error; biome on the ten changed code files, clean; `frozen`, `neutral-words`, `markers`, `imports`, `contract`, exit 0; `frozen --reviewed`, red for the review files that are missing (note 8). That the input schema takes a UUID in capitals was tried with the installed library.

## Not checked

- Every behaviour: no vitest, K1, K2, `pnpm check` or `pnpm verify` ran, by order. Must 1 and the shoulds are from reading, not from a run.
- The type check of the test files, and how long the matrix takes with the new cases.
- What `records.*`, the history, the audit log and the change feed tell of a hidden state (T15IS17a and later).
- The invoicing half of the same work in T15I, beyond the parts named above.

Open after the first round: must 1, shoulds 1 to 3 (closed, below)

---

# Part two: the repair ffdd3a335b

Read: the commit against 085cc35dae, `conditionFields` (`packages/config/src/format/refs.ts`), the joining of roles (`packages/permissions/src/policy.ts`), the compiling of a rule with its links (`packages/records/src/store/condition.ts`), the formula modes, and the rules on test limits in `docs/HOWTO.md`.

Code changed: no

## The four findings of the first round

| Finding | Result |
| --- | --- |
| Must 1, the command id | **Closed.** An issue at `commandId` rests on `status` for the five commands. A draft and a placed order now both answer `hidden_field` at `id` to an id in capitals and to a used one. Who sees the state is told as before, in the same order. `receipts.fromOrder` rightly keeps saying it: there the claim comes before the state. Tested for five commands, two faults, three states, with "drafts alone" and "posted alone" |
| Should 1, a right by other hidden state | **Closed for the two scenarios named** (receipts of the draft orders they may change; orders without a closing time). The builder is right that masking only the missing right would not do: a wrong version or id would still show that the right holds. What it misses: should 1 below |
| Should 2, `save` in `operational-lines.test.ts` | **Closed.** The pair is taken for `remove` and `remove order` alone |
| Should 3, `has_invoices` | **Closed.** `close.test.ts` cancels an order invoiced and not received, without `status` and with it. Taking the mask away turns it red |

## Found

### Must

None.

### Should

1. **`rightTells` looks for `status` and `closed_at` by name, and a rule can go by the state without naming them** (`packages/server/src/purchasing/orders.ts:594` to `:601`).
   - **Another hidden field that follows the state.** `number`, `posted_at`, `posted_by` and `receipt_state` of an order are empty on a draft and set by the placing. Scenario: a role that sees the state of receipts, from which `status` and `number` of orders are hidden, may change orders "without a number" and post the receipts of the orders it may change. `receipts.post` with a wrong version answers `stale_version` when the order is a draft (the right holds) and `FORBIDDEN` when it is placed or cancelled. Nothing is written. A formula of the tenant over `number` or `posted_at` does the same: it is stored, and hidden with what it reads.
   - **Another link.** Only the link of the column `order_id` is followed. A reference field of the tenant's own, from a receipt to a second order, or from an order to a receipt or an order, is not looked at, so the state of that other document is told in the same way.
   - Repair: once a state of the order is hidden, ask whether the rule names **any** field of the order that is hidden from the caller. A field they see tells them nothing new, so this finds every case and masks nobody whose rule rests on visible fields. Follow every link of the rule by the type it leads to, not by the column. It still costs no statement. The words of contract 6.2 and of `postsByHidden` in the oracle change with it, and one role with `number` hidden goes into the case. If it is not repaired, say it as admitted in both places: today 6.2 describes exactly what the code does, but nobody is told that the rest stays open, and TPO-4 says "only a command that is carried out tells them the state".
2. **The limit of 30 s was set without a measurement** (`packages/permissions/test/matrix/part-17.test.ts:833`, `:861`, `:1019`).
   - The limit itself is no stranger: this file and its neighbours have cases with 30 s and 60 s. But the first two cases had none in the version of the first round, whose report said they were split "so that none needs a longer limit". They grew from 21 to 51 calls and got the longer limit instead. `docs/HOWTO.md:1616` wants every run of a test beside the whole suite under 5 s, and `:1618` forbids a timeout as the repair of a slow one.
   - Splitting is the better way and costs nothing, for the documents are made in a hook: `asked()` becomes two functions, the refusals (21 calls) and the command id (30 calls, or by orders and receipts), each a case of its own for each role. The new last case becomes two, one for each role, with its documents made in the hook. Then take the limits away and measure with `tools/test/under-load.mjs`. Keep a limit only where the measurement asks for one, and write the figure in the report.

### Notes

1. **A reading rule that names the state** is not caught by `rightTells`, and need not be. An order that may be read only while it is placed answers `NOT_FOUND`, and `receipts.post` answers `unknown_order` on such an order. The same person learns it from any read. But the second `- T17Ohidden:` line says `NOT_FOUND` is "the same in every state", and TPO-4 does not name it. One half sentence in each puts it right.
2. The builder left note 3 of the first round (one read more for a refusal) with the reason that a failed read must not open the mask. The reason holds. Skipping the read when only headers are named would open nothing either; it stays a matter of cost.
3. `packages/api-contract/src/contract/purchasing.ts:45` to `:48` names the command id, and not that the same holds where the right goes by a hidden state. The contract and TPO-4 do.

## The questions of this round

1. **The four findings:** closed, see the table.
2. **`rightTells`:**

   | Way a rule can rest on the state | Found |
   | --- | --- |
   | nested `and`, `or`, `not`, `empty`, lists, either side of a comparison | yes, `conditionFields` walks all of them |
   | several roles | yes: it reads the joined policy. A role that allows without a condition takes the condition away, and nothing is masked |
   | hidden by one role, shown by another | yes: the joined policy no longer hides the field |
   | the receipt's link to its order, "orders they may read" or "may change" | yes: the reading rule, and the changing rule beside it. The store follows one step only, and so does this |
   | a condition beside the link | yes for an order. For a receipt it reads the receipt, whose hidden state masks everything anyway |
   | through lines | cannot occur: the header has no link to its lines, and a rule names fields of its own record only |
   | own records, org units, attributes of the person | rest on no state, and nothing is masked |
   | a formula over `status` or `closed_at` | harmless: these two change after the placing, so such a formula is never stored and a condition on it sees no value |
   | another hidden field that follows the state, or a formula over one | **missed**, should 1 |
   | a link of the tenant's own to another order or receipt | **missed**, should 1 |

   It masks nobody whose rule rests on nothing hidden: without a hidden state it ends at once, and the test has the control ("no order closing time"). It costs no statement, only a walk over the rule, and only on a refusal. The remainder stands in neither 6.2 nor TPO-4 (should 1).
3. **The oracle:** `expectedOfId` derives from the contract: from its sentences on the id, on `receipts.fromOrder` and on the rule of `post`. It imports nothing of the product, walks conditions with its own function and joins the roles itself, so it would find a fault in `rightTells` as the contract has it. It cannot find should 1, for the contract has the same gap.
4. **The limit:** the custom of the file, but raised without a measurement. Splitting is better (should 2).
5. **Hash, CONTRACT line, texts:** right. The file hashes to a384ecee, the same in the manifest and in the line, and the line names the new clause. 6.2, `DECISIONS.md`, TPO-4, the comments, `hooks.ts`, `UI_DEFERRED.md` and the report say what the code does, but for note 1 and the claim of TPO-4 in should 1.

## Ran

Without any database: `tsc --noEmit` of `packages/server`, `packages/permissions`, `packages/api-contract` and `packages/blocks`, no error; biome on the nine code files of the commit, no error, one warning in `packages/blocks/src/hooks.ts` (an unused import that this commit did not add); `frozen` and `imports`, exit 0.

## Not checked

- Every behaviour, as in the first round: no vitest, K1, K2, `pnpm check` or `pnpm verify` ran, by order. Should 1 is from reading, not from a run. So is that the new cases pass.
- How long the cases take, with or without the limit.
- The type check of the test files; the builder reports one.

Open: shoulds 1 and 2 of part two; then the test list of the report; then the answers of `operational-lines.test.ts` once T15IS17a is merged

# Part three: the second repair 856e2afd92

Code changed: no. Judged: only what changed since ffdd3a335b.

## Must

None.

## Should

1. `packages/permissions/test/matrix/part-17.test.ts:877` (the case "fromOrder says of a wrong command id what it is"): one assertion was lost in the split. At ffdd3a335b both roles asked `receipts.fromOrder` with a command id in capitals of a draft, a placed, a closed and a cancelled order. The new case asks it of `orders`: a draft, a placed and a cancelled one. The closed order is missing, and one of the two roles is the one that does not see the closing time.
   Scenario: a later change that looks at the closing time before the command id gives another answer for a closed order only, and no case here fails.
   Repair: ask it of a closed order as well, for example in the case at `:945`, which has all four. The sentence "Nothing asked before is left out" in the report is wrong until then. The code itself is right today: the id is judged before the order is read.

## Notes

1. `packages/server/src/purchasing/orders.ts:589`: `rightTells` now masks more than it must. A member with a state hidden, whose `post` rule names a hidden field that has nothing to do with the state, gets `hidden_field` in place of `FORBIDDEN` or the reason. Acceptable: the code cannot know which field follows the state, the answer is not false, nothing more is told, and a command that is allowed still succeeds. It takes three things together: a hidden state, a conditional right, and a hidden field in that condition. Contract 6.2 says it ("whichever it is"), and so do TPO-4, `docs/DECISIONS.md` and the comment of `orders.place`.
2. The same function counts the state of either kind: an order whose state is wholly seen is masked too when receipts are not readable, or their state is hidden, and the rule names a hidden field. 6.2 covers it ("or such documents are"). `context.test.ts` tries the hidden state of a receipt for a command on an order, but only through a link. It does not try a caller who cannot read receipts at all. One more line there would hold it.
3. The documents of the split cases are made in `beforeAll` hooks (`part-17.test.ts:753`, `:1004`) without a limit of their own, so the default of a hook holds. That is the right form, but it is not measured; item 9 of the report's list names the cases only. Watch the hooks in the same run.

## What was judged and found right

- Should 1 of part two is closed. With `status` and `number` hidden and a rule "without a number", `byHidden` finds the hidden `number`, on the document itself or through the link, and every refusal is `hidden_field` at `id`. A formula over a hidden field counts as hidden, and the target of a link is found by its type, so a link the tenant added counts as well.
- It does not mask for who sees the whole state, for a rule on visible fields or on one's own records only, or where another role gives the right without a condition. No statement is spent on it.
- Should 2 of part two is closed: the cases are split by role and by kind, and the limits this step had brought are gone. Those from before the step stay. Compared one by one, every other assertion is kept, and some are stronger: the answers on orders are now held against the model too.
- The oracle follows 6.2 and imports nothing of the product. The operator `empty` in the shared model is an addition only.
- The three new cases on `rightTells` ask both ways, masked and not masked.
- The words of 6.2, TPO-4, `docs/DECISIONS.md` and the comment in the api contract agree with the code. `NOT_FOUND` and `unknown_order` by a rule for reading are now named (note 1 of part two).
- The hash of `docs/contracts/permissions.md` is the same in the file, in `tools/contract-frozen.json` and in the `- CONTRACT` line (`e535b06b...`), and the line names the clause.

Run: `tsc` of `packages/server`, `packages/permissions` and `packages/api-contract` (no error), biome on the seven code files of the commit (clean), `frozen` and `imports` (ok).

## Not checked

- Every behaviour: no vitest, K1, K2, `pnpm check` or `pnpm verify` ran, by order. That the new cases pass, and how long they and their hooks take, is not proven.
- The type check of the test files; the report names eleven older errors in `context.test.ts` under that configuration.

Open: should 1 of part three; then the test list of the report; then the answers of `operational-lines.test.ts` once T15IS17a is merged

The should of part three was repaired by the coordinator right after: the case on the state of an order asks the wrong command id of the closed order again, for both roles. Not run.
