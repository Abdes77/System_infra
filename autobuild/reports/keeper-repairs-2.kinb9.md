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
