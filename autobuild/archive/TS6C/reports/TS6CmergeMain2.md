STATUS: DONE

# TS6C: second merge of main (3dc414200, 849 commits) into claude/final-build-ts6c (eafb6dfbf)

The merge stands in the working tree, resolved and staged, not committed. No migration, test or check was weakened.
Migrations 3020 to 3023 are unchanged; main brought no file in 302x. The local databases (all but `erp_perf`) were rebuilt first.

## The 6 conflicts

| File | Settled |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FINDINGS.md` | Main's lines first, then ours; 0 removed lines against main (97, 8 and 5 added). |
| `packages/db/test/client-role.extras.json` | Main's list unchanged, then our three functions. |
| `tools/contract-frozen.json` | Main's, then `pnpm contract:record`; the merge line is the last line of `docs/DECISIONS.md`. |
| `packages/server/src/auth/after-answer.ts` | Below. |

`autobuild/kpi.json` and `docs/acceptance/suites.json` are main's. `pnpm install`, `pnpm api:openapi` and the security line of `docs/BUILD_REPORT.md` changed nothing against git's merge.

**`after-answer.ts` (sign-in).** The file is main's, whole: the password mail begins only after the answer was sent (`bindAnswer`, `answering`, `afterAnswerDone`), and a stopping server waits for it.
Three things differ from main: its type `RequestContext` and constant `VERCEL_CONTEXT` are gone, `keepAlive` is imported from `@erp/db`, and the last two lines of `afterAnswer` are `keepAlive(done)`; one comment names it.
`keepAlive` (`packages/db/src/keep-alive.ts`) does the same lookup and hands over the same promise at the same moment, while the request is open. No second copy is left in `packages/*/src` or `apps`.
Nothing of this track's old version of the function is left. `shutdown.ts`, `instance.ts`, `app.ts`, `apps/client/server/index.ts` and main's tests are untouched; `after-answer.test.ts` and `signin-reset-timing.test.ts` pass as main wrote them.

## Hidden conflicts

1. **The new drain pass over `webhooks` and sleeping** (a real fault, repaired). Main's cron route now makes two passes of kind `worker`, each over a part of the client queues (T09ES01b). Before a sleep, each asked a dedicated database only for the work of its own queues, but the note it writes stops both. A webhook waiting for its next try, or a workflow, could have been held back until the next write or for up to an hour. Only with sleeping switched on, which it is for nobody.
   `askNextWork` in `packages/jobs/src/lane.ts` now asks for all client queues and `dead`, for lanes and passes alike. Two new cases `sleep-drain-queues:` in `packages/jobs/test/sleep-others.test.ts`, seen red before the repair.
2. **An old merge line of ours**, as last time. Main's line 8327 of `docs/DECISIONS.md` already uses hash 3551e7cf... as a parent. Our line 9697 became a change record; its review is `autobuild/reports/TS6CmergeMain.review.md`, which reviewed that file.
3. **The seventh queue in our tests.** The two cases of `sleep.test.ts` that start the product's worker, and `dispatch-one-tenant:` in `dispatch.test.ts`, name `webhooks` now too.
4. **K1 runs the files of one worker in one process** (new `tools/kpi/k1.vitest.config.ts`). `registry-worker.test.ts` passes that way (9 cases, 5 s); the whole folder was run once, below.

**Main's new schedules:** none gets `mayWait`. `schedule.calendars.sync` runs every 5 minutes and looks outside, so a workspace with `schedule.calendars` keeps its database awake, as `inbox.email.poll` does. `api_keys.audit` (feature `api.keys`) is hourly; `sso.domains.recheck`, `webhooks.cleanup` and `assistant.files.sweep` run once a day.

**New callers on main:** the playbook runner of the staff worker (every 30 s) reads the platform only. No new tool, cron route or tick opens every registry database.
**Seen, not changed:** a webhook job starts only with 11 s of the pass left, so without a worker each minute's pass reaches only the first few databases of a long list. `firstDatabase` moves the start each minute.
**`tools/regions/set.mjs`** does not exist on this tree (only in the design and the TS7B spec), so nothing there names TS6C.
**GitHub's workflow** and its reviewed copy are main's; this track does not touch them, and check `ci-workflow` passes.

## Checks

| Check | Result |
| --- | --- |
| Databases rebuilt; `db:setup`; `db:migrate` default, `test`, `split`, `multi` | exit 0 |
| `verify.mjs --only typecheck`, `lint`, `check` | exit 0 each, run on the final code |
| `pnpm test` over the ten paths of the task | 9,901 passed, 11 skipped, 0 failed (before the test edits of point 3; those files passed again in the two rows below) |
| `ts6c-checks.mjs cases` for all 14 steps, TS6CS01 to TS6CS13 | ok each |
| The 34 test files this track adds or changes, in split mode | 454 passed |
| The K1 folder with K1's own configuration | 3,384 cases, 0 failed, 289 s |
| `frozen.mjs` | ok, 53 files |
| `frozen.mjs --reviewed` | red until the merge is committed: it looks for merges in `HEAD`, and only "no merge commit holds" lines are left. **Run it again right after the commit.** |

No failure was left to blame on main, so no worktree was made. Not run: full `pnpm verify`, whole `test:split`, browser suite, `kpi:*`.

## For the independent reviewer

- `packages/server/src/auth/after-answer.ts` against main (`git diff <main> -- <file>`): is the lookup the only change?
- `packages/jobs/src/lane.ts`, `askNextWork` and `CLIENT_QUEUES`: is a longer list of queues ever a reason to sleep, and is the staff side still asked for its own queue only?
- `docs/contracts/tenancy.md`, the only frozen file that differs from main: §1.7 one sentence, §3 three rows, the text already reviewed.
- `docs/DECISIONS.md`: line 9697 (merge line made a change record) and the four lines of this merge at the end.
- `client-role.extras.json`, and the three functions in `client-functions.test.ts` and `isolation-inputs/platform-api.ts` beside main's six.

## Corrections for TS6CS14a

- None to the task: main did not change `tools/kpi/jobs.mjs`. Its test is `tools/kpi/test/jobs.test.ts`.

## Corrections for TS6CS14b

- **Sums of `tools/accept/suites.json` now: core 12,600 s of 12,600, with extras 16,120 s of 16,200.** The brief's figures hold.
- **K1 command.** The one in `TS6C-common.md` section 1 is no longer how K1 runs. Use `ERP_CONTRACT=1 pnpm exec vitest run --config tools/kpi/k1.vitest.config.ts --reporter=json --outputFile=.tmp/k1-<step>.json`. `pnpm kpi:k1` now also prints each failed case (`K1 failed case: ...`), so a miss in the strict run is named there.
- **K1 time.** 289 s here on 4 CPUs, not about 191 s: main's limit of 240 s would stop it on this machine (finding T09E-F3 says the same). 1.5 times is about 434 s, for `kpi:k1` (240 now), `S097:kpi:k1` and `S099:kpi:k1` (220 now). Measure it again with the command itself.
- **Room needed:** about 314 s core (194 for K1, 120 for the three suites) and 742 s in all, less the 80 s that are free.
- **Old limits that changed on main:** `kpi:fleet` is 100 (not 130), `kpi:ai` 60 (not 120). The rest of the list is unchanged. With the first run's figures the list gives core about 475 s: `rehearse:split` 150, `kpi:jobs` 100, `kpi:fleet` 10, `kpi:ai` 20, `signin:takeover` 35, the other three `signin:` 50 each (75 to 25).
- **In all, that is not enough** (475 of 662): lower extras as the first run did. Its limits: S093 puck 40, S095 csv 50, S096 ai 80, S099 search 40, S099 contract 40, which give 290 s against 120, 60, 120, 120 and 120 now.
- **The `TS6CS14:` line in `docs/DECISIONS.md`** tells limits that are not in the file; the new line must say that it replaces it.
- **`Before (main):`** the commit is 3dc414200 (`ts6c-checks.mjs base` prints it only after the commit). Values: K1 0, K2 100, K3 57.2 ms, K4 0, K5 7.86 s, K6 102.9 ms and 331.26 KB, K7 100. Not those of 4258035c0.
- **Item 1:** suite `sleep` now holds two more cases; measure it, do not reuse 25.3 s.
- **`Deploy:`** the platform migrations are still 3020 to 3023.

## Corrections for TS6CS15

- **Places now:** `docs/ARCHITECTURE.md` 20.7 (line 4631), 20.8 (4664), table of narrow functions (352), "ended with 5 s" (850); `docs/HOWTO.md` "Until TS6C the worker reaches only" (2041); `docs/RUNBOOK.md` "Rotate DATABASE_SECRET_KEYS" (2543).
- **Which feature keeps a database awake:** `inbox.email.poll` and `schedule.calendars` (every 5 minutes).
- **What still wakes one:** six schedules of main once a day, not three (add `sso.domains.recheck`, `webhooks.cleanup`, `assistant.files.sweep`), and `api_keys.audit` hourly where the feature `api.keys` is on.
- **Add to the sleep rule:** the client side asks for the work of all its queues, whichever the lane or pass serves, because the cron route makes two passes (`webhooks` has its own); and without a worker a long list of databases gets its webhooks in turns.
- **Client queues are five now**, with `webhooks`.
- `tools/regions/set.mjs` is not in this branch, so the line for TS7B stays as the brief says.
- `Independent review:` of this merge counts for the `Fable owed:` line too, beside the two reports the brief names.
