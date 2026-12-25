# TWS9S08b · Measuring: the full run of KWS20, and proof that it can fail

## Outcome

KWS20 is measured on the rebuilt product: 1,000 histories of every kind, 0 differences, with three seeds. The mistakes it found in the product are repaired. Five mistakes planted on purpose are caught. The measurement is one of the acceptance suites.

## Read

- autobuild/reports/TWS9S15.md, lines `Found:` and `Time:`; tools/kpi/payments.mjs (head, options), tools/kpi/payments-worker.ts (head)
- tools/accept/suites.json (the entry `kpi:logs`; the limits of the suites named below), tools/accept/test/accept.test.ts lines 165 to 190; autobuild/CHAIN.md "Room in the acceptance time budget"
- when a count is not 0: packages/server/src/tenant-payments/{facts,apply,events,open,look,refunds,accept}.ts

## Owns

- the reading in autobuild/kpi.json and docs/KPI_LOG.md (the command writes both); tools/accept/suites.json: the new suite and lowered `timeout`s of measured suites; docs/DECISIONS.md
- repairs: packages/server/src/tenant-payments/**, packages/server/src/routes/payments-*.ts, packages/server/test/tenant-payments/**; in tools/kpi/payments* only faults of the measurement itself. A repair in SQL changes 4530 to 4533 in place (rules below).

## Rules of this track

- This step rebuilds what TWS9S01 to S08 built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S08b: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## What to do

1. **Full run**, `node tools/kpi/payments.mjs --only KWS20 --gate`, three seeds, one after the other and in the background (each runs for minutes and drives many processes, so two at once would disturb each other). A count above 0: find its cause, repair the product (smallest change, with a unit test), name it under `Found:`. Never adapt the measurement to the product.
2. **Five planted mistakes**, one at a time, on `--histories 200 --dry --gate` (nothing is recorded), each taken out again: the event id stored in a transaction of its own; the check of the account left out; the look before a refund, the lock and the trigger's sum left out; the idempotency key of the session random; a differing sum taken as paid. Each run must miss; the report names the count that caught it. Raise the number of histories for one that slips through, and say so.
3. **The suite** `kpi:payments`: this command with `--gate`, step `TWS9S08b`, `kpi` `KWS20`, `timeout` 1.5 times the longest measured time. TWS9S08 measured 355 to 424 s; TWS9S15 was to bring that to about 300. The candidates below free up to 730 s.
   There is no free room: all suites together add up to exactly the cap of 16,200 s (`tools/accept/test/accept.test.ts` checks it; core 12,155 of 12,600). Make room only by lowering `timeout`s of suites that run far under theirs. Run each such suite now, keep at least 1.5 times its measured time, write the figures into the report and one DECISIONS line. Candidates with their last recorded times: `rehearse:split` 600 s (277.8), `kpi:k1:selftest` 300 (53.9), `kpi:rollout` 180 (36.6), `kpi:fleet` 130 (18.5), `records:slow` 150 (14.1). No cap, no other limit and no `minPassed` changes. Do not touch `kpi:k1` and `kpi:k2`: this track makes them longer.

## Done when

- the full run exits 0 with three seeds; seeds, times and kills are in the report
- the five planted mistakes were caught and are gone: `git diff` shows only repairs with their tests
- `pnpm test tools/kpi/test/payments.test.ts tools/accept/test packages/server/test/tenant-payments` and `node tools/checks/kpi-log.mjs KWS20` pass
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0`, `Found:`, `Mistakes caught:` and `Room:`. Each of these stands at the very start of a line, in plain text without `#`, `-` or `**` before it: the gate looks for exactly that.

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S08b`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Read each repair as code that moves money. Put one mistake of your own into the product, see it caught on a small `--dry` run, take it out. Check that no suite's limit is under 1.5 times its measured time.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- New product behaviour; KWS21 (TWS10).
