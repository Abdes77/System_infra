# Spec of track TFIN6: advances and money held for a customer

Part 53 (`docs/design/part-53.md`; read D17 to D20a, D23, D26, section 3 (TFIN6), 4.0, 4.7, 5 and 10.2). A company asks for an advance or a security deposit, receives it, uses it on the final bill and pays back the rest, with the right tax and the right entries at each moment. Rental (TRNT3), the shop (TSHO5) and jobs call the functions of design 10.2. Needs: T15I, T18A. Migrations 5350 to 5359. Feature key `advances.core`. Branch `claude/final-build-tfin6`. **Nothing here needs part 48**; the track stays held by the owner's order 61.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. No screen is built. The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- T15I: `postInvoice`, `creditInvoice`, `recordPayment`, `voidPayment`; a payment needs a posted document and is refused above the open amount; a refund only while the open amount is below zero; a line may have a negative quantity, an invoice total may not be below zero. `product.revenue_account` (T18A) sets a line's account.
- `packages/server/src/invoicing/draft.ts` with `createInvoiceDraftInChange` (part 55, TRNT2): if missing, S04 writes it word for word from `docs/design/part-55.md` section 4.
- `recordPaymentInChange` (part 49, D17): if missing, S07 cuts `recordPayment` and its void in two in the same way: checks and writes in the `InChange` half, the procedure calls it in its own change.
- `packages/server/src/invoicing/posting-extensions.ts`: if missing, S02 writes it word for word from design 4.0.
- T18A: `defineLedgerSource({ key, topics, idOf, load, build })`, one posting per source and id.
- `vatRoleOf(kind, reportLine, taxCode)` (T18L, `packages/server/src/ledger/lines.ts`) gives no role to a line on a liability account that is not a tax account.
- Sweden's chart has 2420 "Advance payments from customers" and 2890, both on `bs.liabilities.other_current`; there is no role for either.
- `assertPeriodOpen(tx, entityId, 'sales', day, path)` (T15D). `claimCommand`, `completeCommand`.

## Reuse

Invoices, credit notes, payments, ledger sources, period locks, the shared draft and payment functions. No second way to a document or an entry.

## Requirements

- **Q53.100 The functions** of design 10.2 in `packages/server/src/advances/index.ts` with exactly those names, inputs, answers and refusals, and the procedures of design 4.7.
- **Q53.101 Asking.** A request has no invoice number and no tax and reports nothing. `advance` needs `taxParts` that add up to the amount; `security` refuses them.
- **Q53.102 Receiving an advance.** Each receipt gives one posted invoice for exactly the sum received, dated the day it came, with its payment, in the three idempotent stages of design 4.7. Part receipts are allowed; what comes above the request becomes `unplaced`.
- **Q53.103 The split.** Tax parts in proportion for a part receipt (largest remainder). A sum that no net gives exactly is invoiced at the nearest lower exact sum; the rest of at most one minor unit per tax part stands in `rounding` and goes to the role `rounding`. Example: 10,000.02 at 25 % gives 8,000.01 + 2,000.00 and 0.01.
- **Q53.104 On the final bill** (14.08). `applyAdvances` on a draft reserves and adds one negative line per tax part, linked in `advance_uses`. At posting the extension `advances` compares lines and reservations and turns them to `used`; a changed or missing line refuses (`advance_line_changed`). Example: 100,000.00 less 10,000.00: 72,000.00 net, 18,000.00 tax, 90,000.00 to pay. A deleted draft frees the reservation. When drafts are combined, the draft source `advances` moves the reservation with its lines (design 4.8; TFIN9 and this track: the second one registers and tests it).
- **Q53.105 Never more than there is.** The sum of returned, reserved and used never exceeds received: by lock and by a check in the database.
- **Q53.106 Paying back** (14.08: credit unused amounts). For `advance`: credit note on its invoice, posted, and a repayment; for the others a plain repayment. The money leaves through a person's bank or cash; TFIN10 adds sending it. A credited final bill (in full) releases its uses; a part credit does not.
- **Q53.107 Security deposits and unplaced money.** No tax, no document, role `held_money`. Used only as a payment on a posted invoice of the same customer, legal entity and currency; the use and its payment are one change (`recordPaymentInChange`). It cannot be kept without an invoice.
- **Q53.108 The ledger.** Roles `customer_advances`, `held_money` (optional in the format; Sweden 2420 on the new report line `bs.liabilities.advances`, and 2890); `vatRoleOf` gives `sales_base` for a line with a tax code on that report line; source `held_money`. The tax report shows 8,000.00 and 2,000.00 in the month of the advance, 72,000.00 and 18,000.00 in the month of the bill. The account of `other_payment` ends at zero after a deposit was used.
- **Q53.109 Locked period, other entity, other currency**: refused as in design 10.2. A receipt in a locked month is recorded on the first open day only if the person says so.
- **Q53.110 Undo.** A receipt recorded by mistake is undone by `payBackAdvance` with method `other` and the reason `mistake`; nothing is deleted.
- **Q53.111 The set-off of a unit** taken in part payment is not done here (TBUY3); a test shows that no function takes a unit as payment.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN5 money kept over 10,000 random steps with kills and two callers at once | 0 differences between moves, sums, invoices and ledger | `pnpm test packages/server/test/advances/money.test.ts` |
| Every tax rate of the Swedish and the test packs, 100,000 random sums | invoice total + rounding = sum received, always | `pnpm test packages/server/test/advances/split.test.ts` |
| Receiving to `done` | under 60 s at p95 with an empty queue | `pnpm test packages/server/test/advances` |
| Posting without an advance | one indexed read more | the same |
| Stop with the key `advances` | no write 10 s after it, all rows go on afterwards | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing while the key is off. The Swedish balance sheet shows 2420 on a line of its own with the same total.

## Independent review

S09, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: money received, used and paid back).

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/advances/posting.ts`, and `packages/server/src/invoicing/draft.ts` if this track writes it.

## Out of scope

Setting off a unit (TBUY3); paying by link and sending money (TFIN10); interest on deposits; the exceptions for building work and for goods to other EU countries: for these the program refuses (`advance_tax_case`) and a person makes the invoice by hand; the prepaid amount in the e-invoice.

## Decisions taken by default

- The advance invoice is made at receipt, not at the request.
- If a payment does not say what it is for, it is `unplaced`, never guessed.
- Rights: `pay` on the invoice type for money in and out; `update` on the draft for `applyAdvances`.
- Tax on an advance at receipt is the general rule; S04 checks it at skatteverket.se and records the source.

## Assumptions about part 48 used here

None. A sale, agreement, unit or job is only `{ typeId, id }`.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Member: ask for an advance or deposit; see what is left; record a receipt | `advances.request`, `.receive`, `.get`, `.list` |
| Member: use it on a bill; pay back the rest | `advances.apply`, `.unapply`, `.payBack` |
| Member who may pay: list of unplaced money | `advances.list` |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02, S03; S04; S05; S06; S07; S08; S09; S10.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN6S01 | Splitting a sum | build | Pure `packages/server/src/advances/split.ts` with the slow reference. `split.test.ts` | sonnet, medium | opus, high | Q53.103 |
| TFIN6S02 | Tables and the extension point | build | 5350 to 5352, sums and check, `posting-extensions.ts` if missing, keys, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.105 |
| TFIN6S03 | Roles and tax role | build | Pack format and Swedish data, `vatRoleOf`, new report line, old reports unchanged. `pnpm test packages/country-packs packages/server/test/ledger` | opus, high | opus, high | Q53.108 |
| TFIN6S04 | Asking and receiving | build | Request, receive, the job `advances.settle`, kills between stages. `pnpm test packages/server/test/advances` | opus, high | opus, high | Q53.100, Q53.101, Q53.102, Q53.109 |
| TFIN6S05 | On the final bill | build | `applyAdvances`, `unapplyAdvances`, the extension, the draft source. The same suite | opus, high | opus, high | Q53.104, Q53.105 |
| TFIN6S06 | Paying back | build | Credit note, repayment, release after a credit. The same suite | opus, high | opus, high | Q53.106, Q53.110 |
| TFIN6S07 | Money held | build | `security`, `unplaced`, `recordPaymentInChange`, the source `held_money`. The same suite | opus, high | opus, high | Q53.107, Q53.108 |
| TFIN6S08 | All of it together | test | KFN5, two callers at once, attack cases 3, 7, 10; an example of a rental deposit and of a job. `money.test.ts` | opus, high | opus, high | Q53.100, Q53.105, Q53.111 |
| TFIN6S09 | Independent review | review | Money that appears, vanishes, is used twice or taxed twice; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN6S09` | opus, high | **fable, high** | all |
| TFIN6S10 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Take money in advance from another module") | sonnet, medium | sonnet, medium | all |
