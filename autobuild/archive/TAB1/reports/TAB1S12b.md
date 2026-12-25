STATUS: DONE

# TAB1S12b: callers share a fresh list. KTB 4 is much better and still misses its target

KTB3: 1.0171 times (list 1.0170, home page 1.0162), target met; 208 statements in both states, 0 added; the planted import is found, 0 imports outside the list; seed 850693942
KTB4: 10.61 ms at p95 with a fresh list (3.21 ms with the kept list), target missed; the limit is 10 ms; full size, seed 828604795
Exit codes: KTB3 0, KTB4 1
Seed: 10,000,000 units, 3.05 GB on disk with indexes, written in 138 s; with 5,000 tenants, 10,000 tenant tests and 200 open platform tests, counted in the database after the seed
Disk: 14,838 MB used before the two full runs, 15,111 MB after them (273 MB more); 50.9 GB free after the seed; `erp_experiments_kpi` is gone
Verify: exit 0 in 1762 s

**The outcome of the brief is not reached.** The step is DONE only because the brief names a plain report of the miss as an honest end. Fresh p95 went from 24.42 and 25.87 ms (the two readings of TAB1S12) to 10.61 ms, which is 0.61 ms too much. Each full-size run was made once on the final code, and none was repeated.

## What changed

`packages/server/src/experiments/open.ts`, function `freshList`, is the one place that says when a fresh read begins:
- No read runs: it begins at the end of this turn of the event loop. Callers of one turn share it.
- A read runs: all who ask share the next one. It begins when the running one ends, well or not, or after 1 second (`MAX_WAIT_MS`) beside it.
- Any read that begins also answers those who wait, because it began after they asked. So the slot of waiters is emptied at every begin and cannot stay stuck.

Exported names and types are the same. Nothing changed for callers without `fresh`.

## Why KTB 4 still misses

- The time is processor time of the one thread. In a trial with 1,000,000 units, about 1,470 reads served 5,000 calls (3.4 calls per read). A read took about 2.5 ms at p50, and freezing the list 0.3 to 0.4 ms more.
- A caller who comes just after a read began waits for two reads, about 6 ms, and then for its draw, about 3 ms with 8 at a time. That is the p95.
- In the processor profile of the fresh part, the driver's decoding of the rows took 26 to 28% (JSON parsing alone 17 to 19%), freezing 12%, the mapping in `platform-api.ts` 6 to 7%, idle about 21%. The profiler itself took about 6%.
- The largest part is therefore below `open.ts`, in `packages/db`, which the plan protects in this step. In `open.ts` only freezing is left, and I found no cheaper way: comparing with the old list costs as much as freezing.
- The trials with 1,000,000 units were below 10 ms (9.32 to 9.44 ms with the final rule) and the full run was not. I did not measure why; 10 times the units, or noise after the seed, are possible.

## Done when

1. `open.test.ts` has a case for each sentence, against the exported functions, for the platform and for a tenant:
   - 50 callers at once and 50 more during the read: two reads, and `readAt` is not earlier than the last call.
   - A caller during a running read (begun with or without `fresh`) gets a later one, also in the same millisecond.
   - A failed read throws for all who waited, and the next caller begins a new one.
   - A hanging read, and a second one after it: 1 second at most each, and late answers replace nothing.
   - A read begun by a caller without `fresh` also answers those who wait. A caller who gives up takes nothing from the others.
   - Two tenants and the platform neither wait for each other nor share.
   - The old cases for calls without `fresh` are unchanged.
   Five faults planted in `open.ts` one at a time (joining a running read, no time limit, no begin at the end of a read, an older answer replacing a newer one, a timer not cleared) each made cases fail. The code was put back.
2. `pnpm test packages/server/test/experiments packages/server/test/isolation/experiments.test.ts`: 8 files, 178 tests passed.
3. Both KPI commands ran to their end in the background, one after the other, after the last change of code: KTB3 exit 0 in 661.7 s, KTB4 exit 1 (the miss) in 168.8 s.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify`: exit 0 in 1762 s (63,230 tests). After it only `docs/DECISIONS.md` and this report were edited; `check` passed again after the first of these.

## All other runs of KTB 4

None is a reading: all had 1,000,000 units, and `--units` records nothing. Fresh p95 in ms:

| Code | Runs |
| --- | --- |
| Callers share the next read, the first one begins at once | 10.32, 9.76, 9.95; with a profiler loaded 11.68 and 11.48 |
| The same, and callers of one turn share the first read (**the final rule**) | 9.44, 9.35, 9.32; with timers in the code 9.88 |
| Up to two reads at once (with timers in the code) | 13.55 |
| Next read begins two turns after the end of the last (with timers in the code) | 9.39 |
| First read begins after 1 ms | 9.38, 9.58 |
| First and next read begin after 1 ms | 9.69, 9.69 |

The final code was tidied after these trials without a change of its rule.

Rule 14: nothing generic; sharing a read between callers is a few lines on the slots that `open.ts` already had. No search made, nothing copied.

Settled details:
- The limit for a hanging read is 1 second, counted from the first caller who waits. A normal read takes about 3 ms. While the database hangs, at most one more read per second begins per slot, where before each call began one.
- The callers of a hanging read itself keep waiting for it, as before; only those who come later are protected.
- The parsed test of a row with the same `id` and `rev` is not reused: product code raises `rev` with each move, but nothing in the database enforces it, and the new column of TAB3 may change without it.

Deviations:
- The old case "fresh reads now, each call for itself" is replaced, because the brief changes exactly that rule. Its second half (an older answer never replaces a newer one) is in the case of the hanging read.

Skipped: none.

For later steps:
- To meet KTB 4, a step that may edit `packages/db/src/platform-api.ts` can let `experiments_open()` ask for each row as one text (`select row_to_json(e)::text from platform_api.experiments_open() e`) and reuse the parsed, frozen test while the text is the same. That needs no migration, does not rely on `rev`, and covers a new column by itself. A side measurement outside the repository (temporary table, 200 rows, 178 KB, one read at a time) gave 0.9 to 1.0 ms of processor time per read against 1.8 to 1.9 ms now, but 2.5 ms against 2.1 ms of elapsed time. So it should help where the processor is the limit, as in KTB 4, but that is not proven and must be measured there.
- TAB3: what changed in open.ts is `freshList`, the field `next` of a slot, and in `begin` the two lines `slot.next?.settle(running.list)` and `slot.next?.begin()` (in the `finally`). In `kept.ts` they go to the same places, with `answer` for `list`. The new cases use only the exported functions, `openSeamForTests` with `clock`, `platform` and `tenant`, and fake `setTimeout`/`clearTimeout`; I did not run them on that branch. A caller with `fresh` may now wait up to 1 second before its own read begins, so a time limit for a single caller must count from its call.
- TAB1S13: both records are of the code that stands now.
