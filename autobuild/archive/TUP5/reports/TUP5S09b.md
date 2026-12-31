STATUS: DONE

# TUP5S09b · Acceptance, second half: the documents

Added: a last section in docs/ARCHITECTURE.md (`## The personal layer`), docs/HOWTO.md (`## Add a part of the personal layer`) and docs/BUILD_REPORT.md (`## Final build, track TUP5`), and five `TUP5S09b` lines in docs/DECISIONS.md. No code, test or tool changed.

Deploy: the migrations 4700 (tenant) and 4701 (platform), both additive; no variable; no online step; the job `personal.sweep` starts by itself and finds nothing.

Settled details: (1) the three defaults of the spec have their DECISIONS lines (one policy by tenant and the wall by user in code; 30 days before what is lost is deleted; an admin never sees whether a colleague has a layer). (2) The 400 ids of `offFor`, no `MOVE_POLICIES` entry, the keys `keep_visible` and `off_for` and the 12 s a run already had lines and are not written again. (3) C47-6 stands in docs/OPEN_QUESTIONS.md (line 101) and only there: `grep -rn C47-6` finds nothing in docs/HUMAN_TODO.md; neither file is touched. (4) autobuild/FABLE_OWED.md has no row of this track (`grep -c "TUP5 "` gives 0).

For the chain session: names other tracks build on: `PersonalUser`, `ownRows`, `ownColumns`, `markPersonal` (`@erp/db`), `personalCaller`, `personalReader`, `PERSONAL_PARTS`, `PersonalPartEntry`, `personalBatch`, `loadOwn`, `PersonalRows` (packages/server/test/personal/rows/), `personalSchema`, `PERSONAL_LIMITS`, `hiddenFromTenant`, `forgetPersonal` and `forgetPersonalIn` (no caller yet).
For the chain session: the two screens of TUP5S10 are `/settings/personal` (client) and `/personal-switch` (admin); its sentence, word for word: "when TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)".
For the chain session: the `personal.*` keys are in no plan; staff switch them on per tenant once TUP1 is in. C47-6 is open; its default is that sharing is built and stays off.
For the chain session: numbers above their limits (TUP5S09a): K1 277 s, then 261 s run again alone, limit 240 s (complete, 0 leaks, no limit raised); in KUP13 other jobs on `bulk` wait 17.4 s at p95 against the 5 s of KJ3 (not in the verdict, TUP5-F1). K2 took 85 s of 100 (inside). The full verify took 5,889 s in TUP5S09a and 7,167 s in the review of TUP5S09.
For the chain session: KUP4 compares with 20 statements for `config.resolved` and `me.get` (`STATEMENTS_BEFORE`); TUP5S10a did not change it.
For the chain session: open findings: TUP5-F1 (the `bulk` wait), F2 (a test red once, cause not looked for), F6 (`gone_since` not cleared by a first write, TUP1's), F8 (a test of `main` red by chance, can turn a full verify red). F7 is repaired (TUP5S09c), F10 is repaired in `main`, F9 is repaired by TIMPS2's commit d4d0c906c, which this branch carries until it is in `main`. Also open from TUP5S09: finding 8 (a line of the staff's page without a case), 10 (a member's own values of a record a restore deletes again, TUP2's brief), 11 (T12I's replay hook calls `forgetPersonalIn`).
For the chain session: the export holds no `personal_users`, no hidden audit row and no event `personal.*`, and cuts a restore's row in SQL (`restoreCut`) as TypeScript cuts it for the log; a new counting member must be cut in both. A member's own fields in the full export (C47-4) are TUP2's to decide and build.
For the chain session: a tab that has not read `me` since another person signed in in another tab sends with that person's cookie, on this track's pages as on every page of `main`. `main`'s measures that sign members in without `NODE_ENV=test` (tools/kpi/limits-child.ts, feed-run.ts, billing-worker.ts) may meet the 429 TUP5S10a met (not checked). TUP1 shows a part only when `me.features` holds its key. A screen shared by link reads the published configuration only; TUP3 and TUP4 must attack the two together. `origin/main` was e7da8fba17 at TUP5S09a and is not merged.

## Done when

The outputs are those of the run after the documents were written.

1. `node autobuild/steps/tup5-checks.mjs docs` -> `tup5 docs: documents of TUP5`
2. `node autobuild/steps/tup5-checks.mjs numbers KUP3 KUP4 KUP7 KUP8 KUP13 QUIET K1 K2` -> `tup5 numbers: KUP3, KUP4, KUP7, KUP8, KUP13, QUIET, K1, K2 stand in docs/BUILD_REPORT.md as docs/KPI_LOG.md has them`
3. `node autobuild/steps/tup5-checks.mjs verified TUP5S09a --docs` -> `tup5 verified: full pnpm verify exited 0 in 5889 s on source tree 8257de8bddf52a50; 3 test file(s) or document(s) changed since, 8 test file(s) run here and green`
   `node tools/verify.mjs --only check` -> `selftest ok: 267 fixtures of 47 checks`, `verify: ok in 91.5 s`
4. `node autobuild/steps/tup5-checks.mjs reviewed --control TUP5S09` -> `tup5 reviewed: 1 step(s) reviewed by an agent that ran tests, planted faults and followed the callers`
5. `... lines TUP5S09b 'Deploy:' 'Settled details:' 'For the chain session:'` -> see the last section. `... surface` -> `tup5 surface: 240 path(s) changed by this track since 640ee88df or unlike main 79c123d8e: none it must not touch, nothing of main lost, nothing deleted outside autobuild/, no new environment read`

Deviations:
- The paragraph "A member's own layer in the export (part 47)" of docs/ARCHITECTURE.md is not edited, though TUP5S09 decided more: a changed line there would be refused by `surface`. The new section corrects it in a paragraph that names it.
- "K1 and K2 over their time limits as TUP5S09a names them": TUP5S09a has only K1 over; K2 is given as 85 of 100 s. (docs/acceptance/suites.json still holds a `kpi:k2` entry of 29 December that timed out; it is older than that reading.)
- docs/BUILD_REPORT.md does not say that the merges after ea1307453f were read: it says they are given to the review of this step.
- While writing, one shell command of mine waited on an empty `cat` and went to the background; I stopped that `cat` by its process id, the rest of the command then ran, and I removed the empty file /tmp/br.mjs it had made. Nothing of mine is running.

Skipped: none. No full `pnpm verify` (the brief's gate note: the run of TUP5S09a holds).

Rule 14: documents only; nothing searched or taken.

## Checks on this report

`node autobuild/steps/tup5-checks.mjs lines TUP5S09b 'Deploy:' 'Settled details:' 'For the chain session:'` -> `tup5 lines: 3 line(s) in the report of TUP5S09b`; `docs` and `surface` run again beside it, both ok.
