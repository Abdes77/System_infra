# Keeper's repairs 6: the month's AI quota is asked by every job that asks a model

Branch `claude/keeper-repairs-6-c`, from main `b069e2035`; helper of chain C, accepted by the chain
session on 25 December 2026 at `232bcc493`. No pull request yet (order 675): it is opened at its turn
from the pushed head. After `232bcc493` only this file and the words of KR6-F5 changed; the last commit with code or tests
is `69a9ef007`.

- Report: `autobuild/reports/keeper-repairs-6.md`. Review: `autobuild/reports/keeper-repairs-6.review.md`.
- Decisions: `docs/DECISIONS.md`, "Keeper's repairs 6". Findings: KR6-F1 to F5 in `autobuild/FINDINGS.md`.

## What it does

The workflow step `ai`, the inbox reply and the knowledge extraction asked a model without asking the
quota `ai.tokens_month`. They ask `refuseAiCall` (`packages/server/src/ai/allowance.ts`) now, on top of
`quotaRefusal`, the one rule and T06D's seam. Refused: no model call, no usage written, not retried.
Outcomes: step code `ai_monthly_limit`; inbox turn `limit` with the notice `inbox.handoff` once a UTC
day; page code `knowledge_ai_month_limit`. A reading of the quota is shared by who asks at once and
may take 5 s, then it fails.

## Checks

| Check | At | Result |
| --- | --- | --- |
| `pnpm verify`, alone, first run | `69a9ef007` | exit 0; 2,367 files, 96,820 tests passed; 34 files, 63 tests skipped; 3,143 s |
| K1 `--gate`, ten databases dropped and rebuilt | code of `69a9ef007` | exit 0; 0 leaks, 3,831 cases; tables 130 of 130, procedures 306 of 306, jobs 69 of 69; 325 s |
| K2 `--gate` | the first repair (`a63ed5402`), NOT the final code | exit 0; 23,830 of 23,830; 125 s (main 115 s); limit 100 s not met on time either way |
| `pnpm check`, typecheck, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | code of `69a9ef007` | exit 0 |
| Red tests on main's code | `b069e2035` | 13 red of 85 |
| Independent review, second look | `a63ed5402`, `7c7b54d45` | PASS (0 must, 5 should, 8 low; 57 plants, 50 red); PASS (0 must, 0 should, 3 low) |
| KINB9, 200 conversations, target p95 8,000 ms | branch / main | 6,903 to 7,479 ms / 7,050 to 7,679 ms in green runs; not steady, last section |

## Not verified

- K2 on the final code; browser suites; a live model; the deployed service; the real tenants' settings.
- ONE TEST WAS NOT REVIEWED: `packages/server/test/limits/quota.test.ts`, "a reading that answered in
  time leaves no timer behind", written after the second look for its finding SL1. Its author saw it
  red with `clearTimeout` taken out of `withinLimit`, and green with it.
- Two plants of the review stayed green and stand as low: j5 and p3.

## Lines for the pull request

Deploy: no migration, no feature key, no plan or limit value changed. A tenant over its allowance today is stopped on these three paths from the release on ONLY if its `limits.enforce` is 1 or the deployment has LIMITS_ENFORCE=1, and it has a value for ai.tokens_month. By HUMAN_TODO 12.T06C-5 that switch is still to be set, so by default nobody is stopped and the excess is only counted (over.ai.tokens_month). I did not look at production.

Staff: once enforced, workflow AI steps fail, the inbox stops answering by itself and knowledge pages wait until the UTC month turns or the limit is raised; waiting pages need "Read the site now". A limit of 0 means unlimited, not "no AI" (KR6-F3).

## Findings left for others

- KR6-F1: pages stopped by an AI limit wait; no crawl starts by itself and an admin does not see why.
- KR6-F2: the inbox's notice is too thin for a stop of weeks; wanted before `LIMITS_ENFORCE=1` for
  tenants whose inbox answers by itself.
- KR6-F3: a quota limit of 0, below 0 or a fraction counts as "no quota" (older).
- KR6-F4: a slow reading of the quota takes its time from `ai.converse` and from a step's last attempt.
- KR6-F5: KINB9; its own section below.

## How to merge main at its turn

Looked at with main at `f4948a84c` by `git merge-tree`; nothing was merged. Look again if main moved.

1. Conflicts are in two files only, `autobuild/FINDINGS.md` and `docs/DECISIONS.md`: keep both sides'
   lines. `docs/ARCHITECTURE.md` and `docs/HOWTO.md` merge by themselves; read them. Then list main's
   lines that the merge would drop (order 250); it must be none.
2. `ads.text` (pull request 128) DOES NOT ASK THE MONTH'S QUOTA, and a tenant pays for it:
   `writeAdTexts` in `packages/server/src/ai/ads-text/index.ts` calls `countDaily` only and writes with
   `writeUsage`, so this process does not note what it spent either. No production code calls it yet.
   It is the only new model caller of main by its sources. (`ai/actions.ts` asks `quotaRefusal` for `records.count`;
   it asks no model.) So `packages/server/test/ai/model-callers.test.ts` will be red after the merge.
   Repair at the merge, by the same helper; the outcome `allowance` exists already:
   - create `counters` first, then
     `if (await refuseAiCall({ tenantId, limits: state.limits, at, counters })) return refusedAs('allowance');`
     in place of the two lines with `limit` and `countDaily`;
   - `writeAiUsage(...)` in place of `writeUsage(...)`, with the same arguments; take out the imports no longer used;
   - `end` is counted from `at`, so the reading's 5 s stay inside the call's 17 s;
   - in `model-callers.test.ts` add the file as `by: 'job'`, `in` itself;
   - a red test first: month spent and enforced gives `allowance`, no model call, no usage, no request
     of the day; not enforced writes the texts and counts `over.ai.tokens_month`.
   An answer `allowance` then means the day or the month; tell the track of the advertising texts.
3. Pull requests 216 (two users of one browser), 219 (`@erp/ads`) and 225 (the record store's paging)
   touch none of this branch's code files.
4. Checks: `pnpm typecheck`, `lint`, `check`; `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`; the six
   test files below and `packages/server/test/{inbox,workflows,knowledge,limits,ai}`; K1 `--gate` on
   rebuilt databases; K2 `--gate` on the final code. Never call `tools/kpi/k1.mjs --help`: it starts a
   real run and writes `autobuild/kpi.json`.
   The six files, in `packages/server/test`: `workflows/ai-step`, `knowledge/extract`,
   `inbox/ai/takeover`, `inbox/ai/model`, `limits/quota`, `ai/model-callers` (`.test.ts`).
5. One independent look at the merge, the `ads.text` repair and the unreviewed test; then one push.

## KR6-F5, for the keeper's repairs 2 (it holds KINB9)

`packages/server/test/inbox/ai/kpi.test.ts` with `INBOX_KPI=1`, now and then: `expected [] to have a
length of 10` at the check of the `again` outcomes (line 166 on main, 170 here).

Seen, each run alone on a container of 4 CPUs, about 2 minutes a run:

| Code | Finished runs | Red | `again` of 10 |
| --- | --- | --- | --- |
| main `b069e2035` | 6 | 1 (the fifth) | 4 |
| this branch, the test as it is | 3 | 2 | 0 (after 34 s), 7 (after 95 s) |
| this branch, a copy with a dump | 8, one of them beside four busy loops | 1 (the fourth) | 6 |

Earlier runs of the day (some of both codes green, one of the branch red without its reason) are not in
the table. The branch was red more often, but the runs are too few to compare rates; its difference is
in no file of `packages/jobs` or `packages/db`, and the fault comes before a model or the quota is asked.

How to make it happen: no sure way found. Repeat the command until it is red:
`INBOX_KPI=1 npx vitest run --silent=false packages/server/test/inbox/ai/kpi.test.ts`.
Four busy loops beside it (one run) did not bring it out.

What the one dump showed (batch 30): `inbox.reply` 20 `done` and 6 `again`; `webhooks.fanout`,
`workflows.trigger` and `formula.recompute` 130 each; `inbox.send` 20, `inbox.ingest` 10, `@settle` 4: 450
jobs. In three green runs the
batches alternate: 25 of 60 ran 454 jobs, 28 ran 171, seven another number (184 to 456). A batch of 454 with
these same counts leaves 30 for `inbox.reply`; here there were 26. So four jobs seem to be missing, the
four replies. The red batch was the fourth, which in green runs is one of 171, so the order had shifted.

- Spoken against by that count (inferred, one dump): that the replies came more than 5 s after the message and ended `done`
  (that was my first idea; there would be 24 `done`).
- Not likely: that the stored messages' pointers were not dispatched, since the other subscribers ran
  their full number. This is by the count, not by looking at each event.
- NOT known: whether the four waited in the scratch queue, unseen by `fetch`, or as pointers in
  `jobs.due`. The dump's queries failed by a mistake of mine: the connection of `withConn` gives the
  rows themselves, not `{ rows }`. The corrected copy was green each time it finished.
- To read: `runJobsUntilIdle` (`packages/jobs/src/testing.ts`) ends after one pass that claims and
  fetches nothing; `dispatchOnce` (`dispatch.ts`) puts a claimed pointer 60 s ahead and leaves it there when it could
  not be sent; `send` answers null for a key that waits or runs; `fetch` holds `groupConcurrency`.

The copy is not kept. To make it again, put this after `const replies = …` in the test:

```ts
if (replies.filter((r) => r.outcome === 'again').length !== staged.length) {
  const count: Record<string, number> = {};
  for (const r of ran) count[`${r.job}:${r.outcome}`] = (count[`${r.job}:${r.outcome}`] ?? 0) + 1;
  console.log('DIAG', start, JSON.stringify(count));
  await withConn('dispatch', 'tenant', async (c) => {
    // `c.query` gives the rows. Not run in this form.
    const show = async (sql: string) => console.log('DIAG', JSON.stringify(await c.query(sql, [t.tenantId])));
    await show(`select topic, tries, count(*)::int n, min(run_at - now())::text lo, max(run_at - now())::text hi
      from jobs.due where tenant_id = $1::uuid group by 1, 2`);
    // Then the same for the table `job` of each scratch schema (pg_class, relname 'job'): name, state,
    // data->>'job', data->>'ref', start_after - now(), retry_count, where data->>'tenantId' = $1.
  });
}
```

If a real worker can leave a job the same way, a customer's message is answered late. Not shown.
