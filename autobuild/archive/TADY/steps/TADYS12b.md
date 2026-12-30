# TADYS12b · A key taken away ends collection, so the money goes back

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS12b > .tmp/run-TADYS12b.out 2>&1 &   # log: .tmp/tady-TADYS12b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS12b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS12b packages/server/test/advertising/funds/closeout.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

**This is the first step after `main` was merged.** Before you change anything, rebuild the test database as above and run the whole of `packages/server` once, in the background: `nohup bash -c 'pnpm test packages/server > .tmp/server.log 2>&1; echo "exit $?" > .tmp/server.exit' >/dev/null 2>&1 &`.
Write `Server after the merge:` with files, tests, exit code and what failed. A failure in this track's files is repaired here at its cause; one outside them that also fails alone is written under `For the chain session:`.

## Outcome

When a tenant's feature key is taken away while a paid budget is in force, its money does not stay with us for ever. Today `advertising.funds-closeout` voids what is unpaid and charges nothing, but `renew` stays true, `refund_after`
stays empty, and what is left goes back only if somebody calls `stop`. Now the close-out job **ends collection by itself once the key has been off for 7 days without a break**: `windDown` for 30 days, as when a person stops. After those 30 days phase 4 pays the rest back, with every rule it has (spending still open, lead
finding still under way, failed refunds). So the money goes back about 37 days after the key went, and a key that comes back within the 7 days changes nothing. A tenant that gets its key back later sets a budget again, and what is left makes the first charge cheaper, as after any stop.

An alarm to staff instead was rejected: the money would then depend on somebody reading it, and until TADM listens an alarm is a line in the error log.

## Read

- autobuild/steps/TADY-contract.md section 0 (items 17, 19), sections 10, 11 and 13 ("Spending may be open")
- packages/server/src/advertising/funds/job.ts, stop.ts, book.ts, deps.ts (`fundsOn`), renewal.ts (`noteMissingFee`: a row of 0 that remembers), refund.ts (`share_open`)
- packages/server/test/advertising/funds/closeout.test.ts, support.ts; job.test.ts lines 1 to 260
- docs/DECISIONS.md: the lines `- TADYS10:` and `- TADYS11b:`

## Owns

- packages/server/src/advertising/funds/job.ts; a new packages/server/src/advertising/funds/key-off.ts for the rule and its two marker rows
- packages/server/test/advertising/funds/closeout.test.ts and job.test.ts: new cases only
- packages/server/test/isolation-jobs/advertising-funds.ts only if its text no longer holds

## Do not change

The expectations of the existing cases, above all "Only the key is gone: nobody stopped, so nothing is due back" after one run: it stays true. No migration, no new column, no new ledger kind, no new alarm code.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- **How long the key has been off** is remembered in the ledger by rows of 0, as `fee_missing:` and `share_open:` are: kind `adjusted`, media, fee and tax 0, no day, no charge, booked by `bookEntry` in the ledger's currency, else the funding's. The time is in the key, from the track's clock (`run.now()`), because `created_at` is the database's:
  `key_off:<ISO time>`, note `key_off`, by the close-out job when `renew` is true and the newest of the two markers is not a `key_off`; `key_on:<ISO time>`, note `key_on`, by `advertising.funds` when the newest one is a `key_off`.
- The 7 days run from the later of the newest `key_off` and `agreed_at`, so an order given in between never meets an old marker.
- After the marker, under the lock on `ads_funding`, with the markers read again there: key off, `renew` true, 7 days over → `windDown(tx, now, 30)`, action `advertising.funds.key_off_ended`, its events written; after the commit `at('void_marked')` and `settleVoids`, as in `endUnpaid`. `windDown` stays the one end of collection (section 0 item 17).
- The close-out job still makes no try and no renewal. Its order: what is unfinished, unpaid charges voided, **the end after 7 days**, paying back, paid invoices.
- Costs stay: one read for a tenant that never used advertising, one read of the close-out job for a tenant with the key. A tenant already stopped gets no marker.
- `runner` leaves out closed tenants, so this is for active ones; a closed tenant is settled by its deletion (TADYS13b).

## Done when

- `closeout.test.ts`, `funds closeout: the key stays away`: daily runs for 6 days end nothing, `renew` stays true, one marker row; the run at 7 days ends collection (`renew` false, no budget, `refund_after` 30 days later, event `advertising.funds.lowered`) and refunds nothing yet; one second before the 30 days nothing goes back, then the rest goes back once and ours equals Stripe's; spending or lead finding still open holds it as after any stop
- the same describe: a job that did not run for 8 days ends at its next run, not twice; two workers at once and a kill at `void_marked` give one marker, one end, one refund; a tenant whose money comes only from staff ends too, and nothing of a gift is refunded at Stripe; a tenant that was stopped before gets no marker
- `job.test.ts`, `funds job: the key comes back`: back on day 3 and away again: the count begins anew; a budget set in between does too, even if no run saw the key; back after the end: a new budget's first charge is less by what is left; no marker while the key was never away
- the markers change nothing: `ledgerOf`, `paidDays`, `lastDays` and `isSpendOpen` answer the same with and without them (in the first describe)
- all other cases of `packages/server/test/advertising` and the isolation cases of the two jobs pass, their expectations unchanged; the report has `Server after the merge:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS12b packages/server/test/advertising/funds/closeout.test.ts` passes

## Out of scope

Telling the tenant or staff about the end (the event is there for TADM); the staff procedures (TADYS13d); deletion (TADYS13b).

## Review

Try to make the job end the collection of a tenant whose key is on, and to keep money for ever with a key that goes on and off. Take the rule out and see the first describe fail.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS12b | second look at the end of collection when the feature key stays away (independent review done on Opus at high) | git log --oneline --grep '^TADYS12b' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS12b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
