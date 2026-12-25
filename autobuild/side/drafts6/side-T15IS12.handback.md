# T15IS12

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS15, without a conflict and without a change; `side-T15IS12.lines` is unchanged, the row is in `side-T15IS12.owed`. `Repairs: none`.

- Looked at beside main's new rules: `invoicing.recalc` names its account since merge 6, and case 11 (the job of one workspace beside another) passes with it; main's `isolation-jobs` are untouched.

| What | Result |
|---|---|
| typecheck, lint | 0 (`check`: see the whole stack in `side-T15IS17.handback.md`) |
| `packages/permissions/test/matrix/part-15*`, `packages/server/test/isolation/part-15*` | 105 passed |
| `balance` | 0 |

- **Not run:** K1, K2, the full verify; the faults of the table below were not planted again.

---


## On merge 5 (e761fbe15, 25 December 2026)

There was no hand-back before; this is the first. Applies after T15IS06, 07, 09, 10, 13 and 15 of the same day, without a conflict. The patch holds tests and one row of `FABLE_OWED.md`; no product code changed (`Repairs: none`).

### What it adds

- `packages/server/test/isolation/part-15-invoicing.test.ts`: `part 15 case 8:` to `part 15 case 11:`, and `part 15 portal:` (a portal user reaches no `invoicing.*` procedure).
- `packages/permissions/test/matrix/part-15-invoicing.test.ts`: `part 15 K2 case 4:` to `part 15 K2 case 6:`, with the preview of a role, a support session, and exports, search, history, the feed, comments and the assistant read as `viewer`.
- The brief says the cases 1 to 7 are in `part-15.test.ts`; those of the documents track are in `part-15-documents.test.ts` now. Neither is touched.
- The row in `FABLE_OWED.md` leaves out the words in brackets that name a model.

### Tests (port 5438, through the lock)

| What | Result |
|---|---|
| typecheck, lint, check | 0 |
| the matrix file, twice | 27 of 27, 27 of 27 |
| the isolation file alone, and with `procedures`, `jobs`, the other `part-15*`, `not-compared`, the billing matrix, `callers` | 9 of 9; 679 of 679 |
| `balance` | 0 |

### Faults planted

One at a time, put back after each.

| Fault | Found by |
|---|---|
| `pay` not asked of the row; `pay` not asked at all | K2 case 4 |
| `post` not asked of the row; not asked for a credit | K2 case 4 |
| the create rule of the copied invoice not asked | K2 case 4 |
| a hidden field of the customer or product is used | K2 case 5 |
| a refusal of a posting not masked | K2 case 5 |
| a refusal of a payment not masked | K2 case 6 |
| hidden figures in `calculate`, in `payments.list`, in the answer of a void | K2 case 6 |
| another answer for an unknown invoice; the reason of a void judged before the payment is found | K1 case 8 |
| a credited invoice that is not there is let through | K1 case 9 |
| **a credit copies what is hidden from the caller** | **not by this file**; by `credit.test.ts` ("only who may post the invoice, create both types and see all that is copied") |
| **a payment read without its tenant condition** | **by nothing**: the row protection of the database still refuses the other tenant's row |

### For the reviewer

- The two faults in bold. The second means that a missing tenant condition in the text of a statement is caught by the database, not by a case.
- Not planted: faults in `recalc.ts` and in the job, the create rule of the line, the counters of case 11.
- The third line of `side-T15IS12.lines`: a credit note a reader may read names the invoice it credits by its id, also when a row rule hides that invoice. The test takes this as right; is it?
- `audit.list` shows who holds `manageMembers` the names of configuration fields a builder changed, also of fields they may not see (second line). The same question.
- Item 6 of design section 5 on `post.ts`, `credit.ts`, `payments.ts` and `recalc.ts` is not examined here; it is the reviewer's.

### Open

- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and the full verify were not run; `K1 seconds:` has to be measured before and after. The isolation file takes about 25 s alone.
