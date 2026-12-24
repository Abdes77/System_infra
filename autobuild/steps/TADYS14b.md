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
- `Found:` in autobuild/reports/TADYS14a.md; `Deviations:` in the other reports of this track (`grep -A6`)
- tools/kpi/ads-funds.mjs: header and options
- autobuild/steps/TADYS14c.md, TADYS15.md, TADYS16.md, TADYS17.md (for "Plan changes needed")

## Owns

- packages/server/src/advertising/**, with a named test in packages/server/test/advertising/funds/ for each repair
- tools/kpi/ads-funds*.{mjs,ts} only for a fault of the instrument, named in the report
- autobuild/kpi.json, docs/KPI_LOG.md (written by the measure)

## Do not change

The expectations of the existing tests of the folder. The staff page `apps/admin/src/routes/money` (TADYS13c): an answer of a procedure keeps its shape; what the page would need is written under `Plan changes needed:`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- The reading of the gate is the one that counts; fix a fault with its seed first (`--sample --seed n`), the whole measure last.
- Run a measure in the background, one at a time and never beside `pnpm verify`, and wait for the exit file in several calls:
  `nohup bash -c 'node tools/kpi/ads-funds.mjs --only KAD15 --gate > .tmp/kad15.log 2>&1; echo "exit $?" > .tmp/kad15.exit' >/dev/null 2>&1 &`

## Done when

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
