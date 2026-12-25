# T15IS10

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS07 and T15IS09. Lines in `side-T15IS10.lines`, the row in `side-T15IS10.owed`.

- **Joined:** `docs/contracts/permissions.md` 6.1 and 6.2 (the reviewed text of T15IS06, then this step's sentence; twelve entries), the list of reads in `billing-stage/matrix.test.ts` (main's `voice.recordingList` and `payments.account.get` stay), `tools/contract-frozen.json`. No product code and no test changed otherwise.
- **`- CONTRACT` lines:** made anew by `record.mjs`; the hash of `permissions.md` is another one than before, the two others are the same. If the built T15IS09 changes `permissions.md`, run `node tools/contract/record.mjs` again.
- **Main's rules:** no job; the table of payments and all its columns stand in `export-columns.ts` since merge 6.

| What | Result |
|---|---|
| typecheck, lint, check, frozen | 0 |
| `packages/server/test/invoicing`, `packages/api-contract/`, billing matrix, `callers`, isolation `procedures*` and `part-15*`, `packages/permissions/test/contract` | 2,759 passed, 1 skipped (KINV1's measured run) |
| `balance` | 0 |

- **Not run:** K1, K2, the full verify (one run at the end of this step proves T15IS06, 07, 09 and 10).

---


## On merge 5 (e761fbe15, 25 December 2026)

This section counts where it differs from what follows. Applies after the patches of T15IS06, 07 and 09 of the same day.

- **Changed:** no product code and no test. Two files are joined with main: `packages/server/test/billing-stage/matrix.test.ts` (the reads with a feature on now name `invoicing.documents.calculate`, `invoicing.payments.list` and `invoicing.settings.get` beside main's own) and `tools/contract-frozen.json` (written anew by `pnpm contract:record`). The hashes of the three `- CONTRACT` lines are the same as before; `side-T15IS10.lines` is unchanged.
- **Looked at for silent faults:** the new list in `not-compared.test.ts`, `callers.test.ts`, the inputs of `isolation-inputs`, the role and the rows of `isolation/world.ts` beside main's additions, main's rule that a save held up by another is `TENANT_BUSY`, the checks `json-types` and unawaited promises. Nothing had to change.
- **Tests** (port 5438, through the lock):

| What | Result |
|---|---|
| typecheck, lint, check, frozen | 0 |
| `packages/server/test/invoicing`, `packages/api-contract/` | 650 passed, 1 skipped (KINV1's measured run) |
| isolation `procedures`, `jobs`, the `part-15*`, `not-compared`; billing matrix; `callers` | 679 of 679, with the tests of T15IS12 on top |
| `test:contract packages/permissions/test/contract` | 831 of 831 |
| `balance` | 0 |

- **Faults planted** in `payments.ts`, one at a time, each found by a case of T15IS12: `pay` not asked at all, `pay` not asked of the row, the paid amount hidden from the reader yet listed or voided, a refusal not masked as `hidden_field`.
- The texts of its refusal codes come with T15IS13.
- **Open:** K1, K2 and the full verify were not run.

---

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

- Nothing. The batch functions and `service_place` are in the code since T15DS08b and the patch of T15IS09; a payment writes one row and needs none of it.
