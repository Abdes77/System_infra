# TADYS10 · The job: renewal and carry-over

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS10 > .tmp/run-TADYS10.out 2>&1 &   # log: .tmp/tady-TADYS10.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS10.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS10 packages/server/test/advertising/funds/job.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

Every 15 minutes the job `advertising.funds` brings a tenant's money on: unfinished charges are synced with Stripe, due tries are made, a `first` unpaid for 14
days is voided and ends collection, and five days before a month the renewal is made: the wanted budget less what will be left over. A renewal of 0 is recorded without an invoice.
A late renewal counts only the days left.
Paid charges are read again once a day, so a lost event about a refund or a dispute is found too. A replaced charge that was paid is counted before its replacement is tried. Two workers at once, a kill at any point and lost webhooks change nothing in the result. A tenant that never
used advertising costs one read.

This closes the way in: a test walks a tenant through 14 months with a moving clock, spending booked day by day, a raise, a lowering, a declined month
and a month in which no webhook arrives, and compares every invoice with the amounts worked out by hand.

## Read

- autobuild/SPEC.md: Q41.516, Q41.518
- autobuild/steps/TADY-contract.md sections 0 (items 3, 16, 17, 19, 21), 6 ("Voiding"), 7 (stage 1), 8, 10
- packages/server/src/advertising/funds/ (amounts.ts, attempt.ts, charges.ts, book.ts, set-budget.ts, tell.ts)
- packages/server/src/jobs/connections-oauth-refresh.ts, packages/server/src/jobs/index.ts
- packages/jobs/src/registry.ts lines 8 to 45
- packages/server/test/background/lifecycle-sweep.test.ts lines 1 to 60 (`runJobsUntilIdle`)
- packages/server/test/isolation-jobs/README.md, connections.ts, types.ts

## Owns

- packages/server/src/advertising/funds/renewal.ts, job.ts, index.ts
- packages/server/src/jobs/index.ts: the import and one line `registerFundsJobs();`
- packages/server/test/isolation-jobs/advertising-funds.ts
- packages/server/test/advertising/funds/renewal.test.ts, job.test.ts, months.test.ts

## Do not change

`packages/jobs/**`, `packages/server/test/isolation/jobs.test.ts`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `renewalMedia(input)`, `lastSettledDay(lastDays, collectionBegan, now)`, `monthCovered(charges, month)` (pure), `makeRenewal(db, now, deps)`, `runFunds(ctx, deps?): Promise<JobResult>`, `registerFundsJobs()`.
- The phases are a list of functions in `job.ts`; S11b adds the fourth and the second job `advertising.funds-closeout`.
- Without a fee any more (the plan changed): no charge, alarm `fee_missing` once a month.
- The isolation entry is titled by the suite `tenant job advertising.funds: ...`: events of A naming B's and C's ids change nothing of B or C, Stripe calls fail in that suite, so allow the outcomes `done` and `failed` and say why.

## Done when

- `renewal.test.ts`: `renewal: amounts` (carry-over; `need` with one, none and several accounts, among them: 3,100 for December, A settled to 26 December at 100 a day, B to 20 December with 0: `need` 500; an account closed 30 days ago: A last booked on 27 November, B settled to 26 December, 1,300 of 3,100 spent: `need` 500, 1,800 charged, not 3,100; started again on 10 December after a stop: no day before it counts; late; never above the wanted budget; fully carried: 0, recorded, budget in force), `renewal: once a month`, `renewal: not while the first is unpaid`, `renewal: not after an abandoned first` (unpaid for 14 days, and paid without money: no charge for the running month, `refund_after` set), `renewal: the new budget begins with its month` (100 in force, 300 wanted and renewed on 27 December: 100 until 31 December, 300 from 1 January, without a job run in between)
- `job.test.ts`: `funds job: phases`, `funds job: two workers`, `funds job: a kill at each point`, `funds job: slices` (with 30 refunds and charges to sync and a slow Stripe every phase is reached within the continuations, and nothing is synced twice in 15 minutes), `funds job: switched off` (no renewal), `funds job: paid charges read again` (also a void one that was paid; not after 150 days), `funds job: a replaced charge that was paid` (`setBudget` died after its transaction, or Stripe was silent: the job settles, counts the money, charges only the rest; a raise replaced by a renewal: the renewal is made anew with the carried money; the job in between a running `setBudget`)
- `months.test.ts`: `fourteen months`, split into cases of under 2 s alone
- `packages/server/test/isolation/jobs.test.ts` passes with the case of `advertising.funds`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS10 packages/server/test/advertising/funds/job.test.ts` passes

## Out of scope

Refunds after a stop and the closing job (S11a, S11b).

## Review

Work out three renewals by hand, one with two accounts settled to different days; look for a way to charge a month twice across the turn of the month.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS10 | second look at charging without a person: once per month, two workers, the lost webhook (independent review done on Opus at high) | git log --oneline --grep '^TADYS10' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS10:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
