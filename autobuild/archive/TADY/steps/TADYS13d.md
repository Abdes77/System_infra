# TADYS13d · Staff: ledger, correction, refund, comparison

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS13d > .tmp/run-TADYS13d.out 2>&1 &   # log: .tmp/tady-TADYS13d.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS13d.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS13d packages/server-admin/test/advertising/funds.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

## Outcome

Staff can see and correct one tenant's advertising money: `funds.get`, `funds.list`, `funds.adjust`, `funds.refund`, `funds.compare` of Q41.524, as thin handlers over the engine
functions of `staff.ts`. Tenant rows are read and written through `staffTenantDb` (`packages/server-admin/src/tenant-access.ts`; the guard in `tenant-access/logged.test.ts` refuses a bare `getTenantDb` in staff code; `fees.setTenant` is the example) one tenant at a time, with the staff actor in the tenant's audit row; reads are
listed as read only, each write is in the staff audit log. `get`, `list` and `refund` work for closed tenants and with the key off. A refund is
refused while spending may still be open or lead finding is still under way (contract 17.6), and tries a failed refund again
(contract section 11: what a credit note already covers goes out by `refunds.create`). **Money put in makes an unpaid renewal anew** (contract 17.7): else a tenant whose money comes only from staff, such as the owner's own company, stands still after its first unpaid renewal. The comparison takes platform invoices as numbers and says per
account and month how far our ledger is off.

## Read

- autobuild/SPEC.md: Q41.524, Q41.529
- autobuild/steps/TADY-contract.md sections 11, 13, 17.3, 17.6 and 17.7
- packages/server/src/advertising/funds/ (index.ts, refund.ts, refund-rows.ts, spend.ts, book.ts, fee.ts, charges.ts, renewal.ts, set-budget.ts, share.ts, coverage.ts, job.ts)
- packages/api-contract-admin/src/advertising/funds.ts, packages/server-admin/src/procedures/advertising/funds.ts (S04)
- packages/server-admin/src/procedures/setting-presets.ts (cursor), overrides.ts (one tenant, `NOT_FOUND`)
- packages/server-admin/src/audit.ts lines 1 to 60

## Owns

- packages/server/src/advertising/funds/staff.ts, index.ts; packages/server/src/index.ts (names added to the export block of S04)
- packages/api-contract-admin/src/advertising/funds.ts, packages/server-admin/src/procedures/advertising/funds.ts, the member in procedures/index.ts, `READ_ONLY_PROCEDURES`
- packages/server/test/advertising/funds/staff.test.ts, packages/server-admin/test/advertising/funds.test.ts, support.ts there
- packages/server-admin/test/gate/gate.test.ts and packages/server-admin/test/overrides/no-record-data.test.ts: the entries of the five new procedures only

## Do not change

`fees.*` and its tests.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Contract section 13. `funds.get` answers `{ budgetMinor, wantedMinor, nextBudgetMinor, nextFrom, currency, feeBp, feeSource, agreedAt, renew, stoppedAt, refundAfter, refundableMinor, ledger: LedgerView, charges: [...], refunds: [...] }`: unfinished charges
  and refunds only, ids, amounts, states and codes; no address of a payment page.
- Refusals: `below_zero`, `spend_open` as `CONFLICT` with `data.reason`; a bad id or number `VALIDATION`; an unknown tenant `NOT_FOUND`.
- `funds.adjust`: key `adjust:<request id>`, so the same request twice books once; the row's `day` is the UTC day by the track's clock, for `paidDays` (contract 17.3); `reason` goes into `note` and is not in the audit summary of amounts by name.
- `adjustFunds` that wrote a row above 0: `markVoid` of the unpaid renewal and `renewIn` in the same transaction, `settleVoid` after it, for the month of the voided one unless it is over (contract 17.7). The fee is read before the transaction, as in the job.
- `staffRefund`: `isSpendOpen(db, now)` of `spend.ts` first, then `beginRefunds`; `isShareOpen` becomes `spend_open`, thrown after the commit, so that what the share port booked stays.
- `funds.list` answers the kind as its code. `shared` is one of the codes of the contract, with the comment "lead finding"; a row of 0 with the key `share_open:…` marks a raised alarm (contract 17.6); it is never shown or grouped as a correction.
- **Rows of 0 that only remember something**: `share_open:…` (kind `shared`), `fee_missing:<month>`, `key_off:<time>` and `key_on:<time>` (kind `adjusted`, TADYS12b), and a dispute that changed nothing. `funds.list` gives each row `isMarker`: true for those four keys, so that the page of TADYS13c does not call them corrections. The keys themselves are not answered.
- What waits for staff: a `failed` refund, and money that came free only after the refund was planned (a day's spending corrected downwards, a credit note on one line made at Stripe). `funds.refund` pays both back; `funds.get` shows `refundableMinor`, so that staff see it.
- `charges` and `refunds` of `funds.get` are read with `unpaidCharges` and `openRefunds`, plus the refunds in state `failed`; no second query with rules of its own.
- `funds.compare` counts rows of kind `spent` and `corrected` of the account only. `ok` when |difference| is at most 100 bp of the invoiced amount; invoiced 0 is ok only with a ledger of 0; another currency than the ledger's: `ok` false, `ledgerMinor` 0. Months are those of the booked `day`. Tenants are read one after the other.

## Done when

- `staff.test.ts`: `funds staff: overview and rows` (a `shared` row comes as `shared`; each of the four marker keys comes with `isMarker` true, a correction of staff with false; paging newest first, 101 refused), `funds staff: adjust` (up, down, never below 0, the same request twice, a gift is not refundable; the row has the day of the track's clock, and `paidDays` of a tenant without any charge counts from it), `funds staff: money put in renews` (no card, two turns of the month: the first renewal stays unpaid, money is put in on the 30th, the charge is 0, `paid`, the budget holds and `paidDays` of its month is the whole month; at the second turn the money comes on the 5th: only the days left; too little put in: a smaller renewal is due; the same request twice: one renewal; the old invoice paid meanwhile: its money is carried, nothing is paid twice; money taken out, `renew` false or key off: nothing is made; with a share port that keeps money open), `funds staff: refund` (open spending, also when the figures reader stalled; failed refund again, also asked twice and after a lost answer: paid once; after a dispute; closed tenant; key off; lead finding still under way, also because this process has no port and the tenant has the key `finder.core`: `spend_open`, its bookings kept, then paid back less what was used; the port is not asked while spending may be open, nor for a running tenant with staff money only: 0), `funds staff: compare`
- `funds.test.ts`: `advertisingFunds.funds`, `advertisingFunds.funds: refused` (each without its permission; `support` reads and cannot write; tenant A's cursor used for B gives only B's rows; one staff audit row per write, none per read or refusal)
- the staff matrix, coverage, gate, no-record-data and staff isolation suites pass; in them only the named lists grew
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS13d packages/server-admin/test/advertising/funds.test.ts` passes

## Out of scope

Deleting a tenant (S13b); the page "Money" of the staff app, which TADYS13c builds on these procedures (no row in autobuild/UI_DEFERRED.md, and the spec's "Screens for later" no longer holds).

## Review

Call each procedure as `support` and with ids of a second tenant; look for a name, address or payment link in any answer.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS13d | second look at the five staff procedures on one tenant's money (independent review done on Opus at high) | git log --oneline --grep '^TADYS13d' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS13d:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
