# TADYS09d · Which days of a month are paid, and the port's final text

This step is built **after TADYS09c and before TADYS09b**. TADYS09c was built from the first text of part 39; the final text came while it was built. Where its brief or its report and contract section 17 differ, section 17 holds.

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS09d > .tmp/run-TADYS09d.out 2>&1 &   # log: .tmp/tady-TADYS09d.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS09d.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS09d packages/server/test/advertising/funds/paid-days.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

Part 39 can ask how many days of a month the tenant's money covers (`paidDays`), and works out lead finding's share by it. For that every charge keeps the moment its money was there (`ads_charges.paid_at`).
`paidThrough` of TADYS09c is gone: this track's own rules need `paidDays` only. The share port has the words part 39 sent last, and `shareView` asks it once, for the present month.

Nothing else changes: no amount, no state, no event, and every existing expectation holds.

## Read

- autobuild/SPEC.md: Q41.501, Q41.529
- autobuild/steps/TADY-contract.md sections 6 (`ChargeRow`, `applyPaid`), 7 (stage 1, the void charge) and 17.1 to 17.3
- packages/server/src/advertising/share-port.ts; packages/server/src/advertising/funds/ (share.ts, coverage.ts, charges.ts, sync.ts, amounts.ts, stop.ts, index.ts)
- packages/db/migrations/tenant/4105_ads_funds.sql (`ads_charges`), 4107_ads_funds_shared.sql; packages/db/src/schema/tenant.ts: `adsCharges`
- packages/db/test/ads-funds-tables.test.ts: the good values and the defaults of `ads_charges`
- packages/server/test/advertising/funds/support.ts, share-port.test.ts, coverage.test.ts, charges.test.ts lines 86 to 120 and 325 to 360

## Owns

- packages/db/migrations/tenant/4108_ads_charges_paid_at.sql; packages/db/src/schema/tenant.ts (one column); packages/db/test/ads-funds-tables.test.ts (`paid_at` among the good values and the defaults)
- packages/server/src/advertising/share-port.ts; packages/server/src/advertising/funds/share.ts, coverage.ts, charges.ts, sync.ts (`countVoid` only), index.ts; set-budget.ts only if TADYS09c left a condition there that nothing uses any more
- packages/server/test/advertising/funds/paid-days.test.ts (new), coverage.test.ts (what still holds of its cases moves there; the file goes), share-port.test.ts, support.ts (helpers only)
- packages/server/test/advertising/funds/charges.test.ts: the member `paidAt` in the two expectations that list a whole `ChargeRow`, nothing else; the gate allows 6 changed lines

## Do not change

`4105`, `4106`, `4107`: applied. `applyPaid`'s other effects, the ledger, `setBudget`. Every other existing test of the folder is protected by the plan: one that fails shows a change you did not mean to make.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- **Migration 4108**: `alter table tenant.ads_charges add column paid_at timestamptz;`, may be null, without a default and without filling rows (contract 17.3 says why). The policies and grants of the table hold for it. `pnpm db:migrate` and the test setup apply it; no database is rebuilt. If you edit it after it was
  applied: in `erp_dev` and `erp_test` drop the column again and take the row of **this** file out of `meta.schema_migrations`, as brief TADYS09c ("Interfaces") shows for 4107.
- `paid_at` is written with the `now` of the change, only where it is null: in `applyPaid`, and in `countVoid` before its first return (`applyPaid` throws for a void charge).
- `paidDays(tx, month, now?)`: contract 17.3, **the only definition**. Write its rules as a pure function over the rows, with one small query. A `month` that is no `YYYY-MM` throws.
- `share-port.ts`: the new block and the new head, both word for word from Q41.529. `share.ts`: `shareMonths` and the second call of `view` go.
- `funds/index.ts` exports `paidDays` in place of `paidThrough`.

## Done when

- `paid-days.test.ts`, `funds readers: paidDays`: every row of the table in contract 17.3; not paid; a charge of 0; carried over; a leap February; the last and the first moment of a month in UTC; `stopped_at` set by a tenant's stop, a dispute (a `windDown` of 30 days) and an abandoned `first`; a new start in the same month, unpaid, then paid, with a renewal paid before the stop; a replaced `first` that was paid, also at the very moment the new one was made (the clock of the tests stands still); a `first` of an order that was stopped, paid before and after the new one was made; a void `raise` that was paid counts for nothing; a void renewal that was paid; a raise and a lowering, in this month and with the next one paid; only `adjusted` money, put in this month, in an earlier one, taken out again; another tenant's rows
- `paid-days.test.ts`, `funds readers: the answer stays` (for each history of the table and generated ones: the answer for a month is the same on every later day of it and after it, while nothing is paid, stopped or started; `days` is 0 to `of`)
- `paid-days.test.ts`, `charges: paid at` (a first, a renewal, a raise, a charge of 0; a void charge whose money came, also after a stop; the track's clock and not the database's; a second sync, a late one and `applyPaid` again leave it; unpaid, failed and void without money: null)
- `share-port.test.ts`: `share port: word for word`, `share port: nothing registered`, `share port: registered` (one call, with the present month alone, also at the turn of a year; every other case of TADYS09c stays)
- `ads-funds-tables.test.ts`: a new charge has `paid_at` null; `schema/tenant.ts` equals the table
- `grep -rnE "paidThrough|monthMedia" packages/server/src packages/server/test/advertising` and `grep -rn shareMonths packages/server/src/advertising/funds` find nothing (the port's own comment names TADS's `shareMonths`)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS09d packages/server/test/advertising/funds/paid-days.test.ts` passes

## Out of scope

The port `FundsPort` (S09b), the renewal (S10), `day` of an adjustment (S13a: until then test it with rows of your own), the share itself (part 39).

## Review

Work out ten rows by the words of contract 17.3 before reading the code: among them a stop and a new start in one month, a first charge paid after the turn of the month, a renewal paid on the last day. Look for a way in which `paid_at` is missing, written twice or taken from another clock.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS09d | second look at which days of a month count as paid, and at the moment a charge keeps (independent review done on Opus at high) | git log --oneline --grep '^TADYS09d' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS09d:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
