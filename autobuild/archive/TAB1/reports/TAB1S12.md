STATUS: DONE

# TAB1S12: KTB 3 and KTB 4

KTB3: 1.0149 times (list 1.0148, home page 1.0138), target met; 208 statements for a list and a home page in both states, 0 added; the planted import is found, 0 imports outside the list; seed 729314472
KTB4: 25.87 ms at p95 with a fresh list (3.41 ms with the kept list), target missed; the limit is 10 ms; full size, seed 2135066834
Exit codes: KTB3 0, KTB4 1
Seed: 10,000,000 units, 3.05 GB on disk with indexes, written in 128 s; with 5,000 tenants, 10,000 tenant tests with their index rows and 200 open platform tests, counted in the database after the seed
Disk: 14,668 MB used before the first run, 14,908 MB after the last one (240 MB more); 51.1 GB free at the largest moment
Verify: exit 0 in 1753 s

**Two full-size readings of each KPI exist.** The lines above are the second ones, made in the review, because the review changed the harness (`TAB1S12.review.md`), not because of a figure. The first ones, by the builder: KTB3 1.0075 (list 1.0074, home page 1.0061), met, exit 0, seed 2141311921; KTB4 24.42 ms fresh and 2.77 ms kept, missed, exit 1, seed 860860812. `docs/KPI_LOG.md` has all four rows. The `Disk:` and `Verify:` lines are of the builder's code; the review measured 15,100 MB used at the end of its runs.

**KTB 4 misses its target**, in both readings and for the same reason.

## Why KTB 4 misses

The figures of this section and of "Done when" are of the builder's (first) runs. Second run: kept list p50 1.41, p95 3.41 ms; fresh list p50 14.55, p95 25.86, longest 200.49 ms; the list alone p95 12.87 ms; a tenant's tests p95 14.56 ms.

| 8 calls at a time, one process | p50 | p95 | longest |
| --- | --- | --- | --- |
| kept list of open tests (5,000 calls) | 1.13 ms | 2.77 ms | 7.93 ms |
| fresh list for each call (5,000 calls) | 13.73 ms | 24.42 ms | 55.98 ms |
| of a fresh call, the list alone | | 12.24 ms | |
| a tenant's tests (1,000 tenants) | 10.69 ms | 17.07 ms | 51.82 ms |

- The 10 million units are not the cause. One unit is found by an index scan on `experiment_units_pkey`: 5 pages, 0.066 ms. With 1,000,000 units the fresh p95 was 22.99 ms, nearly the same.
- The cause is `openTests({ fresh: true })`. Each call reads and parses all 200 open tests anew (173 KB of JSON). A small side measurement (200 tests, no units, not recorded) gave 0.47 ms for the function in the database, but about 1.6 to 1.8 ms of processor time in the process. Alone, a fresh read took 2.5 ms (p95 3.4 ms); eight at a time 10.9 ms (p95 18.9 ms), because one thread does the parsing. I take it that the draw also waits behind these reads, as both use the platform pool of 4 connections; I did not measure that apart.
- Not repaired: the code is `packages/server/src/experiments/open.ts`, which is protected in this step, and an index cannot help, so there is no migration. See "For later steps".

## Done when

1. Both commands ran to their end in the background.
   - `KTB_STEP=TAB1S12 node tools/kpi/experiments.mjs --only KTB3 --gate`: exit 0, 628.5 s. List p95 43.35 ms with tests and 43.03 ms without; home page 107.80 and 107.15 ms. 5,000 deals, 40 blocks, 2,000 timed calls per state and load.
   - `KTB_STEP=TAB1S12 node tools/kpi/experiments.mjs --only KTB4 --part ask --gate`: exit 1 (the miss), 158.0 s.
2. `node autobuild/steps/tab1-checks.mjs reading TAB1S12 KTB3` and `… KTB4`: "KTB3 1.0075, target met" and "KTB4 24.42, target missed", exit 0 each; `tools/checks/kpi-log.mjs` finds a row for both.
3. `pnpm test tools/kpi/test/experiments.test.ts`: 80 tests passed. They cover every case the brief lists.
4. Disk: see above. `psql` lists no `erp_experiments_kpi`. It was also gone, with no child process left, after SIGINT, after SIGTERM and after a run cut off with `KTB_DEADLINE_S=25` (each exit 1).
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One full `pnpm verify`: exit 0 in 1753 s.

Because `experiments.mjs` and its child changed, KTB 1 and KTB 2 ran again: `--only KTB1,KTB2 --gate` exit 0, both 0 and met, recorded under `TAB1S12`. The faults `overwrite` and `early-ack` are still found.

All other runs, none recorded as a reading:
- Not measured at full size: KTB4 with 1,000,000 units, a trial of the harness: kept list p95 3.42 ms, fresh list p95 22.99 ms, a tenant's tests p95 15.13 ms.
- One trial before it stopped on a missing plan of the seeded tenants, and one hung because a long answer of the child was cut off in the pipe (`say` now writes a line to its end). Three more were stopped on purpose (item 4).
- Three trials of the KTB 3 child with 600 deals and 4 blocks. One stopped because the template names no home page. The other two had 30 and 80 calls per state and load, too few to mean anything; they led to counting the statements in calls of their own. The size of the real run (40 blocks of 100) was fixed before it.

## Rule 14

Rule 14: nothing generic. The percentile is the one of `tools/kpi/limits.mjs`, the seeded generator that of `packages/ads-signals/test/random.ts`, the queries of the home page come from the blocks' own `data`; nothing copied from outside.

Settled details:
- The home page is the CRM template's `dashboard`, the first item of its menu, because the template names no `homePageId`. It is 8 requests, in the client's order: `me.get`; `config.resolved` with `branding.get`; then 4 totals and 1 list together. The values of KTB 3 are times of whole pages.
- At both ends of each block the harness asks, as the client role, what a request could see: 0 and 0 tests with the feature off, or 200 and 20 with it on. Anything else ends the run.
- Each block gets a new app, because an app remembers a tenant's features for 30 seconds. Its first 5 calls per load are not timed; their statements are looked at too.
- Statements per call are the usual count of 60 calls per state and load whose requests run one after the other; requests at once share some reads by chance. In the timed calls the means were 27.04 and 27.03 (list), 180.37 and 180.39 (home). A statement text that came only with open tests counts as one more; there was none.
- The workspace's limits on requests are raised in both states, so nothing is refused or logged as too many.
- KTB 4: half of the units are persons. 400 calls before the timing open the connections. Every answer is checked (new, known, or the visitor's version). The data had just been written, so most of it was still in memory: the reading is of a warm database.
- Values are rounded up. `--units <n>` takes a multiple of 200 below 10 million and needs its share of the 15 GB.
- Without `--only` all four KPIs run, each group with its own database and deadline.

Deviations:
- One new file outside "Owns": `tools/kpi/experiments-statements.mjs`. `feed-db-count.ts` counts only a tenant's reads and writes by `@erp/db`, not the functions of `platform_api`, and the engine asks by those. The new one hears every statement in the driver; each block proves that it hears the engine.
- KTB 1 and KTB 2 have new rows and readings too (see above).

Skipped: none.

For later steps:
- TAB2, `--part tick`: in `KPIS.KTB4` of `tools/kpi/experiments.mjs` move `tick` from `later` to `parts`. `measureKtb4` gets `part` in its options but does not read it yet. The seed to share is what it does up to `mustReach('KTB4', size, wanted)`: the child's `plant`, `seedUnits`, `countSet`. Add an op to `OPS` in `experiments-child.ts` for the ticks. `record` and `writeRecord` keep one entry per KPI, so a tick reading must be merged with the one of `ask`, not written over it.
- The seeded units are due 14 days after they were seen, and all were seen in the last hour, so no unit is due yet: a tick needs a later `now` or other times.
- The miss of KTB 4 needs a change of `openTests` in `packages/server/src/experiments/open.ts` by a step that may edit it. Untested ideas: callers that ask at the same moment share one fresh read that has not begun yet, or a fresh read asks first whether anything changed. TAB3's 4323 replaces `experiments_open`; more columns there make this slower.
- A change of code after this step makes both records too old for TAB1S13, which then measures again (about 13 minutes for both).
