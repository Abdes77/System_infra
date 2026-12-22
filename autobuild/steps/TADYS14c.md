# TADYS14c · Ledger against Stripe (KAD16), attack cases, K1 and K2

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS14c > .tmp/run-TADYS14c.out 2>&1 &   # log: .tmp/tady-TADYS14c.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS14c.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS14c packages/server/test/isolation/advertising-funds.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

`node tools/kpi/ads-funds.mjs --only KAD16 [--gate]` runs generated histories (first charge, raise, lower, renewal, declined card, stop, refund that waits or fails, is refused or is tried again, dashboard refund, dispute, dispute while a refund is pending, a refund whose answer is lost, a dashboard refund while ours is pending, a void charge that was paid and later disputed, an invoice paid by customer credit without money, a budget raised for next month, a dispute that is lost with a part back, money used by lead finding before a stop and a refund, late
spending, lost events, 1,000 tenants) and compares media, fee and tax per tenant, received less refunded and disputed, with the stand-in's own invoices, refunds and disputes. Target: a difference of 0
minor units, and every customer balance at Stripe where it began. It refuses a reading (exit 1, nothing written) below 1,000 tenants or when a kind of history occurred fewer than 50 times.
A failing history becomes a named case. A sample runs in `pnpm test`.

The attack cases of Q41.528 and design section 10.1 stand as named tests: an event whose metadata names another tenant; an invoice of another tenant with this tenant's
`chargeId`; a customer shared by two tenants; staff with `advertising.read` only at each money procedure; staff ids and cursors of another tenant; a forged, unsigned or
replayed event. K1 and K2 cover the new tables, function, jobs and procedures.

## Read

- autobuild/SPEC.md: Q41.528, Q41.529, "KPIs of this track"
- docs/design/part-41.md lines 917 to 953 (section 10.1)
- tools/kpi/ads-funds.mjs, ads-funds-worker.ts (S14a, S14b)
- packages/server/test/advertising/funds/ledger.properties.ts, support.ts
- packages/server/test/isolation/schedule.test.ts lines 1 to 80 (form), faults.ts, world.ts (exports)

## Owns

- tools/kpi/ads-funds.mjs, ads-funds-worker.ts, tools/kpi/test/ads-funds.test.ts (KAD16)
- packages/server/test/isolation/advertising-funds.test.ts
- packages/server/src/advertising/funds/** only to repair a found fault, with a named test
- autobuild/kpi.json, docs/KPI_LOG.md (written by the measures)

## Do not change

The machinery of K1 and K2: `packages/server/test/isolation/{registry,world,faults,privileges}.ts`, `tools/kpi/k1.mjs`, `k2.mjs`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- The histories use the seeded generator of `fast-check` or the one of `ledger.properties.ts`; the comparison uses `/mock/ledger` only.
- **Refunded and disputed together may exceed what was paid** in the stand-in's figures, because a customer may dispute what was already refunded (TADYS05b). The ledger never books a loss above the rest of the charge. So the comparison takes, per invoice, the lower of paid and refunded plus disputed, and does not report that as a difference; a named case shows it.
- Lead finding: the worker registers a small share port of its own that books `shared` rows through `bookEntry` and answers `open` once before `settled` (that may leave one `shared` row of 0, contract 17.6). `shared` rows are no money at Stripe: compare the kinds `received`, `refunded` and `disputed`, not `receivedMinor`. In these histories `left` is also checked: never below 0, and nothing that was used is refunded.
- Isolation cases are titled `TADY attack <n>: ...`.
- KAD16 ends in 15 minutes. Run a measure in the background, one at a time and never beside `pnpm verify`, and wait for the exit file in several calls:
  `nohup bash -c 'node tools/kpi/ads-funds.mjs --only KAD16 --gate > .tmp/kad16.log 2>&1; echo "exit $?" > .tmp/kad16.exit' >/dev/null 2>&1 &`

## Done when

- `node tools/kpi/ads-funds.mjs --only KAD16 --gate` exits 0; the report has `KAD16:` with the count of each kind of history, events, invoices, seed and duration
- `advertising-funds.test.ts`: `advertising funds: attack cases` with at least ten cases titled `TADY attack`, each checking that nothing of either tenant changed
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; the report gives their counts of tables, functions, jobs and procedures
- the comparison is proven able to fail (one ledger row changed by hand is found)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS14c packages/server/test/isolation/advertising-funds.test.ts` passes

## Out of scope

Hardening beyond these cases (S15).

## Review

Check for each attack that the test fails when its guard is taken out; read the generator for histories it can never make. Do not run KAD15 or KAD16 yourself: the gate runs them after you.

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS14c:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
