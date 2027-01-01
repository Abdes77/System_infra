VERDICT: APPROVED

# T15I final independent review (Fable, high): roles that post and pay, the proof of numbers and balance, the finished whole

Code at `0f15d577e8` (branch `claude/final-build-t15i-f`), read only. No code, test or document was changed but this file; nothing was planted; no test, typecheck, build, KPI or verify was started. The merges of main were left to their own reviewer. `origin/main` holds no `packages/server/src/invoicing/`, so nothing below is a hole of main today.

No HIGH and no MEDIUM finding. Two LOW findings; neither stops the merge.

## What was checked

**T15IS14, the roles that may post and pay (owed row, now done on Fable).**
- `templates/crm/objects/roles.json` printed role by role with the field ids resolved: `admin` and `finance` hold `actions.post` and `actions.pay` on `invoice` and nothing on lines, tax rows or products; `sales` and `viewer` hold no `actions` at all, and `namedRule` (`packages/permissions/src/policy.ts:288-295`) answers `{ allow: false }` for a key that is absent. `finance` has no grant. `sales` writes an invoice only while `status = draft`; its unconditional line rule is held by the store and the guard (accepted in the earlier review, tested in `crm-invoice-reach.test.ts`).
- The 17 fields of type `money` of the four types all carry `financial` and are all hidden for `viewer` (9 + 3 + 4 + 1); no hidden id names a field that is not there.
- The file changed once since its review (`git diff 5b9a282b04 HEAD`): the `via` of the quote lines, nothing of invoices.
- Tests: `crm-template.test.ts` 1188-1360 states every action of every role, `approve` and a member without a role included; `crm-invoice-reach.test.ts` runs the readers. The earlier review's open point (the refusal of `sales` and `viewer` on the procedures themselves) is met: `post.test.ts:561-573`, `credit.test.ts:525`, `payments.test.ts:530`, the matrix file case 4, `gap-free.test.ts` cause `no right`.
- Every procedure asks the type first and the row under its lock: `post.ts:1344` and `:629`, `credit.ts:48-53` and `post.ts:1437`, `payments.ts:356`/`:457` and `:260`. A union of roles adds named actions per key; a preview and the meet of two policies refuse a key one side lacks.

**T15IS07, the proof (owed row, now done on Fable).**
- `gap-free.test.ts`: 200 calls through the procedure, 14 refused before the number and 6 after it (3 planted faults, 3 ended backends, each cut awaited and asserted); the 180 numbers are compared as a sorted list with 1 to 180, a draft that kept a number would break that list (`numberOf`), the counter is read before and after, and the next three postings must take 181 to 183. It proves what it says on today's code: the number is still taken last (`post.ts:1049`) and every later refusal (`:1054`, `:1077`, `:1111`, `:1121`, the write of the credited invoice `:1126`) is inside the same change.
- `support.ts` `expectBalanced` (449-484): per tax row the lines' `net_base` against `taxable_base`, the rows against the three base totals, the same in the document currency; a missing figure throws. Called after every posting that went through (`post`, `postByCall`), credit notes included. It still holds after "T15I repairs 2": the bound of a part credit moves the row, and the difference still goes to one line.
- `post-latency.test.ts`: three postings with asserted totals in the verify, 100 timed and reported under `ERP_KINV=1`; the time taken is that of the call alone, not of the balance check.

**The finished whole.** `post.ts`, `payments.ts`, `credit.ts`, `amounts.ts`, `compute.ts`, `rows.ts`, `recalc.ts`, `settings.ts`, `calculate.ts`, `load.ts` whole, the procedures, the contract and its schemas, migrations 1520, 1521 and 4175.
- Rights and feature: all eight procedures name `invoicing.core`; `settings.set` needs `customize`; `settings.get` is open to every member by the contract's own words.
- Two at once: a posting, a credit note with its invoice (ids sorted, `post.ts:1186`), a payment and a void all take `lockDocument` first and read sums after it; the transactions are read committed (`tenant-db.ts`), so the statement after the wait sees what the other committed. Earlier credit notes are read under the invoice's lock (`post.ts:971`), payments are added up from the rows (`payments.ts:115`), never from a stored total.
- Repeats: claim, write and result commit together (`command-log.ts:86-134`); a claim of a refused change rolls back; another actor, action or object is `key_reused`. A void twice is `already_voided` under the lock.
- Sums: with a live refund the open amount is never above 0 (payment refused at 0 or below, refund only down to 0, a credit only lowers it, a void checked at `payments.ts:489`); tried by hand through payment, part credit, full credit, refund and void in eight orders. All credits stay within each row and within the invoice's total (`amounts.ts:243-279`); state and open amount after each path follow `paymentStateOf`.
- Period: the day of the document, of the payment and of a voided payment, in code under the company's key share lock and again in the trigger of 1520 (insert and update).
- Hidden fields: nothing new found beside TI-7 as written. The three events of invoicing have no reader outside the folder; `shownPayment` answers only to who may list.
- Frozen contracts changed by the track, read as a diff against `origin/main` and held against the code: `docs/contracts/permissions.md` (6.1 and 6.2: exactly `payments.ts`, `post.ts` and `recalc.ts` import `@erp/records/system`, confirmed by search; 4.3), `docs/contracts/records.md` (6.9 to 6.11, 6.17), `docs/contracts/tenancy.md` (1.4: no `DELETE` on `tenant.invoicing_payments`, as 1520:36). None changed by this review.
- 4175 is the newest list of kinds in the tree and names every kind of `RETAINED_ON_DELETION`.

## Findings

1. **LOW, money: an exchange rate sent with a posting wins over the rate of the day, and nothing bounds it.**
   - Where: `packages/server/src/invoicing/post.ts:1346-1349` (only the form is judged, `storedRate`), `:567` (`if (sent !== null) return sent;` stands before the rate source is asked at `:568`), `:993` and `:1094-1100` (the base amounts and `exchange_rate` are written from it as the system), `:589-596` (every credit note repeats it).
   - Shown by the track's own test, `post.test.ts:940-955`: the day has 11.2345, the call sends 12, the invoice is posted with `exchange_rate: 12` and `net_total_base: 120_000`. Any rate from 0.000000000001 to just under 999999999999 is taken.
   - What happens: whoever holds `post` decides the net, the tax and the total in the company's currency of a foreign-currency invoice, and of all its credit notes, for good; what the buyer owes is untouched. Design 4.6 (`docs/design/part-15.md:862-864`) asks for a sent rate where the day has none; the builder chose otherwise (`docs/DECISIONS.md:19475`). `docs/THREAT_MODEL.md` TI-3 says the system writes "only write figures computed on the server", which does not hold for this one.
   - Repair, one of: answer `not_needed` for a sent rate when `rateOn` has one for the day; or keep it and say so in TI-3 and TI-4 as a risk taken, with the audit row as the trace.

2. **LOW, tests only (T15IS07): the gate `balance` does not see a posting made with `writePosting`.**
   - Where: `autobuild/steps/t15i-checks.mjs:406-411`; its pattern knows `postInvoice(` and `documents.post`. `credit.test.ts:1186` and `service-place.test.ts:464` call `writePosting` directly and pass the gate.
   - What happens: nothing today, both calls are asserted refusals. A later test that posts this way would be counted as checked for balance without being so.
   - Repair: add `writePosting\(` to the pattern and move the two calls behind a helper of `support.ts` that asserts the refusal.

## Judged and left

- A payment may be dated before its invoice, and an invoice may be dated after today; only a payment has `in_future`. No rule of the design asks otherwise.
- The settings (bank account, OCR, Peppol id) a posting writes are read a moment before its change (`post.ts:704`); TI-4 says so.
- `payments.list` asks no `pay`: who reads the invoice and sees its paid amount sees its payments. The contract says so.

Ran:
- `git status`, `git log`, `git show --stat`, `git diff` (of `roles.json` since its review; of the frozen contracts against `origin/main`), `git ls-tree origin/main`
- `grep` and `sed` over the files below; one `python3` print of `roles.json` with the template's field keys
- no test: no finding needed one (finding 1 is shown by a test of the track, finding 2 by the pattern and the two lines)

Read:
- `CLAUDE.md`, `autobuild/COORDINATION.md` section 13, the two rows of `autobuild/FABLE_OWED.md`, the eight earlier reviews named in the order, `docs/OPEN_QUESTIONS.md` C15I-1 and C15I-2, `docs/THREAT_MODEL.md` TI-1 to TI-9, the track's KPI rows and gates
- whole: `packages/server/src/invoicing/{post,payments,credit,amounts,compute,rows,recalc,settings,calculate,load,context,terms,events,jobs,reaction,errors}.ts`, `packages/server/src/procedures/invoicing.ts`, `packages/api-contract/src/{contract,schemas}/invoicing.ts`, `packages/server/src/assistant/rules/invoicing.ts`, `packages/db/src/command-log.ts`, `packages/records/src/model/typed-tables/invoicing.ts`, migrations `1520`, `1521`, `4175`
- in part: `packages/records/src/store/{documents,document-locks,document-state}.ts`, `packages/server/src/finance/periods.ts`, `packages/db/migrations/tenant/1515_documents_repair.sql` (`period_guard`), `packages/money/src/{rates,convert,fiscal}.ts`, `packages/tax/src/calculate.ts`, `packages/permissions/src/policy.ts`, `packages/records/src/model/values.ts`, `packages/db/src/tenant-db.ts`, `packages/server-admin/src/lifecycle/retained.ts` (head and the list)
- tests: `gap-free.test.ts`, `support.ts`, `post-latency.test.ts` whole; `crm-template.test.ts` 1188-1360; the titles of `crm-invoice-reach.test.ts` and of the matrix file; `post.test.ts` 922-1007; the two places of finding 2
- not read: `place.ts`, `unstored.ts`, `tax-context.ts`, `tax-engine.ts` (T15IS16b read them), the body of the isolation and matrix files, `kept-tables.ts` and `delete.ts` (T15IS17b)

Open: the row KINV1 of `docs/KPI_LOG.md` (135 ms) is of 25 December, before T15IS09, 10, 16b, 17 and 17a added reads to a posting; it was not measured again here, where no timing may run. Its draft has no customer, no product and no other currency, which is what KI1 asks, and the shortest posting there is.
Open: none of the 200 postings of `gap-free.test.ts` is a credit note. It takes its number from the same series in the same change, so the proof covers it by reading only.
Open: KI2 is held for the postings of `packages/server/test/invoicing` alone; the matrix, isolation, upgrade and assistant files post through the procedure without the balance check, as the gate's own words allow.
