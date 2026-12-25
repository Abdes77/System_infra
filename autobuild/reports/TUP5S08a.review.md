# TUP5S08a: review

Three problems found and repaired. The measures themselves are sound: each goes red, or gives no reading, for the fault it is there for, and none passes when it measured nothing.

## Found and changed

1. **Serious for TUP1 to TUP4, not yet reachable today (packages/server/src/personal/load.ts).** The step reads the settings and the user's row in one transaction, but it handed the parts the original context. `moduleSettingsFor` keeps the settings by context object, so a part that asks them read them again in a second transaction, on a second connection, while the first was held. That is what the comment of `loadOwn` rules out. A pool has 3 connections for a dedicated database: three starts at once could each hold one and wait for another until the 5 s limit. Before this step the settings were already known to that context. Now the parts get the context whose `db` is the open transaction. The parts of the product are empty, so nobody has met it. New case: `load: a part that asks the settings, or reads, waits for no second connection` (red before the repair: 7 statements instead of 0). `parts.ts` says it in one line of its comment.
2. **Medium (the same function).** The transaction was opened beside the read of the stop for all, which may take 4 s. While that read hangs, each start of the app would hold a connection of the tenant's pool, 10 at most. Now the stop is waited for first; it comes from memory except once in 5 s. New case: `load: while the stop is being read no connection of the workspace is held` (red before the repair).
3. **Small (tools/kpi/personal/shared.mjs).** The brief says a measure leaves no process, also when it fails. SIGTERM during `pnpm db:migrate` left three processes (`sh`, `tsx`, the migration) at work on the database the next measure makes anew. The processes now run in groups that are ended whole. Checked by hand with SIGTERM during the migration and during the API process: 0 left after 1 s, both times. There is no automatic test of it, because personal-measures.test.ts may start no process.

One existing assertion changed, in `load: fields, then pages, then the layout ...`: it said that a part gets the very context object (`toBe(ctx)`). It now says that every member but `db` is the very one of the request, in the same order, and that `db` is of the same tenant. The new case 1 holds what `db` must do.

Two lines `TUP5S08a (review)` in docs/DECISIONS.md. No frozen contract file and no path of the `protect` list was changed.

## Said, not changed

- The five lines of the builder's report are not those autobuild/kpi.json held when I began: a later run on the same sources had replaced them (KUP13 149 s, not 147; KUP7 11.3 ms, not 9.8). They match the first five rows in docs/KPI_LOG.md, and every verdict is the same. My repair changed the sources, so all five were measured again; the readings below are those of autobuild/kpi.json now.
- KUP8, a feature of one tenant: 29.75 s of 30. The API keeps the features for 30 s and the measure takes the longest wait on purpose. A slow machine could miss it.
- KUP7 does not see the missing final lock of `forgetPersonal`, as the builder says; forget.test.ts does.
- packages/records/test/owner/callers.test.ts: the new entry is right. `owner_id` in packages/db/src/personal.ts names only the column of `personal_page_shares`, and the scan for assignments is unchanged.
- The merge cb441ab8a: api.ts, shell.tsx, data/index.ts and the other hand-made resolutions keep both sides. `readMe` drops the configuration only while no owner is known; for another user or tenant `followOwner` empties the client in the same tick. Nothing to repair.

## Readings now (one run of all five with `--gate`, alone, exit 0, sources 6caffffbab613684)

KUP4: met. 2.1 ms more at p95 (15.1 ms off, 17.3 ms on, at most 3); statements with the features off 20 and 20, on 28 and 20 or 21. Earlier in this review: 1.6 ms.
KUP7: met. 14 of 14 kill points end as the undisturbed run; 2 runs, the longest 1.9 s, 9.3 ms a user (gate 17).
KUP8: met. The stop 4.5 s, a feature 29.75 s, the setting 0.03 s; the browser test 13 of 13.
KUP13: met. 18.3 s for 500 tenants, 183 s for 5,000 (at most 900); `interactive` p95 1.2 s, `automation` 1.3 s; `bulk` 17.3 s, over its 5 s, not in the verdict.
QUIET: met. p95 19.8 ms (at most 200).

For the chain session: the wait of other jobs on `bulk` behind the sweep was 17.3 s at p95 in this run (builder: 11.7 to 14.7 s), against the 5 s of KJ3.

## What was done

Ran: `cases tools/kpi/test/personal-measures.test.ts 'measure=10'` 16 passed; `node tools/kpi/personal.mjs --only KUP4,KUP7,KUP8,KUP13,QUIET --gate` exit 0; `readings` of the five pass; `pnpm test tools/kpi/test/personal.test.ts` 7 passed; `surface` passes; `pnpm test packages/server/test/personal` 173 passed (with packages/server/test/personal/load.test.ts, 23 cases); `pnpm test packages/records/test/owner` 252 passed; `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` ok; the full verify twice (below).
Planted: `pg_sleep(0.01)` in `loadPersonal`: KUP4 red, 12.7 ms more; the switch's cache at 30 s: KUP8 red, 29.5 s for all; a sweep that stamps a user before their part ran: KUP7 red, 12 of 20 kill points end otherwise; the final lock of `forgetPersonal` left out: KUP7 stays green, 2 cases of forget.test.ts red (`a write that waits on the lock stays whole`, `the lock is held from the start to its end`); `reader: 'tenant'` filtered after the page was read: QUIET gives no reading, exit 1; my own: a kill one commit too late: KUP7 gives no reading ("the kill after commit 1 is none"); a sweep that does not ask for its next run: KUP7 gives no reading (200 of 250 users) and 3 cases of sweep.test.ts red; the parts given the original context, and the transaction opened before the stop is known: the two new cases of load.test.ts red. All restored, `git diff --stat` as before each. A first form of the `pg_sleep` fault, joined to the user's row, stayed green because a user without a row never evaluates it; that was the fault's mistake, not the measure's.
Callers: `loadPersonal` is called by packages/server/src/procedures/config.ts alone, `loadOwn` by no product code yet (load.test.ts); `oneTransaction` is private to load.ts; `onDatabase` and `until` of shared.mjs by the measures of the folder; `serve` and `note` of child-io.ts by api-child.ts and sweep-child.ts; the `kup...Reading`, `quietReading` and `plainState` functions by their own measure and personal-measures.test.ts.
Read: tools/kpi/personal.mjs, every file of tools/kpi/personal/, tools/kpi/test/personal-measures.test.ts, load.ts, sweep.ts, forget.ts, switch.ts, makers.ts, caller.ts and parts.ts of packages/server/src/personal/, packages/server/src/settings-module/resolver.ts, packages/server/test/personal/sweep-support.ts, packages/server/test/support/statements.ts, and `git show --remerge-diff cb441ab8a -- apps packages`.

The first full verify ended `exit 1 in 2234 s`, 1 failed of 106,527 tests: `tools/db/rebuild-grown.test.ts`, `empties a grown database, and leaves one with a session in it` ("in use" instead of "rebuilt"). Neither the step nor this review touches that file or what it tests. The case closes its own session and asks at once whether the database is free, without a pause, so a session that ends a little late would give this answer; that is my reading of the code, not something I reproduced. Run alone three times: 21 of 21 passed each time. The second full verify, on the same source tree (2407912b9b4ad892), passed:

Verify: exit 0 in 2234 s
