# TADYS13b · Deleting a tenant settles its advertising money first

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS13b > .tmp/run-TADYS13b.out 2>&1 &   # log: .tmp/tady-TADYS13b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS13b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS13b packages/server-admin/test/export-delete/delete-advertising.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

## Outcome

A tenant with advertising money cannot be deleted before it is settled, and a deletion always comes to its end. `deleteTenant` calls
`settleFundsForDeletion(tenantId)` before anything is cancelled or removed. It voids unpaid advertising invoices and refunds what can be refunded; `tenants.delete`
answers `CONFLICT` with `advertising_not_settled` (also while lead finding is still under way, contract 17.6) or `advertising_refund_open` until that is done. The steps of a closed tenant do not depend on a job, which
never runs for it: each call of the deletion syncs with Stripe itself (contract section 13). A tenant without rows in `ads_funds` and `ads_charges` passes
without a Stripe call. With `cancelSubscriptions: false` (local test tools) nothing is called.

**Also, a small gap of TADYS13d: a first correction for a tenant without a currency.** `funds.adjust` is refused today for a tenant that never set a budget, since nothing says its currency; the owner's own company, whose money comes only from staff, is such a tenant. `funds.adjust` and `adjustFunds` get an optional `currency` (three capital letters, one of `FUNDS_CURRENCIES`). It is needed only while the tenant has none; when the tenant has one, an equal value passes and another is refused (`currency`). A negative first correction stays refused (`below_zero`). Without the input everything is as today. A budget set after it, in that currency, costs what is missing (`firstCost` takes off what is left), and in another currency is refused as today.

## Read

- autobuild/SPEC.md: Q41.522, Q41.529
- autobuild/steps/TADY-contract.md sections 13 and 17.6
- packages/server-admin/src/procedures/delete.ts
- packages/server/src/advertising/funds/ (stop.ts, refund.ts, refund-rows.ts, spend.ts, set-budget.ts, staff.ts, sync.ts)
- packages/server-admin/test/export-delete/delete-cancels.test.ts lines 1 to 130 (environment, stand-in, tenants)
- packages/server-admin/test/credits/tools.d.ts (types of the stand-in in this package)

## Owns

- packages/server/src/advertising/funds/deletion.ts, index.ts; packages/server/src/index.ts (the export block)
- packages/server-admin/src/procedures/delete.ts: exactly one import, one call in `deleteTenant` before `cancelTenantSubscriptions`, and the `CONFLICT` answer in `tenants.delete` (chain session's permission, contract section 0 item 11); all logic is in `deletion.ts`
- for the first correction: packages/server/src/advertising/funds/staff.ts, packages/api-contract-admin/src/advertising/funds.ts, packages/server-admin/src/procedures/advertising/funds.ts and their existing tests (cases added, none changed but where the type asks for it)
- packages/server/test/advertising/funds/deletion.test.ts, packages/server-admin/test/export-delete/delete-advertising.test.ts

## Do not change

The three existing files of `packages/server-admin/test/export-delete/`. The line of T20E further down in `delete.ts` is on main already; T11F moves the whole deletion to `lifecycle/delete.ts`: keep our lines apart from the others, and write for the chain session where they go when T11F merges.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- The call: `if (options.cancelSubscriptions !== false) await settleFundsForDeletion(tenantId);`. `deletion.ts` makes a fresh client (`createStripeClient`), and only when the tenant has rows.
- **Stop first**: a tenant that was never stopped is stopped (`windDown` through `stopFunds`, `refundNow`) before anything else is asked. `beginRefunds` answers `isShareOpen` for a tenant without `stopped_at` while lead finding is open, with neither an end nor an alarm (`shareOf` in refund.ts), so a deletion that did not stop would never end.
- **Every open refund is followed here**: go through `openRefunds` with `continueRefund`. A refund that waits on the credit note of another invoice than the one of its row is not found by a sync of the row's invoice, and no job runs for a closed tenant.
- `FundsNotSettledError.reason` becomes `CONFLICT` `data.reason`, in the same `catch` as `TenantDeleteError`.
- docs/DECISIONS.md gets a line for the permission and its commit.
- The share port is asked after the stop and after `spendOpen`, also when nothing is left to refund, and never for a tenant without rows. `settle` ends by itself for a closed tenant (part 39 decides an open letter after a day), so the deletion still comes to its end; one that stays `open` holds it until 35 days after the stop, with the alarm `share_open` once (contract 17.6). The rule is `beginRefunds`'s: `deletion.ts` has none of its own.

## Done when

- `staff.test.ts` has `funds staff: first correction` (booked in the given currency; none given: refused as today; unknown one, or another than the tenant's: refused and nothing written; two at once with two currencies: one is booked, the other refused; `setBudget` afterwards charges only what is missing, 0 when there is enough, and the budget holds), and one case through the procedure in the staff app's `funds.test.ts`
- `deletion.test.ts`: `funds deletion: comes to an end` (closed, not stopped, with money: refused; 7 days later with its last days booked: refund begun, refused; refund done: settled; never stopped and lead finding open: stopped by the first call, so it ends; a refund `waiting` on a second invoice: followed to its end by the deletion alone; with days missing: refused up to 35 days, then settled), `funds deletion: failed refund` (refused; staff try again; or adjusted to nothing: settled), `funds deletion: nothing to settle` (no Stripe call), `funds deletion: void`, `funds deletion: lead finding still under way` (`open`: refused with `advertising_not_settled`, nothing cancelled or removed, its bookings kept; then settled: refunded less what was used, and deleted; nothing left to refund: refused all the same until it is settled; `open` for ever: one alarm, refused at 34 days, deleted after 35)
- `delete-advertising.test.ts`: `tenants.delete: advertising` (both reasons through the procedure; the subscription is still active and every row in place after a refusal; after settling the tenant and its rows in the four tables are gone; `cancelSubscriptions: false` calls nothing)
- all of `packages/server-admin/test/export-delete` and `packages/server-admin/test/restore` pass unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS13b packages/server-admin/test/export-delete/delete-advertising.test.ts` passes

## Out of scope

Pausing campaigns and closing platform accounts before a deletion (TADS, TADM).

## Review

**Required of this review** (board order 231; a review that ran nothing does not count): run the step's own tests yourself; plant faults of your own in the code (at least one in the order of settling and one at the tenant boundary), see that a test catches each, take each out again and add a test where none does; follow each new or changed procedure, function, table and component to all its callers and readers. End the report with two lists: what you ran (commands and results) and what you read (files).

Follow a refusal at each point: is anything already cancelled, removed or paid twice? Is there a tenant that can never be deleted?

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS13b | second look at the order of settling, cancelling and removing (independent review done on Opus at high) | git log --oneline --grep '^TADYS13b' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS13b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
