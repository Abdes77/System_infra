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

**Not needed any more (25 December 2026):** see the last section. The reading is fair now and stays in `pnpm test`.

1. `pnpm kpi:kinb9 --gate`, a script beside `tools/kpi/k1.mjs`, runs this file alone and records the reading in
   the KPI log, as `kpi:k1` does. It stands in `tools/accept/suites.json`. It takes 37 s, so 60 s by the rule of 1.5 times; the
   core sum there has 6 s of room, so another suite gives the time or this one becomes an extra.
2. In `pnpm test` the same file keeps every check that does not depend on the clock: 0 missing, 0 answered twice,
   20 readings. It prints the p95 and does not judge it. The limit of 8 s is judged in the quiet step only, unchanged.
3. Worth deciding with it: the reading should start each conversation by itself, not ten at once. Then it would say
   what a customer waits (about 5.7 to 5.9 s) and a product that became slower by one second would show; today
   that second hides in, or is drowned by, the queue of the test. This changes what the KPI measures, so it is
   not a repair and needs the owner of KINB9.

## The missing `again` outcomes (line 166): cause and repair

`runReply` answers `again` only while less than 5 s have passed since the customer's message. The test stores ten
messages, then `runJobsUntilIdle` works all their jobs one by one. If a first run of `inbox.reply` comes more than
5 s after its message, the product answers at once: outcome `done`. The test counted that as missing.

The old test, with every reply run written to a file (2026-12-24, 20:15 to 21:00 UTC, 4 CPUs):

| Condition | `again` in the first batch | Replies |
| --- | --- | --- |
| alone; 3 and 5 busy processes | 10 of 10 | one each |
| 8 busy processes | 10 of 10, red on time: 8,275 ms | one each |
| 14, 20, 28 busy processes | 0 of 10 | one each |
| queue started 1.8 s late | 6 of 10 | one each |
| queue started 2.3, 3.0, 5.5 s late | 0 of 10 | one each |

- **The guess about `runJobsUntilIdle`** (another file's pass claims this tenant's jobs, the helper returns too
  early): not the cause here. In every red run above the helper ran all ten reply jobs and the ten sends itself.
  By reading, every test that dispatches names its tenants, has its own database or does not dispatch. The helper is unchanged.
- **Not done:** a miss caught inside a full verify with the new message. The cause is shown by load and by delay.
- **Both reds have one root:** the test's serial queue on a slow machine. A little slower: p95 over 8 s; slower still: no `again`.

The repair is in the test only (c54d2b19b, corrected after its review). A first run without `again` counts only if the 5 s were over.
Whenever a run of the message ended in the harness, first or delayed, the reply must be there before the test's own second run,
which could otherwise make up for a lost one.

**The reading.** For a conversation answered in its first run: from the moment before the test stores the customer's message to
`queued_at` of the reply, on the clock of one machine. Among late first runs a slower one always reads longer.
At the border it drops: a first run just before the 5 s reads close to 10 s by the old formula, one just after them its real 5 to 6 s. For all others the old formula is unchanged:
from the event `inbox.message.stored` to the end of the first run, plus the second run, plus the whole 5 s. That one starts after the
ingest, so it does not see a slow ingest, and it adds 5 s where only the rest of them is waited. When a delayed run really comes is
not measured either: one that came 8 s late was green, before and now. All of this was so before.

The first version began the new reading at that event too. The review showed that it was seconds too short, and that an ingest standing still for 7 s
passed green at p95 6,575 ms while ten customers waited 10 to 11.7 s.

| Test after the correction | Result |
| --- | --- |
| alone, four runs; 8 busy processes | green |
| 14 busy processes, two runs | red on time only: 8,259 and 8,828 ms, 0 missing, 0 double |
| first batch 5.2 s late | red on time only: 9,388 ms, 0 missing |
| fault: the wait drops the reply; no wait at all | red, first run ended before the wait was over |
| fault: replies of some conversations lost, on time and late | red, 1 and 5 missing, named |
| fault: a delayed run loses the reply | red, 3 missing (the first version: missing 0) |
| fault: the ingest stands still for 7 s once, two runs | red, 11,942 and 11,590 ms (the first version: green) |

So no right answer is called missing any more, and a machine that is slow enough is still red, now with its real time.

**Two quick messages of a customer** (one run, no change made; for the owner of part 9): when the first reply run comes later than 5 s
after the first message, the AI answers it at once, and a second message that arrives right after gets a reply of its own: two replies. When the
first run is punctual, both messages share one reply.

## Why the test became about twice as long (7e4746361 to f1fd90d20)

Test alone, three runs a point, databases rebuilt before each point, 24 December 2026, 20:57 to 21:20 UTC.

| Main | p95 | The two batches in the job harness, together | Jobs run in them |
| --- | --- | --- | --- |
| 7e4746361 (last fast) | 6,961, 7,127, 7,087 ms | 14.5, 16.7, 13.5 s | 354, 457, 354 |
| 6c663980e (before PR 155) | 7,256, 7,235, 7,058 ms | 17.4, 17.2, 15.9 s | 457 each |
| 3dc414200 (PR 155) | 6,846, 7,141, 7,208 ms | 17.2, 18.1, 25.1 s | 494, 494, 636 |
| f1fd90d20 (first slow) | 7,005, 7,050, 7,072 ms | 16.4, 22.9, 23.4 s | 494, 637, 636 |
| f1fd90d20, `webhooks.fanout` subscribed to nothing | 7,210, 6,866, 6,835 ms | 17.4, 14.2, 14.4 s | 457, 355, 356 |

- **The reply path did not become slower.** The p95 is the same at every point. T15D's higher p95 after the merge
  (7.1 to 8.05 s, inside full verifies on another machine) was not reproduced here.
- **What grew is the length of the test**, by two things together. PR 155 added the job `webhooks.fanout`, which runs once for every
  event that can be subscribed to, also in a workspace without webhooks (it reads and ends as `skipped`): 50 to 90 more
  jobs in a batch. And once a batch lasts about 5 s, its delayed replies come due inside the same call, so their turns,
  sends and record jobs run there as well, 150 more jobs.
- The fan-out has its own queue (`automation`), replies have theirs (`interactive`). By reading, a customer's reply does not wait for it.
  Its cost to a workspace's own workflows, which share `automation`, was **not** measured.
- It is not the cause of the missing `again` outcomes at an idle machine, but the longer whole verify makes a slow moment likelier. That link is an inference.

## The reading charged the queue twice: repaired (25 December 2026)

On other build machines KINB9 was red on main alone in 6 of 7 tries (8,045 to 8,305 ms; orders 698, 701).

**Cause.** `debounceSeconds` returns the REST of the customer's 5 s: a first reply run that comes 2 s after the message asks to
be run again after 3 s. The test left that number unread and added the whole 5 s to the time already waited. What a message stood in the
test's own queue (up to 2.5 s here, more on a slower machine) was counted beside the wait although it is part of it.

**Repair, in the test only.** Reading = from before the message is stored to the end of its first reply run, plus the seconds
that run asked to wait, plus the run that answers. The target stays 8 s, over the same 20 conversations, judged in `pnpm test` as before.
A first run that comes after the 5 s is read as before, to `queued_at`. The jump at the border of 5 s is gone, and the ingest is in the reading.

| 4 CPUs, 25 December, 03:32 to 03:42 UTC | Old reading | New reading |
| --- | --- | --- |
| alone, three runs each | 6,555, 6,542, 6,792 ms | 5,824, 5,831, 5,827 ms |
| 8 busy processes | 7,277 ms | 5,471 ms |
| 14 busy processes | 8,340 ms, red | 5,998 ms |
| fault: the product asks for 3 s too much | 7,320 ms, green | 8,769 ms, red |
| fault: the product asks for 2 s too little | 6,732 ms, green | red, "a reply before the wait was over" |
| fault: the product asks to run again without a wait | not run | red, the same |
| fault: every answer 3 s slower | not run | 8,988 ms, red |
| fault: every fourth reply lost | not run | red, 5 missing, named |

**What it gives up.** The reading alone is about 0.8 s lower, so the room to 8 s is 2.2 s instead of 1.4 s: an answer that becomes 2 s
slower was red before and would be green now, at about 7.8 s. Nothing of the target was moved for it; the old room was the test's queue.
As before, the seconds the product asks for are taken from its answer and not waited, so a queue that brings a delayed run late, or never, does not
show here; `packages/jobs/test/run.test.ts` ("again with afterSeconds delays the continuation") holds the second for jobs in general.

**After the review (04:03 to 04:12 UTC).** The reviewer measured a real worker with the same model: p95 6,064 ms for one message every 0.7 s, 6,537 ms for 20 at
once. The new reading is 0.1 to 0.6 s below that (a real worker looks for a delayed run every 0.5 s), the old one was above the first. It also found a hole that both
readings had: when a batch lasts longer than 5 s, the delayed runs come due in the harness and answer there, and their time was not read. It is read now.

| | Before this | Now |
| --- | --- | --- |
| alone, three runs | 5,824 to 5,831 ms | 6,114, 6,110, 5,442 ms |
| fault: every answer 3 s slower, 8 busy processes | 5,224 ms, green (old formula 7,107, green) | 8,645 ms, red |
| the same, nothing beside it | 8,664 to 8,988 ms, red | 9,039 ms, red |
| fault: the run after the wait asks for 60 s more | 5,774 ms, green (old file 7,873, green) | 65,764 ms, red |

## No reply job is lost in the queue (KR6-F5 of keeper's repairs 6)

They saw 6 of 10 first runs answer `again` and 450 jobs in a batch that has 454, and asked whether four jobs never left the queue. They did, late: a first run that
comes after the customer's 5 s answers at once (`done`), and so has no delayed second run. Each late one makes the batch one job shorter, as long as the batch lasts more than 5 s, so that
the second runs of the others come due inside it; in a shorter batch they, their sends and their record jobs are all absent. Their dump by this
count: replies 6 + 4 + 6 + 10 of the batch before = 26, of them 20 `done`, sends 10 + 10 = 20, jobs 454 - 4 = 450: each figure as they saw it.
Shown here with the old test and the queue of the second batch started late:

| Second batch started late by | `again` | ended at once | Jobs in the batch | Sends | Pointers left |
| --- | --- | --- | --- | --- | --- |
| 0, 1.6 and 2.0 s | 10 | 0 | 313 | 10 | 0 |
| 3.3 s | 3 | 7 | 306 | 10 | 0 |
| 3.6 and 6 s | 0 | 10 | 303 | 10 | 0 |

In these runs no job was lost: no pointer was left, every conversation had its reply. Their figures fit the same count exactly, which is strong but still an
inference; their batches also carry the runs and sends of the batch before, so this table does not repeat their 454. 66ed8d51b repaired this cause. Why their queue was late with nothing beside it is
not known; they ran 200 conversations, which was not repeated here.
