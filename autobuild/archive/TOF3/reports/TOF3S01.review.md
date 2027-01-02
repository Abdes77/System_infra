# TOF3S01 · Independent review

The reviewer did not see the work being made. Judged: the code against the brief, Q42.301, Q42.302 and KOF4.

**Verdict: PASS after repairs.** Must: 0. Should: 3, repaired. Small: 4, three repaired, one left open for the step (the reading of KOF4).

## What was found

| # | How serious | Problem | Change, or why left |
|---|---|---|---|
| 1 | should | `trials.running` answered 500 and not `invalid_cursor` to a cursor of the year 0000: JavaScript knows that year, PostgreSQL does not. The check of the day was written anew although `src/keyset.ts` has the right one. | `trial-figures.ts` uses `MICRO_TIME` and `microTimeExists`. `running.test.ts` has the case; red without the repair (500, expected 422). |
| 2 | should | Two indexes of the brief were left out because "no statement read them". The figures of one offer do read both (median 6.3 ms without, 4.2 ms with them, 10,000 companies). | `4241_offer_figures_signups_idx.sql` and `4241_offer_figures_uses_idx.sql` added. A test in `figures.test.ts` asks for the plan; red without them. The exact list of indexes in `packages/db/test/platform/billing-plans.test.ts` has the new row. |
| 3 | should | The reason for 2: `KOF4_EXPLAIN=1` read the counts after 1.5 seconds, but a connection that idles hands in its last counts after ten. So it could not show an index that only the last call reads. | It waits 11 seconds and now shows both. The timed part is unchanged. |
| 4 | small | `docs/DECISIONS.md` and the builder's report gave the wrong reason of 2. | Both corrected. |
| 5 | small | Cases missing in the comparison with `billing_state`: two subscriptions on trial, two begun at the same moment, one without a period. Nothing tested that a page is one statement. | Added. The code was right in all of them. |
| 6 | small | A comment in `figures.test.ts` said that the signup of a deleted company remains. It is deleted with the company. | Corrected. |
| 7 | small | The builder's report says `STATUS: DONE` and `KOF4: TBD`; `autobuild/kpi.json` and `docs/KPI_LOG.md` have no `TOF3-KOF4`. | Left: the reviewer does not keep readings. Run the KPI once with the log kept and fill in the line before the step is closed; `kpi-log.mjs TOF3-KOF4` fails until then. |

When the review began, the working tree already held one change that is not in the commit: a name inside the statement of the figures (`companies`, now `tenants_used`), which the check `no-crm-code` had refused. It is right and was kept. It has to be committed with the repairs.

## The questions

**Does the list equal `billing_state`?** Yes. `0641` is the only body; `0645` only marks it stable.

| `billing_state` | Without a card | With a card |
|---|---|---|
| closed comes first | `t.status <> 'closed'` | the same |
| then a debt | `past_due_since is null` | the same, also without a billing row |
| then the trial of its own, when never subscribed | `trial_ends_at > now()` and no subscription but `incomplete`, `incomplete_expired`, `paused` | cannot apply: a subscription on trial is a subscription |
| then the current subscription is `trialing` | excluded by "never subscribed" | the same three states, the same order, the first one |

A company cannot stand in both halves. Besides the tests: 700 companies with random states, 0 to 3 subscriptions, debts, closings and missing billing rows; 234 listed on 5 pages, 234 `trialing`, the same order and the same last days.

**One offer, counted by hand.** In the same database each number was counted once more with plain subqueries over the rows, for all 6 offers, their 12 versions and the whole of each: no difference. One offer: versions 36 / 77 / 17 and 61 / 70 / 14 (signups / workspaces / paying), the whole 97 / 142 / 30. 77 and 70 workspaces are 142 companies, because 5 used both versions. The three definitions are those of Q42.302.

**One statement, and is the cursor exact?** One statement for 50 rows at 5,000 companies, on the first page and on the hundredth. The cursor holds microseconds and the company; equal days across a border, trials without an end, and rows that change between two pages are tested. A trial that is extended between two pages stands a second time at its new day; no other row is repeated or lost.

**Anything personal?** No. The company's name and plan are in staff's list of companies already. New are the offer, the last day and whether a card was needed. The figures are numbers only. No address and no person.

**Who may?** Both calls name `tenants.read`. Without it 403, without a session 401; `support` may read both.

**Can the tests fail?** Yes. 20 conditions were broken one at a time, each was red, each was put back: debt and closing in both halves, the states that do not count as subscribed, a trial that is over, the choice of the current subscription (5 ways), a missing billing row, microseconds, equal days, the full page, and the five rules of the figures.

**The indexes.** The one by last day is right and read by every page. The two by offer are not read by the figures of all offers, which need the whole tables, and are read by those of one offer: see 2.

**Does the KPI judge honestly?** Yes. It reads through the staff API, reaches the last page by the cursors before it, judges unrounded numbers and refuses a reading when trials, pages, offers or sums are not those stored. The reading is kept as `TOF3-KOF4`, so it does not replace the one of the offline track.

## What was run

- `pnpm test packages/server-admin/test/trials/`: 60 passed
- `pnpm test packages/api-contract-admin/ tools/kpi/test/plans.test.ts packages/db/`: 5,509 passed, 1 failed: the exact list of the indexes of `trial_uses` in `billing-plans.test.ts` did not hold the new one. Its row was added, as 4201 did; the files of `packages/db/test/platform/billing` then passed (13 files, 227 tests)
- `pnpm test` of the gate, coverage and `no-record-data` tests of server-admin: 44 passed
- `pnpm check`: ok, before that row was added
- `pnpm --filter @erp/server-admin typecheck`, `biome check` of the changed files: exit 0
- `node tools/kpi/plans.mjs --only KOF4 --gate` with the indexes shown, after the repairs: exit 0; p95 of the first page 14 ms, of the last 11.8 ms, of the figures 26.5 ms. The two log files were put back.

## What was not run

- The whole `pnpm verify` (not in this step), and the other tests of server-admin after the repairs.
- The comparison against the later bodies of `billing_state` (`5990`, `5998`): they are not in this branch. `running.test.ts` has to be run again when they are.
- The build of the indexes on a large database that is in use.
