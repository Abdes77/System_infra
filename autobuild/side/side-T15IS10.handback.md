**Moved onto 9874eea6a, the pushed T15IS08, without a change of content. <!--V-->Not run there yet; the results below are of the tree before.**

# T15IS10, moved onto a95aa5541 with T15IS14, 04, 08, 06 and 09 (24 December 2026)

`t15i-side-T15IS10.patch` applies plainly after T15IS09; its code is the same. Three `- CONTRACT` lines have the hashes of this tree (`pnpm contract:record`).

- **Events for every row (T15D's head a36d9255c, read, not run on it):** yes. Recording and voiding write only the head of the invoice and emit its `record.updated`; when nothing changed, no version and no event. `expectEventPerVersion` compares, for the head, each line and each tax row, deleted ones too, every version of the history with its `record.*` event. Tests in `payments.test.ts`: after recording and after voiding. `checkWrite` and `setRecordOwner` are not called; no write to a posted document goes past the system writes.

Results on this tree, through the lock:
- on f0f58effb: typecheck, lint, check 0; `invoicing` with `packages/api-contract` 495 passed, one skipped (KINV1's measured run); isolation files and billing matrix 592 of 592; contract 831 of 831. Not run: K1, K2, the full verify.

What follows is the hand-back of the older base; where the two differ, the above counts.

---

# T15IS10, payments: hand-back of the side agent (24 December 2026)

- Patch `t15i-side-T15IS10.patch`, lines `side-T15IS10.lines` (three `CONTRACT` lines among them). Apply after 01b, 01b-number, 14, 05c, 04, 08, 06, 09 on cef9c4545; all nine apply in this order with `git apply --cached` and give the local head, `docs/DECISIONS.md` aside.
- Frozen: `docs/contracts/permissions.md` 6.1 and 6.2, `system-importers.allow.json`, `system-importers.test.ts` (twelve entries). They need the independent review. No migration; nothing in `packages/tax`, `packages/records/src` or `packages/permissions/src` changed. `tools/contract-frozen.json` is on this base: if the head moved a frozen file, run `pnpm contract:record` again.

## How it works

- `packages/server/src/invoicing/payments.ts`: list, record, void. Every change locks the invoice first, then the payment, then the company (`assertPeriodOpen`), as `post.ts` does.
- `paid_amount` is added up from the rows under that lock at every change, never by adding or subtracting.
- The three points of 24 December: `legal_entity_id` comes from the locked invoice (the contract refuses the key too); `infinity` is `invalid_day`; the reason is trimmed; a payment is never inserted voided. Each has a test.

## For the reviewer

- A refusal resting on the invoice is `hidden_field` alone when its kind, status, company, currency, total, credited, paid or open amount is hidden from the caller. That the call was refused at all still tells them something; the same holds for posting.
- Who may pay but not see the paid amount can record (the answer is their own payment) and can neither list nor void. This is a default I took.
- `pay` is asked again of the invoice under its lock; a repeated command is answered before that, but still needs sight of the invoice and `pay` on its type.
- After a refund, no payment it rests on can be voided until the refund is voided (`refund_exceeds`).
- `viewer` in the template does not see the paid amount, so `payments.list` is `FORBIDDEN` for it; `sales` sees the list and cannot pay.
- 6.2 still says nothing of what `post.ts` does for credit notes (left open in T15IS09).

## Test set-up changed

- `isolation/world.ts`: the role of the world got the action `pay` beside `post`; the posted invoice got amounts and a currency, and one payment, by SQL. `isolation-inputs`: inputs of the three procedures, id kind `invoicePaymentId`.
- `settings.ts` exports `unstorable`.
- In `payments.test.ts` four race tests and one on roles have explicit limits (30 s, one 60 s). The longest took 6.3 s, the others under 2.5 s.
- `FABLE_OWED.md`: the row leaves out "(done on ... at high)", as this agent writes no model names.

## Results (through the lock, port 5434)

- Final tree, database rebuilt: server typecheck, lint, `balance` exit 0; `packages/server/test/invoicing` with `packages/api-contract/` 440 of 440, the test split in T15IS04 included; `isolation/procedures.test.ts`, `isolation/part-15.test.ts` and `billing-stage/matrix.test.ts`: 1032 passed (1032); `test:contract packages/permissions/test/contract` 831 passed.
- `pnpm check` and `frozen` exit 0 on the same code before one line of `world.ts` was formatted.
- Not run: K1, K2, K4, K6, the full verify, the rest of `packages/server/test/isolation` with the changed world.

## Waits

- T15DS08b (batch writes; `service_place`) is not used yet: the loops in `recalc.ts`, `post.ts` and the credit draft change once it is reviewed, each in its own step's patch, and 1,000 lines are measured again. A payment writes one row and needs none of it.
