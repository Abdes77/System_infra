Verdict: changes needed. One must: the id of the command still tells the state to a caller whose right `post` rests on it. Three shoulds. For who sees everything no answer and no order of checks changed. All of this is from reading; no test ran.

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

Open: must 1, shoulds 1 to 3; then the test list of the report, with the new cases; then T15IS17a's order in `operational-lines.test.ts`
