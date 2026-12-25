# Keeper's repairs 6: the month's AI quota is asked by every job that asks a model

Branch `claude/keeper-repairs-6-c`, from main `b069e2035`; helper of chain C. HEAD: main `d4c2ca2bc` is
merged (`494f6dda4`), the texts of an ad ask the quota too (`a9e41bed5`), and this file's own commit
is the head: it adds documents and one comment. No pull request: the branch goes into chain C's bundle.

- Report: `autobuild/reports/keeper-repairs-6.md`. Review: `autobuild/reports/keeper-repairs-6.review.md`.
- Decisions: `docs/DECISIONS.md`, "Keeper's repairs 6". Findings: KR6-F1 to F5 in `autobuild/FINDINGS.md`.

## What it does

The workflow step `ai`, the inbox reply and the knowledge extraction asked a model without asking the
quota `ai.tokens_month`. They and, since the merge, main's new
`ads.text` (`writeAdTexts`, answer `allowance`) ask `refuseAiCall` (`packages/server/src/ai/allowance.ts`) now, on top of
`quotaRefusal`, the one rule and T06D's seam. Refused: no model call, no usage written, not retried.
Outcomes: step code `ai_monthly_limit`; inbox turn `limit` with the notice `inbox.handoff` once a UTC
day; page code `knowledge_ai_month_limit`. A reading of the quota is shared by who asks at once and
may take 5 s, then it fails.

## Checks on the merge with main

| Check (code of `a9e41bed5`) | Result |
| --- | --- |
| typecheck, lint, `pnpm check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 each |
| `packages/server/test/{ai,limits,inbox,workflows,knowledge}` and `i18n.test.ts` (the repair's six files and ads-text in them) | exit 0; 149 files, 2,612 tests passed, 2 skipped |
| `ads.text` tests first: before the change | 2 red (`model-callers`, `ads-text/write`), then 181 of 181 green |
| K1 `--gate`, ten databases dropped and rebuilt | exit 0; 0 leaks, 3,882 cases; tables 133 of 133, procedures 315 of 315, jobs 69 of 69; 276 s |
| Independent look at the merge, `ads.text` and the timer test | PASS, 0 must, 0 should, 2 low; six plants, all red |
| `pnpm verify`, KINB9, K2 | NOT RUN on the merge |

No line of main was dropped but those this branch rewrites (order 250).

## Checks before the merge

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

- `pnpm verify` on the merge; K2 on the final code (not repeated); browser suites; a live model; the deployed service; the real tenants' settings.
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

## The merge of main, done

Conflicts were `autobuild/FINDINGS.md` and `docs/DECISIONS.md`; both sides are kept. `ads.text` was the
only new model caller. For its track: `allowance` means the day or the month, and a quota that cannot
be read is thrown as a plain error (no model asked), to be tried again. A later caller of a model turns
`packages/server/test/ai/model-callers.test.ts` red until it is listed there and asks `refuseAiCall`.
Never call `tools/kpi/k1.mjs --help`: it starts a real run and writes `autobuild/kpi.json`.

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
