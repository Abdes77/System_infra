# TVSP2 · Where the time of a whole local `pnpm verify` goes

29 December 2026, tree 261b64f3a and the repairs of the same day, 4 CPUs, 2 test workers, nothing beside it.
One whole `node tools/verify.mjs`: **5,691 s (95 minutes)**.

## In one paragraph

The run is not slower than on GitHub. GitHub's eight shards of the same tree took 5,307 s together (571 to 863 s
each, 2 workers each); one machine that does the work of eight takes the sum. Typecheck, lint and check
run beside the tests and are over after 150 s. A worker and the PostgreSQL process that answers it take
turns, so two workers keep about two CPUs busy (2.1 of 4 measured) and the other two are idle: that is the
"half idle", not a disk, a lock or a setting. What is left is work: 145,000 tests, 7.5 million messages to PostgreSQL,
92,000 sessions, 600 worker processes.

## How it was measured

- A sampler every 5 s (`/proc`, `pg_stat_activity`, `pg_stat_database`, sizes); 3.5 s of CPU in the whole run.
- A probe loaded into every worker (`NODE_OPTIONS=--import`): once a second its CPU time, and its idle time
  split by what was open meanwhile: a statement PostgreSQL had not answered, a connection being made, a child process, another
  socket, or none of these (timers, and the worker's talk with Vitest). It hooks sockets and child processes. The probe made three test files
  fail that count statements themselves (`webhooks/fanout`, `webhooks/flood`, `workflows/triggers`); they pass without it.
- `pg_stat_statements` with planning, and a CPU profile of each worker, over 174 files (every twelfth file of the
  three node projects by duration). Not over the whole run.
- One run. How much two equal runs differ was not measured.

## Phases

| Phase | Seconds |
| --- | --- |
| `ensure` | 1.5 |
| `typecheck`, then `lint`, then `check`, beside the tests | 13.5 + 28.9 + 107.4 |
| `test` | 5,690 (global setup 4.5) |

## The two workers: 11,386 seconds

| A worker is | Seconds | Share |
| --- | --- | --- |
| computing itself (JavaScript, compiling, garbage collection) | 5,375 | 47 % |
| waiting for an answer of PostgreSQL | 2,961 | 26 % |
| waiting for a connection to PostgreSQL | 268 | 2 % |
| waiting for a child process (798 aside, 448 blocked in `spawnSync`) | 1,246 | 11 % |
| waiting for a timer, or for Vitest | 905 | 8 % |
| waiting for another socket (stand-ins) | 106 | 1 % |
| not there: between two processes, before the probe started, after its last reading | 525 | 5 % |

| Project | Files | Process start and import, s | Hooks before the first case, s | Cases, s |
| --- | --- | --- | --- | --- |
| `node` | 1,188 | 227 | 187 | 1,816 |
| `node-fresh` | 705 | 362 | 289 | 2,989 |
| `node-isolated` | 274 | 796 | 422 | 2,957 |
| `node-alone` | 5 | 1 | 4 | 121 (one worker, the other has nothing to do) |
| `browser` | 803 | 121 | 44 | 637 |
| `browser-isolated` | 311 | 384 | 36 | 399 |

One file of `browser-isolated` is missing: its worker ended with SIGABRT (see "Failures").

**Isolated database files:** 274 files pay 1,218 s before their first case, 4.4 s each: 2.9 s for the process and its
imports, 1.5 s for hooks (signing in, building a workspace, connections). Three quarters of it is the
worker's own CPU time. Templates and migrations play no part: the global setup makes them once (4.5 s), and a
copy of the template takes 95 ms.

## PostgreSQL

- `fsync`, `full_page_writes` and `synchronous_commit` are off here, as on GitHub (`tools/db/throwaway.mjs`, by `pnpm db:setup`).
  Nothing was flushed; the machine stood still for its disk 5.7 s in the whole run; iowait 0.
- Its processes used 3,560 CPU seconds, 0.63 of a CPU. Backends that work wait for almost nothing: a lock in 38 of 1,100 samples.
- The statements are flat. In the sample: planning 22 %, execution 30 %, the rest (sessions, parsing, messages) 48 % of
  its CPU time; the most expensive statement is 3 %. No statement is worth a repair of its own. JIT: 0 s.
- A session costs 6.0 ms (client 2.2, server 4.2 CPU ms); 92,000 of them about 550 s of the workers, 5 %. Most are fresh on
  purpose: a test looks at its own session.
- `erp_test` grows from 25 to 752 MB in a run and is made anew at the next (`rebuild-grown.mjs`). The largest table
  that is read whole is `jobs.due` (91,000 rows): 226 million rows in 40 minutes.

## Causes, by seconds of a worker (two of them are one second of the run)

| # | Cause | Seconds | Can be removed |
| --- | --- | --- | --- |
| 1 | The cases themselves: computing 4,240, statements 2,565. Flat: no function over 2 % of the CPU time, no package over 8 % | 6,805 | no, only case by case |
| 2 | Processes that start and load modules: 1,890 in the workers, up to 525 between them, and part of the 1,246 for child processes (`tsx` with the server: 3.8 s a start) | 2,400 and more | in part: V8's compiled code is thrown away at each start (0.5 to 0.7 s a start); `date-fns` loads 304 files for three functions (0.4 s a start) |
| 3 | Hooks before the first case | 982 | not safely: they build what the file needs |
| 4 | Timers and Vitest's own waits | 905 | in part: 100 s in `payments-cancel.test.ts` are the pauses of Stripe's client in the set-up of 100 rounds; 106 s in `export-reporting.test.ts` are its real deadlines |
| 5 | Sessions to PostgreSQL (counted in 1 and 3 too) | 550 | not here: how the test roles sign in |
| 6 | `psql` in tests: 76 s in 207 files that start processes (counted in 1 and 3 too) | 76 and more | mostly: 39 ms a call, most of it Debian's Perl wrapper around `psql` |

Beside these stands the number of workers: it makes no work, but leaves 1.8 CPUs idle.

## What was repaired, and the same run again

| Repair | Where | Measured by itself |
| --- | --- | --- |
| Compiled code is kept between processes (`NODE_COMPILE_CACHE`) | `vitest.config.ts` | five isolated files, three pairs in turn: 19.2 s -> 18.4 s, about 0.3 s of a worker for each process |
| `date-fns` by its own files | `packages/intake` | loading it: 0.58 -> 0.18 s |
| Stripe's client does not pause in the set-up of the 100 rounds | `payments-cancel.test.ts` | the file: 151.5 -> 35.3 s |
| PostgreSQL's own `psql` | `tools/db/lib.mjs` | a call: 39.5 -> 11.2 ms alone; in the whole run still 43 ms (53 before, in the smaller set) |

| Whole run | Before | After |
| --- | --- | --- |
| Wall time | 5,691 s | **5,912 s** |
| Start and import, seconds of a worker | 1,891 | 2,013 |
| Hooks | 982 | 1,078 |
| Cases | 8,920 | 9,354 |
| Waiting for PostgreSQL | 2,961 | 3,181 |
| Timers | 905 | 837 |

**The whole run did not get faster.** The second one was 4 % slower. Nearly every file took longer, also those
the repairs do not touch: the median of the pure CPU project `browser` is 1.11 times the first run, of `node` 1.16. The
second run also had another order (the first had no earlier durations to sort by). Whether the machine was slower or the
order plays a part was not separated. The compile cache is not the cause: three pairs over four packages of `browser` in turn
gave 17.2 s without and 16.8 s with it. Added up, the repairs are worth about 300 to 400 seconds of a worker, some
3 minutes of 95, which is less than two runs differ here.

So: no single cause can be taken away that would bring this run near 55 minutes. What is left is the number of tests and
the CPUs that stand idle.

## Failures of the two runs

Neither run was green. After the second one only `deletion.test.ts` changed again; that tree has had no whole run.

| Test | Run | Cause | State |
| --- | --- | --- | --- |
| `webhooks/fanout`, `webhooks/flood`, `workflows/triggers` | 1 | the probe: it hid the statements they count | probe repaired; green in run 2 |
| `print/test/escape.test.ts`, SIGABRT | 1, 2 | the probe: with it the worker reaches its heap limit, without it 189 of 189 pass (both tried alone) | nothing to repair |
| `sites/door/review-order41` | 1 | `rules.test.ts` left a rule `constructor` in the lists that all files of a worker share | repaired; green in run 2 |
| `ads-wire-google/test/media` | 1 | the helper's pattern ran out of stack on 6 MB; seen without the probe too | repaired; green in run 2 |
| `revenue/deletion`, 4 cases | 1 | signups before 1993 still had events. Which file left them was not found: a look every 40 s in run 2 saw none | the file removes such events itself; not seen in run 2 |
| `revenue/deletion`, 6 cases | 2 | the file ran at 23:56 UTC: a deletion warned of that late in the day is due a day later. Shown with the clock of the file at 23:56 (the same 6 fail), 21:34 and 12:00 (pass) | its time is always noon now |
| `ads-wire-linkedin/test/results-generated`, 5,450 ms of 5,000 | 2 | not found. 1.5 s in run 1, 1.1 s on GitHub; hardly any CPU was idle in the five seconds in which it ended | left; passes alone |

Seen once in a smaller run: `procedures/number-pattern-access.test.ts` looks for `2019` in a whole answer and found it in a random
id (`…b72019f6…`).

## Proposals, not done

- `number-pattern-access.test.ts`: leave ids and times out of the search, as `isolation/portal-data.test.ts` does. It tests hidden
  fields, so it needs its review.
- Sessions of the test roles: fewer rounds of the password check (`scram_iterations`) would take a part of the 6 ms. It touches how the
  test databases are secured. Gain not measured, at most a few hundred seconds of a worker.
- `export-reporting.test.ts` waits 106 s for real deadlines; a clock of its own would need a seam in the product.
- The number of workers is measured by chain A; nothing was tried here.
