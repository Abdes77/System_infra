STATUS: DONE

# TADVS09B: KAD21, first half: events of 5,000 tenants, and what pages pay

The hard numbers hold. One time target is met and one is MISSED (`records.list`, 1.485 times instead of 1.05), so KAD21 is no pass.
No product code was changed: the measurement found no defect in it.

Targets:
- Event to run, largest at most 5 minutes: **met**. p95 1.44 s, largest 2.01 s (first step of a run: largest 3.29 s).
- p95 of `records.list`, at most 1.05 times: **MISSED**, 1.485 times. 38.8 ms without and 57.6 ms during the load, medians of 5 rounds of
  300 + 300 calls. Cause: the list, worker, writer and database share one machine of 4 cores, 45 % busy during the load and 12 % without.
  Checked by hand on the same database at the same rate, medians of five rounds:

  | Load | p95 | Times |
  | --- | --- | --- |
  | none | 38 ms | 1 |
  | events of a topic no job takes (nothing of this track runs) | 50 ms | 1.30 |
  | the events of KAD21 | 54 ms | 1.41 |

  So the target is missed without this track's code too. The track's jobs add about 4 ms, and no repair was made. The request itself sends no
  statement more. This check was a script outside the repository, so it is not repeatable from here.
- Hard numbers: 0 runs missing, double, in another tenant, with a wrong input or unnamed, of 31,500; index at most 1,000 entries; at
  most 1 configuration read per event (102,262 reads for 105,000 events).

For the "ready" message: KAD21, events of 5,000 tenants: every run once, at most 2.01 s after its event (target 5 minutes, met); p95 of
`records.list` during the load 1.485 times (target 1.05, MISSED: one shared machine); second half not measured yet.

**Done when**
- `node autobuild/steps/tadv-checks.mjs proof KAD21-events TADVS09B`: `tadv-checks proof: ok`, exit 0 in 5,113 s, seed 666735, over 60
  minutes. Everything ran on one machine with one worker, which takes 4 `automation` jobs at once; it ended 36.1 of them a second (36.1 asked
  for; 68 jobs a second with the other queues) and used at most 507 MB.
- `--part cron`, run once (seed 920684): the cron alone carries **107 events a minute** of the 1,667 that came; recorded without a target.
- 20 minutes were tried first, as the brief asks, and missed both time targets: largest wait 411 s (72.2 `automation` jobs a second, 108.3
  asked for), list 1.812 times. The hard numbers held. So the default stays 60 minutes. That row stands in `docs/KPI_LOG.md` too.
- `autobuild/kpi.json`: `KAD21.value.events.targets` has `wait` `met` and `list` `MISSED` with its cause; `rest` "not measured yet"; `cron`;
  `pass` false. It sets no exit code. `docs/KPI_LOG.md` has the three rows.
- `tadv-checks tests packages/server/test/advertising/reach/statements.test.ts tools/kpi/test/ads-reach.test.ts
  packages/server/test/workflows/triggers.test.ts`: 80 passed, `tadv-checks tests: ok`.
- `tadv-checks free: ok`; `tadv-checks scope: ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- No node process of this step and no port of it is left. The database `erp_jobs_kpi` stays, as after `pnpm kpi:jobs`; the next run drops it.
- `node autobuild/steps/tadv-checks.mjs save TADVS09B`, first full run:

Verify: exit 0 in 1559 s (1559 test files, 59614 tests)

**What the pages send** (`statements.test.ts`, keys on with an event workflow published / both off, statements per call)
- `records.list` 26 / 26; `records.create` 34 / 34.
- The calls of the home page, read from `packages/runtime/src` and `apps/client/src`: `me.get` 20 / 20, `config.resolved` 20 / 20,
  `branding.get` 6 / 6, `records.totals` 27 / 27 (three figures and a chart), `records.list` 27 / 27, `records.labels` 26 / 26. The CRM template
  names no home page, so its first page, the dashboard, is taken.
- Compared are the median and the minimum of 5 calls, as KW5 does: now and then a call sends one statement more, on either side.

**A mistake of the tool that trying it out showed, mended before the proof:** the seeding process ended before its long answer was written, so
the first run at full size stopped without a reading.

Rule 14: specific to this platform, so no registry search. Used what exists: `countsOf` and `expectedOf` of KAD20, `p95` and `jobsDbEnv` of
`jobs.mjs`, `crmWorkspace`, `testApp`, `createTestTenant`, `seedTemplate`, `drainOnce`, `setStoreSeam` of the configuration store. No package added.

Deviations:
- The load of the first four rounds comes on top of the 100,000 events (5,000 more). The 100,000 are never paused, because a pause would let the
  worker catch up and hide a wait that grows. The fifth round lies in their middle.
- `--gate` asks for all five counts of KAD20, not only missing and double. It also refuses a run where an event was never done, the index was
  never full, no configuration read was seen, or the writer was over 10 s late.
- Tenants are seeded through the product's own publish path on the CRM template, not copied as `fleet-seed.ts` does: about one minute.
- All 20 events of a tenant with a workflow are ones it waits for, and tenants take turns, so nearly every event misses the index and the cache.
- The time of an event is the start of the change that wrote it, a little before its commit, so the waits are slightly too long.
- Outside "Owns": the statement counter moved to `packages/server/test/workflows/statement-count.ts` (the brief asks for it);
  `packages/server/test/advertising/reach/starts.ts` exports `caseRole`, and `publishWorkflows` takes `pins`.
- `autobuild/FINDINGS.md` has TADV-F2: what the cron and one worker carry, for whoever sizes the worker.
- `tools/kpi/ads-reach*` changed, so the recorded proofs of KAD20 are void, as the brief expects (TADVS00 measures again). The KAD20 parts were
  touched only where shared (`readBack` also reads times, `checkSent` moved out); KAD20 was not run again here.

Skipped: none.

Provides (`tools/kpi/ads-reach.mjs`), for TADVS09C:
- `PARTS`, the one place for `rest: (args) => Promise<boolean>` (true: a hard number is broken). `recordPart(part, { value, detail }, text, note)`
  writes `kpi.json` and the log row; `value` needs `correct: boolean` and `targets: { <name>: { verdict: 'met' | 'MISSED', cause? } }`.
- `kad21Entry(old, parts)`, `eventsReading(facts)`, `cronReading(facts)`, `loadPlanOf({ seed, tenants?, events? })`, `waitsOf({ events, runs }, counted?)`,
  `LOAD_TENANTS`, `LOAD_EVENTS`, `MINUTES`, `ROUNDS`, `CALLS`, `INDEX_ENTRIES_MAX`, `NOT_MEASURED`. Inside the file: `seedLoad`, `settleSeed`, `drained`,
  `withBusy`, `ask`, `verdictOf`.
- `kad21Entry` does not check that both halves are of the same product code; TADVS09C asks for that.
- `tools/kpi/ads-reach-worker.ts`, modes `seed21`, `load`, `meter`, `pages`, `cron`. Seeding and what it leaves to do take about 18 minutes.
- `countStatements(fn): Promise<number>` in `packages/server/test/workflows/statement-count.ts`; `costsNothing(call, what)` in `statements.test.ts`.

Size: 911 + 540 new or changed lines (tool + tests and their helpers).
