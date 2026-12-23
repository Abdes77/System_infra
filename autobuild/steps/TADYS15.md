# TADYS15 · Harden: an agent that did not see the work looks for lost money

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS15 > .tmp/run-TADYS15.out 2>&1 &   # log: .tmp/tady-TADYS15.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS15.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS15 packages/server/test/advertising/funds/dodges.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

You did not see this track being built. Read the code as someone who wants to lose us money or reach another tenant, and try each of these for real, against the
stand-in: charge a period twice (also by asking for three budgets in a row while the first is paid); spend above a budget that was lowered; keep a customer's credit; get credit without paying (credit balance, zero invoice, paid out of band, currency, edited metadata, an old void invoice); refund more than was paid,
twice, or while it is spent; spend beyond the ledger; keep a refund and win a dispute; get money back, or spend it on advertising, that lead finding has used or still keeps; make a renewal collect more every month; block a tenant's lock from another tenant; void while a payment runs; touch a subscription, its stage or a service credit; act
without agreement or with a higher fee; use the key switched off; overflow or round amounts; leak a name, address, link or key into a log, an event, an audit row or an error; stop the server from starting
when a variable is missing. Repair what you find at its cause, each with a named test. The report lists every attempt, also those that failed.

## Read

- autobuild/SPEC.md (rules at the top, requirements)
- autobuild/steps/TADY-contract.md sections 0, 3, 6 to 13, 17 (what the code promises: test the promises, do not trust them)
- docs/design/part-41.md lines 917 to 953
- packages/server/src/advertising/**, packages/server/src/billing/events.ts, packages/server-admin/src/procedures/advertising/funds.ts, procedures/delete.ts, packages/db/migrations/tenant/4105_ads_funds.sql, 4107_ads_funds_shared.sql, 4108_ads_charges_paid_at.sql, platform/4106_ads_fees.sql
- packages/server/test/advertising/funds/support.ts; the titles of the other tests there (`grep -rn "describe(" packages/server/test/advertising`)
- Do not read `autobuild/reports/TADY*`: your view must be your own.

## Owns

- packages/server/test/advertising/funds/dodges.test.ts
- repairs in the files of this track named in autobuild/SPEC.md "Own files" and "Existing files edited"; a schema fault only by a new additive migration 4109

## Do not change

The frozen expectations of S02; existing tests of other tracks; limits, retries and timeouts of tests.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Cases are titled `TADY dodge <n>: ...`; a fault found and repaired is also a line `- TADYS15: ...` in docs/DECISIONS.md.
- A fault outside this track's ground is written under `For the chain session:` and not repaired.
- Run a measure in the background, one at a time and never beside `pnpm verify`, and wait for the exit file in several calls:
  `nohup bash -c 'node tools/kpi/ads-funds.mjs --only KAD15 --gate > .tmp/kad15.log 2>&1; echo "exit $?" > .tmp/kad15.exit' >/dev/null 2>&1 &` (KAD16 the same way).

## Done when

- `dodges.test.ts` with `describe` title `advertising funds: dodges` and at least fifteen cases `TADY dodge`
- the report has `Probed:` (every attempt with its result) and `Repaired:` (each fault, cause, test) or "none"
- `packages/server/test/advertising`, `packages/server/test/billing`, `packages/server-admin/test/advertising`, `packages/server-admin/test/export-delete` and the isolation file of the track pass
- `node tools/kpi/ads-funds.mjs --only KAD15 --gate` and `--only KAD16 --gate` still exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS15 packages/server/test/advertising/funds/dodges.test.ts` passes

## Out of scope

New features; documents.

## Review

You did not see the work either. Pick five attempts from `Probed:` and repeat them your own way; then look for one nobody tried. Do not run KAD15 or KAD16 yourself: the gate runs them after you.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS15 | second look at the hardening pass of the money track (independent review done on Opus at high) | git log --oneline --grep '^TADYS15' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.
