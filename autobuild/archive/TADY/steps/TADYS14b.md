# TADYS14b · Everything together: seams repaired, KAD15 at 0

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS14b > .tmp/run-TADYS14b.out 2>&1 &   # log: .tmp/tady-TADYS14b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS14b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS14b packages/server/test/advertising/funds/sync.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

## Outcome

The parts fit together. Read the whole `packages/server/src/advertising/` folder once as one program; repair what does not fit (names, double code, an interface that differs from the contract, a state two modules read differently; a query that lists the ledger kinds by name and forgets `shared`; a way to a refund that does not ask `settleShare`; a query that takes a marker row of 0 (`share_open:`, `fee_missing:`, `key_off:`, `key_on:`) for money or a correction); then
run KAD15 and repair what it finds, each fault at its cause and as a named test in the folder, until the reading is 0. Review the combined diff of the milestone while reading. The report lists under `Plan changes needed:` which later briefs or
contract sections no longer match, with the correction for each, or "none".

## Read

- autobuild/steps/TADY-contract.md (all)
- packages/server/src/advertising/** (all)
- autobuild/reports/TADYS14a.md and TADYS14a.review.md; `Deviations:` in the other reports of this track (`grep -A6`)
- tools/kpi/ads-funds.mjs: header and options
- autobuild/steps/TADYS14c.md, TADYS15.md, TADYS16.md, TADYS17.md (for "Plan changes needed")

## Owns

- packages/server/src/advertising/**, with a named test in packages/server/test/advertising/funds/ for each repair
- tools/kpi/ads-funds*.{mjs,ts} and tools/kpi/test/ads-funds.test.ts only for the fee and for a fault of the instrument, named in the report
- autobuild/kpi.json, docs/KPI_LOG.md (written by the measure)

## Do not change

The expectations of the existing tests of the folder. The staff page `apps/admin/src/routes/money` (TADYS13c): an answer of a procedure keeps its shape; what the page would need is written under `Plan changes needed:`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- **A seam that is known: the deletion of a tenant with many paid invoices** (review of TADYS13b, problem 2). `settleFundsForDeletion` reads every invoice one after the other, at least five Stripe calls for a paid one, and the hosted staff app ends a request after 30 seconds (`tools/build/functions.mjs`); the next call begins at the first invoice again. So a tenant with some dozens of invoices may never get through, against Q41.522 ("always comes to an end"). Repair it: a deletion with 300 paid invoices, each Stripe call taking 150 ms at the stand-in, gets through in calls that each end within 20 seconds, every call getting further than the one before or finishing. No invoice is left unread before the deletion is allowed, and the reads stay within Stripe's rate limit (few at once). A call that runs out of its time refuses as one that is not settled, with nothing cancelled or removed. If contract section 13 has to be read more widely for it, write how in docs/DECISIONS.md; its aim (nothing Stripe took is missed) holds.
- **Open points of TADYS14a** (its report and its review; read both):
  - *KAD15 does not guard the lease.* With the lease taken out it finds nothing, since the row keeps one invoice. So a test of its own must: two tries of one tenant at the same moment, on real connections, only one of them talks to Stripe while the lease stands, the other is refused as the contract says, and a lease that ran out is taken over. If such a test exists already, show that it fails with the lease taken out of `mayTry` and of the job's `isDue`; else write it.
  - *Not waiting for the outcome of a voided charge* (`unsettledVoids` in `mayTry`) was planted and KAD15 did not see it. Find out whether that is a gap of the measure or a rule another guard makes needless, say which, and have a named test that fails without the rule.
  - *The alarm `paid_without_money` came 1,053 times for 257 tenants, `invoice_mismatch` 10 times.* Trace both. An alarm for staff is raised once for one invoice and one cause, not at every later sync; a cause that comes back after it was cured may be raised again. If the 10 are only the foreign lines the histories add, say so with the proof.
  - *The fee is not judged.* An invoice with the right media and a wrong or second fee passes. Have the measure judge the fee of each paid invoice too, from the contract's rule and the log alone, nothing imported from the product; show with a fault put in by hand that it is found.
  - The judge was corrected three times on what it found. If a run finds something, keep the facts of that tenant first; the judge is changed only when the facts, judged by the contract's text, show the finding to be wrong, and the report quotes them.
  - The 0 in `autobuild/kpi.json` was made before the last repair of the judge: this step's full run is the first with it. Run one unseen seed as a sample as well and give its result.
- The reading of the gate is the one that counts; fix a fault with its seed first (`--sample --seed n`), the whole measure last.
- Run a measure in the background, one at a time and never beside `pnpm verify`, and wait for the exit file in several calls:
  `nohup bash -c 'node tools/kpi/ads-funds.mjs --only KAD15 --gate > .tmp/kad15.log 2>&1; echo "exit $?" > .tmp/kad15.exit' >/dev/null 2>&1 &`

## Done when

- `deletion.test.ts` has `funds deletion: many invoices` (as under Interfaces, with the clock and the delay of the rig, not by waiting; a refund made outside on the last of the 300 is still found; two calls at once; a kill in the middle)
- three `describe` blocks with exactly these names, which the gate asks for: `funds lease` (two tries at once, a lease that ran out), `funds void outcome` (the outcome of a voided charge is waited for) and `funds alarms` (one invoice and one cause, one alarm over several syncs), each rule's test shown to fail without its rule
- the report has `Alarms:` with the cause and the number per invoice of both alarms, before and after
- `node tools/kpi/ads-funds.mjs --only KAD15 --gate` exits 0 (1,000 tenants, 10 periods); the report has `KAD15:`
- the whole folder `packages/server/test/advertising` and `packages/server-admin/test/advertising` pass
- the report has `Seams:` (each with its test) and `Plan changes needed:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS14b packages/server/test/advertising/funds/sync.test.ts` passes

## Out of scope

KAD16, attack cases, K1 and K2 (S14c).

## Review

**Required of this review** (board order 231; a review that ran nothing does not count): run the step's own tests yourself; plant faults of your own in the code (one per repaired seam), see that a test catches each, take each out again and add a test where none does; follow each new or changed procedure, function, table and component to all its callers and readers. End the report with two lists: what you ran (commands and results) and what you read (files).

Read each repair with its test: cause or symptom? Do not run KAD15 or KAD16 yourself: the gate runs them after you.

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.
