# TADYS03 · The ledger: view, booking, spending, absorbed

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS03 > .tmp/run-TADYS03.out 2>&1 &   # log: .tmp/tady-TADYS03.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS03.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS03 packages/server/test/advertising/funds/ledger.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

`ledger.ts` is the pure ledger (`LedgerApi` of contract section 3) and passes every case and property of S02 unchanged. `book.ts` and
`spend.ts` write it into `tenant.ads_funds` inside the caller's transaction by contract section 4: the tenant's `ads_funding` row is locked
first, the state is read with one statement (not by loading the history), a key that exists writes nothing and is no error, the
`absorbed` row goes in with its cause. Two bookings at the same moment for one tenant give the same ledger as one after the
other; bookings of two tenants never wait for each other.

## Read

- autobuild/SPEC.md: Q41.503, Q41.504, Q41.505
- autobuild/steps/TADY-contract.md sections 3 and 4
- packages/server/test/advertising/funds/ledger.cases.ts, ledger.properties.ts
- packages/db/src/contract.ts: `SqlRunner`, `TenantWriteTx`, `TenantDb`, `Change`
- packages/server/src/schedule/holds.ts lines 50 to 130 (lock, then decide)
- packages/db/migrations/tenant/4105_ads_funds.sql

## Owns

- packages/server/src/advertising/funds/ledger.ts, book.ts, spend.ts
- packages/server/test/advertising/funds/ledger.test.ts, book.test.ts

## Do not change

`ledger.cases.ts`, `ledger.properties.ts`, `ledger.reference.ts`, `types.ts`: they are the specification of this step.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `ledgerView`, `stateFor`, `planBooking`, `planSpend`; `lockFunding`, `readFunding`, `saveFunding`, `bookEntry`, `ledgerOf`, `bookSpend`.
- `ledger.ts` imports nothing but `types.ts`: no database, clock or Stripe.
- `bookSpend(tx, input)` is `FundsPort.bookSpend` of Q41.523; TADS calls it.

## Done when

- `ledger.test.ts` runs `ledgerCases` and `ledgerProperties` (300 runs) against `ledger.ts`: titles `ledger: cases`, `ledger: properties`
- `book.test.ts` passes: `booking: database` (the state read by SQL equals `stateFor` over the rows after each of 60 generated steps; rows, signs and keys as the contract), `booking: two at once` (two transactions, same and different keys, no lost update, no `left` below 0), `booking: tenants apart` (tenant B books while tenant A holds its lock)
- the two files take under 12 s together, no case over 2 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS03 packages/server/test/advertising/funds/ledger.test.ts` passes

## Out of scope

Fees, charges, Stripe; exports in an `index.ts` (S04).

## Review

Write three histories of your own (one with a dispute lost, won and a late correction) and check them in the database; look for a path that reads the state before the lock.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS03 | second look at the ledger rules, the lock and the state read by SQL (independent review done on Opus at high) | git log --oneline --grep '^TADYS03' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS03:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
