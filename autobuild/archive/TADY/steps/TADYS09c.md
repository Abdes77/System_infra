# TADYS09c · The share of lead finding: ledger kind, port, `paidThrough`

This step is built **before TADYS09b**.

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS09c > .tmp/run-TADYS09c.out 2>&1 &   # log: .tmp/tady-TADYS09c.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS09c.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS09c packages/server/test/advertising/funds/shared.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

A tenant's one budget also pays for lead finding (part 39). After this step the ledger can hold what lead finding used (kind `shared`), part 39 has the port through which it says what it keeps, and it can ask which month is
paid (`paidThrough`). Later steps use the helpers of `share.ts` and never the port itself.

**With no port registered nothing changes**: `shareView` is 0 and 0 and `settleShare` is `settled`, unless the ledger holds a `shared` row or the tenant has the key `finder.core` (then `open`: this process forgot to register, contract 17.2). Every existing test of the track passes unchanged (the plan protects those files).

## Read

- autobuild/SPEC.md: Q41.503, Q41.504, Q41.529
- autobuild/steps/TADY-contract.md sections 3, 4, 8 (budget in force, first, renewal) and 17.1 to 17.3
- packages/server/src/advertising/funds/ (types.ts, ledger.ts, book.ts, spend.ts, charges.ts, amounts.ts, index.ts); `PAID_BUDGETS` and `paidBudgets` in set-budget.ts
- packages/db/migrations/tenant/4105_ads_funds.sql (the check), 3723_schedule_connector_calls_source.sql (the form: drop, add `not valid`, validate)
- packages/db/src/schema/tenant.ts: `adsFunds`; packages/db/test/ads-funds-tables.test.ts lines 48 to 140
- packages/server/test/advertising/funds/book.test.ts lines 20 to 160, support.ts; ledger.reference.ts
- `fundsOn` in packages/server/src/advertising/funds/deps.ts (how a tenant's keys are read, from outside a transaction)

## Owns

- packages/db/migrations/tenant/4107_ads_funds_shared.sql; packages/db/src/schema/tenant.ts (the one list of kinds)
- packages/server/src/advertising/share-port.ts; packages/server/src/advertising/funds/share.ts, coverage.ts, index.ts
- packages/server/src/advertising/funds/types.ts and ledger.ts: the kind and its shape only; charges.ts and set-budget.ts: only to share the condition "this charge was paid for", with the same behaviour. That is the `state = 'paid' or (state = 'void' and …)` part of `PAID_BUDGETS` as SQL text; its `isZero` column, the order and the walk back over raises of 0 in `paidBudgets` (review of S09a) stay where and as they are
- packages/db/test/ads-funds-tables.test.ts: `shared` in the list of kinds that are accepted, and nothing else
- packages/server/test/advertising/funds/ledger.reference.ts, the test oracle of S02: `shared` in the list of `receivedMinor`, and its rule in `wellFormed` (media only, 0 or below). Nothing else: the gate allows 10 changed lines
- packages/server/test/advertising/funds/shared.test.ts, share-port.test.ts, coverage.test.ts

## Do not change

`4105_ads_funds.sql`: it is applied, and the runner refuses a changed file. `ledgerView`, `stateFor`, `absorbedBy` and the SQL of `book.ts`: they need no change (contract 17.1); if a test of yours shows otherwise, the report says so.
The expectations of S02, `ledger.cases.ts` and `ledger.properties.ts`: every one stays as it is and passes, against the ledger and against the oracle. The oracle does not know that a `shared` row has no charge and no account; that rule is tested by hand.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts`, the existing billing tests and the existing tests of this folder.

## Interfaces

- **The local databases need no rebuilding.** 4107 is additive: `pnpm db:migrate` brings `erp_dev` up; `pnpm test` applies it to `erp_test` and builds a new scratch template by itself. After an edit of 4107 *while you work on it*,
  a database that had the first version answers `MigrationChangedError`. Then, for that database only (`erp_test`, `erp_dev`): `runuser -u postgres -- psql -d <database> -c "delete from meta.schema_migrations where kind = 'tenant' and name = '4107_ads_funds_shared.sql'"`
  and migrate again (the file drops the check before it adds it). Never touch the row of another file.
- `share-port.ts`: the block of Q41.529 word for word, its comments too; the two sentences below it in the spec word for word in the comment at the head of the file (each may run over several lines). `registerBudgetShare` replaces what was there. If `main` already has the file from another track, keep that one and say so.
- `share.ts`: `shareView(tx, now)`, `shareMonths(now)`, `hasFinderKey(tenantId, deps?)`, `settleShare(tx, hasKey)`, `hasShare(tx, hasKey)` (contract 17.2). The caller holds `ads_funding`. `shareView` takes `claimedMinor` from a call with the present month alone and `openMinor` from the one with `shareMonths`; a comment gives the reason.
- **`finder.core` is not in `FEATURES` yet, and this step does not add it**: compare with the plain text. In tests answer it by a `deps.platform` whose `tenant_runtime` has it; do not write it into `platform.features` of the shared test database.
- `coverage.ts`: `paidThrough(tx, now?)` (contract 17.3). `monthMedia` is **not** built here: its definition is still to come (TADYS09d).
- `funds/index.ts` exports for `packages/server/src/finder/money/`: `bookEntry`, `lockFunding`, `ledgerOf`, `LedgerError`, the type `LedgerEntry`, `paidThrough`. Its comment says that part 39 books the kind `shared` only.

## Done when

- `shared.test.ts`: `shared: the ledger` (an amount of 0 and below taken; above 0, a fee, a tax, a charge or an account is `bad_entry`; received and left fall by the amount, spent stays; more than is left: `absorbed` for the rest, and money that comes back later pays that hole first; the disputed example of contract 17.6; property over the generated histories of S02 with `shared` rows put in between: `left` never below 0, `received` = the sum of every row but `spent` and `corrected`, and rows, state and totals equal those of the oracle), `shared: in the database` (the same through `bookEntry` and `ledgerOf`; the same key twice books once; a `shared` row with a `day` changes no `bookSpend`; two bookings at once; another currency refused)
- `share-port.test.ts`: `share port: word for word` (the block, and the two sentences at the head), `share port: nothing registered` (0 and 0 without a query; `settled` and `hasShare` false; with a `shared` row `open` and true; with the key `finder.core` and no row `open` and true; a tenant whose keys do not hold it, one that is closed, one that does not exist), `share port: registered` (`openMinor` is asked with the present and the next month, `claimedMinor` with the present one alone: a port whose claim rises next month moves nothing; at the turn of a year; the key or a row does not matter then; a negative, broken or unsafe answer throws; the second registration replaces the first; `settleShare` runs in the caller's transaction, and what the port books there is kept or undone with it)
- `coverage.test.ts`: `funds readers: paidThrough` (nothing; `first` for one month and for two; renewal unpaid, paid, of 0; a void `first` that was paid, a void renewal that was paid; after a stop, and after a new start that is not paid yet; only `adjusted` money and no charge)
- `packages/db/test/ads-funds-tables.test.ts` accepts `shared` and still refuses `gift`; the list in `schema/tenant.ts` equals the check in the database (`pg_get_constraintdef`)
- `ledger.reference.ts` has the kind, and `ledger.test.ts`, `ledger.selftest.test.ts` and `book.test.ts` pass unchanged
- the report names every reader of `ads_funds.kind` in `packages/server/src/advertising/funds/` with "right for `shared`" or what was changed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS09c packages/server/test/advertising/funds/shared.test.ts` passes

## Out of scope

The port `FundsPort` (S09b); `monthMedia` (S09d); the renewal (S10); refunds (S11a, S11b); staff and deletion (S13a, S13b); everything of part 39 behind the port.

## Review

Book `shared` rows into three histories by hand (more than is left; a dispute before and after; after a stop) and add up. Work out `paidThrough` for a tenant that stopped and started again in one month. Read the change of the oracle: is it the kind and nothing else? Look for a query that names the kinds one by one.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS09c | second look at the ledger kind of lead finding, the share port and `paidThrough` (independent review done on Opus at high) | git log --oneline --grep '^TADYS09c' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS09c:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
