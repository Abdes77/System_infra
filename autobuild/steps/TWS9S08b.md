# TWS9S08b · Measuring: the full run of KWS20, and proof that it can fail

## Outcome

KWS20 is measured: 1,000 histories, 0 differences, with three seeds. The mistakes it found in the product are repaired. Four mistakes planted on purpose are caught. The measurement is one of the acceptance suites.

## Read

- autobuild/reports/TWS9S08.md, line `Found:`; tools/kpi/payments.mjs (head, options), tools/kpi/payments-worker.ts (head)
- tools/accept/suites.json (the entry `kpi:logs`; the limits of the suites named below), tools/accept/test/accept.test.ts lines 165 to 190; autobuild/CHAIN.md "Room in the acceptance time budget"
- when a count is not 0: packages/server/src/tenant-payments/{facts,apply,events,open,look,refunds}.ts

## Owns

- the reading in autobuild/kpi.json and docs/KPI_LOG.md (the command writes both); tools/accept/suites.json: the new suite and lowered `timeout`s of measured suites; docs/DECISIONS.md
- repairs: packages/server/src/tenant-payments/**, packages/server/src/routes/payments-*.ts, packages/server/test/tenant-payments/**; in tools/kpi/payments* only faults of the measurement itself. A repair in SQL is the new migration 4534.

## Rules of this track

- The tenant comes from the host, the connected account, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`
  (at least one event); ids from `newId()` of `@erp/db/id`; times in UTC; money in whole minor units with a currency code.
- No card data, no key, no pay token, no address of a payment page and no provider event or answer in a log, an audit row, an
  outbox event or an answer. Errors are logged only through `scrubError` (`packages/server/src/adapters/scrub.ts`).
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`: the owner's company takes no fee.
- No call to a real provider, no real key. A missing `STRIPE_CONNECT_*` variable switches the feature off; it never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Lists several tracks add to get one line each. Tracks TWS5, TWS7 and TWS18 are built at the same time on other branches: touch only what "Owns" names.
- Decisions: lines `- TWS9S08b: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## What to do

1. **Full run**, `node tools/kpi/payments.mjs --only KWS20 --gate`, three seeds. A count above 0: find its cause, repair the product (smallest change, with a unit test), name it under `Found:`. Never adapt the measurement to the product.
2. **Planted mistakes**, one at a time, on `--histories 200 --dry --gate` (nothing is recorded), each taken out again: the event id stored in a transaction of its own; the check of the account left out; the look before a refund, the lock and the trigger's sum left out; the idempotency key of the session random. Each run must miss; the report names the count that caught it. Raise the number of histories for one that slips through, and say so.
3. **The suite** `kpi:payments`: this command with `--gate`, step `TWS9S08b`, `kpi` `KWS20`, `timeout` at least 1.5 times the longest measured time, at most 300 s.
   There is no free room: all suites together add up to exactly the cap of 16,200 s (`tools/accept/test/accept.test.ts` checks it; core 12,155 of 12,600). Make room only by lowering `timeout`s of suites that run far under theirs. Run each such suite now, keep at least 1.5 times its measured time, write the figures into the report and one DECISIONS line. Candidates with their last recorded times: `rehearse:split` 600 s (277.8), `kpi:k1:selftest` 300 (53.9), `kpi:rollout` 180 (36.6), `kpi:fleet` 130 (18.5), `records:slow` 150 (14.1). No cap, no other limit and no `minPassed` changes. Do not touch `kpi:k1` and `kpi:k2`: this track makes them longer.

## Done when

- the full run exits 0 with three seeds, each in at most 200 s on this machine; seeds, times and kills are in the report
- the four planted mistakes were caught and are gone: `git diff` shows only repairs with their tests
- `pnpm test tools/kpi/test/payments.test.ts tools/accept/test packages/server/test/tenant-payments` and `node tools/checks/kpi-log.mjs KWS20` pass
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0`, `Found:`, `Mistakes caught:` and `Room:`

## Commands

First the tests of this step, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs these again).
`pg_ctlcluster 16 main start` before any database command; after a new migration `pnpm db:setup && pnpm db:migrate`.
Last, when every file is final, one full verify to its end, in the background, with nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tws9; cat > .tmp/tws9/verify.sh <<'SH'
L=.tmp/tws9/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tws9/verify.sh TWS9S08b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S08b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S08b.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Read each repair as code that moves money. Put one mistake of your own into the product, see it caught on a small `--dry` run, take it out. Check that no suite's limit is under 1.5 times its measured time.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- New product behaviour; KWS21 (TWS10).
