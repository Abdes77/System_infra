# TADYS11b · Stop, and the jobs that pay back

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS11b > .tmp/run-TADYS11b.out 2>&1 &   # log: .tmp/tady-TADYS11b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS11b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS11b packages/server/test/advertising/funds/stop.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

A tenant can stop: renewal ends at once, unpaid invoices are voided, and what is left goes back after 30 days, or after 7 when asked, **but never while spending of its last days may still be missing** (`spendOpen`, contract section 13) **or while lead finding is still under way** (contract 17.6).
The job `advertising.funds` pays back when the day has come, once; the daily job `advertising.funds-closeout` finishes everything for tenants whose key is off. The port's `stop` is `stopFunds`.

## Read

- autobuild/SPEC.md: Q41.518, Q41.519, Q41.525, Q41.529
- autobuild/steps/TADY-contract.md sections 0 (items 3, 17, 20), 10, 11, 13 (`spendOpen`), 17.6
- packages/server/src/advertising/funds/ (stop.ts, refund.ts, job.ts, spend.ts, port.ts, invoice.ts)
- packages/server/test/isolation-jobs/advertising-funds.ts

## Owns

- packages/server/src/advertising/funds/stop.ts, spend.ts (`spendOpen`, `lastDays`), job.ts (phase 4, the closing job), port.ts (`stop`), index.ts
- packages/server/test/isolation-jobs/advertising-funds.ts (the second job)
- packages/server/test/advertising/funds/stop.test.ts, spend-open.test.ts, closeout.test.ts

## Do not change

`refund.ts`, `sync.ts`, except a repair with a named test.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `stopFunds`, `spendOpen`, `lastDays(db, now)`; S13a and S13b use them.
- Phase 4 asks `spendOpen` first and calls `beginRefunds` only when it is false, since `settle` of the share port closes lead finding's month. `isShareOpen`: `refund_after` stays and the next run asks again (15 minutes; the closing job the next day).
- `lastDays` reads rows of kind `spent` and `corrected` with an account only; a `shared` row is no day of an account.
- Phase 4 plans once: when every planned refund has its row, `refund_after` is null, whatever becomes of them.

## Done when

- `stop.test.ts`: `stop` (dates, voids, also of a running attempt, a payment that arrives after it, a second stop with `refundNow`, `setBudget` clears it), `stop: paid back once` (a refund that fails, or is refused at the preview, is not begun again by the next run), `stop: lead finding still under way` (open for two runs, then settled: paid back once, less what was used; the port is not asked while `spendOpen` is true; the same in the closing job with the key off; without a port as before; **open for ever**: over all runs of both jobs one alarm `share_open`, raised by the first run that asks, since the stop is then more than 2 days ago; 34 days after the stop nothing goes back, at 35 days it is paid back once)
- `spend-open.test.ts`: `spending open` (not stopped; 6 and 7 days; an account booked only to the day before the stop; booked with 0 to the stop day; two accounts; an account silent for 35 days; no money ever received; the end of every case within 35 days: property)
- `closeout.test.ts`: `funds closeout` (key off: synced, voided, refunded; no try, no renewal; key on: one read; no row: one read)
- `packages/server/test/isolation/jobs.test.ts` passes with both jobs
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS11b packages/server/test/advertising/funds/stop.test.ts` passes

## Out of scope

Refunds and disputes made outside (S12); staff refund and deletion (S13a, S13b).

## Review

Find a tenant whose last spending is booked late and follow it through stop, job and refund; find one whose refund never comes.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS11b | second look at when money goes back without a person (independent review done on Opus at high) | git log --oneline --grep '^TADYS11b' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS11b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
