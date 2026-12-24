# Keeper repairs 2, item E: what KINB9 measures

`packages/server/test/inbox/ai/kpi.test.ts`, limit p95 8.0 s. Measured only; nothing was changed.
Container: 4 CPUs, PostgreSQL on the same machine. A throwaway copy of the test wrote the parts of each reading.

## Twenty runs alone, nothing beside them

p95 of each run in ms, sorted: 6849, 6895, 7022, 7176, 7199, 7232, 7246, 7255, 7264, 7287, 7304, 7318, 7346, 7356,
7363, 7364, 7367, 7406, 7441, 7442. Median 7.30 s, green 20 of 20. One run takes 37 s.

| Part of a reading | Time | What it is |
| --- | --- | --- |
| The debounce | 5,000 ms, added as a constant | product, by its setting |
| From the stored message to the first run of `inbox.reply` | 640 to 2,490 ms | mostly the queue of the test |
| The run that answers | 10 ms (longest 17) | product, with a scripted model |

The second part depends on the place in the batch alone. Median by place, first batch of ten:
2490, 2284, 2068, 1886, 1670, 1482, 1341, 1192, 1034, 860 ms; second batch: 1841, 1697, 1577, 1444, 1307, 1170,
1030, 892, 776, 642 ms. The test stores ten messages one after another and then starts the job harness, which
runs one job at a time. The first message waits while the other nine are stored; the last one, which nobody
stands before, shows the product's own way: 0.64 to 0.86 s. With 20 conversations the p95 is the second
longest reading, so it is always one of the first two of the first batch.

**So the figure is the set-up's, not the product's and not the machine's.** The machine only stretches it:
the room is 0.6 to 1.1 s on a queue of 2.3 s, so a machine that is 1.3 to 1.5 times slower turns it red.

## The state of the database and the neighbours

| Run | p95 |
| --- | --- |
| alone, 210 to 247 MB (the twenty above) | 6.85 to 7.44 s |
| alone, fresh database, five runs | 7.14, 7.15, 7.22, 7.36, 7.38 s |
| beside the other tests of `test/inbox` (903), fresh database | 7.18 s |
| inside the whole suite (90,447 tests), database grown from 247 to 687 MB | 7.47 s |
| inside the full verify of other sessions (their figures) | 6.58 to 8.28 s, one of eight over the limit |

Neither the size of the database nor three workers beside each other matter here. What remains for the red
runs is a machine that is slower for a while.

## Proposal: a quiet step of its own (not built)

1. `pnpm kpi:kinb9 --gate`, a script beside `tools/kpi/k1.mjs`, runs this file alone and records the reading in
   the KPI log, as `kpi:k1` does. It stands in `tools/accept/suites.json`. It takes 37 s, so 60 s by the rule of 1.5 times; the
   core sum there has 6 s of room, so another suite gives the time or this one becomes an extra.
2. In `pnpm test` the same file keeps every check that does not depend on the clock: 0 missing, 0 answered twice,
   20 readings. It prints the p95 and does not judge it. The limit of 8 s is judged in the quiet step only, unchanged.
3. Worth deciding with it: the reading should start each conversation by itself, not ten at once. Then it would say
   what a customer waits (about 5.7 to 5.9 s) and a product that became slower by one second would show; today
   that second hides in, or is drowned by, the queue of the test. This changes what the KPI measures, so it is
   not a repair and needs the owner of KINB9.
