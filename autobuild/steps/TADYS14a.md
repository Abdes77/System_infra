# TADYS14a · The instrument for KAD15: real processes, lost events, kills

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS14a > .tmp/run-TADYS14a.out 2>&1 &   # log: .tmp/tady-TADYS14a.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS14a.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS14a tools/kpi/test/ads-funds.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

## Outcome

`node tools/kpi/ads-funds.mjs --only KAD15 [--gate] [--sample] [--seed n]` measures tenants charged twice for one period, or credited without a paid invoice: 1,000 tenants, 10 periods each, against the stand-in; events repeated, reordered
and dropped; the worker killed with SIGKILL at every point of `FundsPoint`. So that every point is reached, the histories hold first charges, raises, lowerings, renewals, declined cards, voids, stops and refunds, and in at least 50 tenants each: a budget set two and three times while a charge is being paid; lowered after an early renewal; a draft that had to be
made anew; a customer credit that covers all but less than Stripe's minimum. Charged twice means: the paid invoices of a month hold more media than the budgets asked for in it cost by the day, less what was carried in. Two paid invoices for one period are no
fault by themselves (a replaced raise and the rest of the next), their sum decides. Target: 0 of 10,000.

It has its own database (`erp_ads_funds_kpi`), stand-in process and worker processes, all removed at the end, also on SIGINT **and SIGTERM**. The verdict comes from the stand-in's own state (`/mock/ledger`) and the rows, never from the code under test.
**It refuses to give a reading that means nothing**: exit 1 and no entry in `autobuild/kpi.json` below 1,000 tenants or 10 periods, without a landed kill at each point, or without an event of each kind (repeated, reordered, dropped). `--sample` runs small and
writes no reading. Seeds are fixed and printed; a failing tenant is printed with its seed and history. A reading that misses the target is written down as missed: this step delivers the instrument, S14b brings the reading to 0.

## Read

- autobuild/SPEC.md: "KPIs of this track", Q41.518
- autobuild/steps/TADY-contract.md sections 5 (points), 6, 10, 13, 14
- tools/kpi/billing.mjs: header, lines 95 to 240 (the readings; `kb3Reading`, line 164, throws on an empty measure), 321 to 455 (children, database), 730 to 809 (clean-up and `main`); tools/kpi/billing-worker.ts lines 289 to 405
- tools/kpi/lib.mjs, `logRow` in tools/kpi/k3.mjs
- packages/server/src/advertising/funds/index.ts, job.ts, events.ts; packages/server/test/advertising/funds/support.ts

## Owns

- tools/kpi/ads-funds.mjs, tools/kpi/ads-funds-worker.ts, tools/kpi/test/ads-funds.test.ts
- autobuild/kpi.json, docs/KPI_LOG.md (written by the measure)

## Do not change

`packages/**`: a fault of the product is described under `Found:` in the report with its seed, not repaired here. `tools/kpi/billing*.{mjs,ts}`, `package.json`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- The stand-in's `reorder` is global: it swaps every two events, whoever they belong to. With tenants in parallel, an order within one tenant needs `hold` and `release { ids }` (TADYS05b).
- Both jobs exist, `advertising.funds` and `advertising.funds-closeout`; every tenant of this measure keeps its key, so only the first one charges. The helpers of `support.ts` (`crashAt`, `whileAt`, `payCharge`, `stoppedTenant`, `wentBack`, `invoicesAt`) show how each history is made.
- No share port is registered here, and no tenant has the key `finder.core`: KAD15 measures the track without lead finding. KAD16 (S14c) has the histories with it.
- The worker process takes the point to die at from its command line and passes `at` to the product's functions; no product code reads an environment variable for it.
- S14c adds `--only KAD16` to the same files. Readings are pure functions with tests, as in `billing.mjs`.
- The run ends in 25 minutes on 4 CPUs: tenants in parallel, periods by moving the clock.
- Run a measure in the background, one at a time and never beside `pnpm verify`, and wait for the exit file in several calls:
  `nohup bash -c 'node tools/kpi/ads-funds.mjs --only KAD15 --gate > .tmp/kad15.log 2>&1; echo "exit $?" > .tmp/kad15.exit' >/dev/null 2>&1 &`

## Done when

- one full run ended with a reading (met or missed), and the report has `KAD15:` with value, kills landed per point, events per kind, histories per kind, seed and duration, and `Found:` (or "none")
- `tools/kpi/test/ads-funds.test.ts`: `ads-funds readings` (the verdict finds a double charge, a credit without payment and a missing credit in made-up data; a run without kills at a point, without an event kind or with 999 tenants or 49 of a named kind of history gives no reading; two paid raises whose sum is right pass, one unit too much is found) and `ads-funds sample` (cases of 3 tenants and 3 periods, each under 2 s alone)
- the measure is proven able to fail: with the lease taken out by hand it reports a miss (say so in the report, then put it back)
- no process, database or folder of the measure is left (`ps`, `psql -l`), also after SIGTERM in the middle
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS14a tools/kpi/test/ads-funds.test.ts` passes

## Out of scope

Repairs of the product and the whole reading at 0 (S14b); KAD16 (S14c).

## Review

**Required of this review** (board order 231; a review that ran nothing does not count): run the step's own tests yourself; plant faults of your own in the code (at least one double charge the instrument must see), see that a test catches each, take each out again and add a test where none does; follow each new or changed procedure, function, table and component to all its callers and readers. End the report with two lists: what you ran (commands and results) and what you read (files).

Judge the instrument: could it miss a double charge or a kill that never landed? Is the verdict free of the code under test? Do not run KAD15 or KAD16 yourself: the gate runs them after you.

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS14a:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
