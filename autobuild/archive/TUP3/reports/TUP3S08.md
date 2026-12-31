STATUS: DONE

The documents say what is built, every reading is taken and met, and the browser suite passed whole (284 tests). No product file, test or check was changed. GitHub's run was read afterwards by the session that started this step: every job green (the line `Verify:`).

Verify: GitHub run 53035453242, head 6439b8963fb743c2bedbc1695fc16a0f1afde973, every job green

Browser suite: exit 0

Done when: `pnpm verify` and `pnpm test:e2e`: the two lines above. `pnpm accept:run --only test:e2e --strict`, detached and first, ended `pass 2239.9 s test:e2e`, `E2E-END exit 0 in 2241 s`; docs/acceptance/suites.json has 284 passed, 0 failed, 0 flaky, 0 skipped. Taken on HEAD 6439b8963fb743c2bedbc1695fc16a0f1afde973 with documents only on top.
Done when: docs/KPI_LOG.md has a met reading of TUP3S08 for each: `pnpm kpi:k1 --gate` exit 0 (`0 leaks (4933 cases, 0 failed; tenant tables covered 165 of 165; tenant procedures covered 365 of 365; tenant jobs covered 83 of 83)`, 348 s); `pnpm kpi:k2 --gate` exit 0 (`100% (26275 of 26275 matrix cases pass, 0 fail)`, 117 s); `node tools/kpi/personal.mjs --only KUP10 --gate` exit 0 (0 leaks, 0 hidden sorts, 0 missing, 0 failures; p95 28.9 ms and 33.1 ms, at most 150); `K4_STEP=TUP3S08 pnpm kpi:k4 --gate` exit 0 (`0 failed of 5403`, 4730_personal_pages.sql applied under load); `K6_STEP=TUP3S08 pnpm kpi:k6 --gate` exit 0 (`navigation p95 107.1 ms; shell 342.31 kB gzip`).
Done when: `node tools/checks/frozen.mjs --reviewed` gave `frozen ok: 54 frozen files match the manifest and are reviewed`; `node tools/checks/e2e-gate.mjs --reviewed` gave `e2e-gate ok: 0 recorded exceptions are reviewed`; `node tools/accept/run.mjs --floor` gave `accept: floor ok`, after `--floor --raise` raised `test:e2e` 269 -> 284 and `test:a11y` 67 -> 78.
Done when: docs/ARCHITECTURE.md (section "Own pages", the table's row, both paragraphs about the archive, the sentences of the personal layer's section that were no longer true), docs/HOWTO.md, docs/THREAT_MODEL.md (rows PL-6 to PL-10 and one remaining point), docs/BUILD_REPORT.md ("Final build, track TUP3") and three lines in docs/DECISIONS.md are there. Then `node tools/verify.mjs --only typecheck` gave `verify: ok in 12.0 s`, `--only lint` `verify: ok in 23.1 s`, `--only check` `verify: ok in 129.9 s`.
Done when: `K1 seconds:`, `K3, K5, K7:`, `Frozen files:`, `Deleted files:`, `Deploy:` and `For the chain session:` stand in this report.

K1 seconds: 348 of 240. This is the whole command with its preparation; the time of the suite alone is not printed. Complete, no leak, missed on time; no limit raised. K2's command took 117 s of its 100 s the same way: complete, met, missed on time (found by the review).
K3, K5, K7: not read. The track changed no list, total, sign-up or job of theirs.
Frozen files: no frozen clause changed by the track (no file of docs/contracts or `*/test/contract`); both reviewed checks pass, the history is whole (`git rev-parse --is-shallow-repository` gave `false`).
Deleted files: none
Deploy: migration 4730_personal_pages (additive); no new variable, no start-up check, no job; personal.pages starts off

Rule 14: nothing to search; documents and readings only. No package added, no file copied.

Deviations: (1) no local whole run was started and the builder read no GitHub run; the session that started this step wrote the line `Verify:` and corrected this report after the review. (2) `test:a11y` was also run, `pnpm accept:run --only test:a11y --strict`, `pass 442.9 s`, 78 passed: `--floor` failed on it as `main` does (64 recorded against a floor of 67 on origin/main too). It ran alone, after the browser suite and before the readings.

Skipped: none.

For the chain session: (TUP3S07, 1) C47-7 waits for the owner; built is the default, own pages are not in the company's download. TUP2's `personalData.export` is the other way to give a person their pages: the functions of `packages/server/src/personal/pages.ts` take a `PersonalUser` alone, and the maker `exportUser` is there for it.
For the chain session: (TUP3S07, 2) neither TUP1 nor TUP2 is in `main`. The second to land joins: the menu (`withOwnPages` is not called for a menu `applyPersonalNav` draws, own entries keep `/my/<id>`, a hidden page stays hidden); the group `personal`, which this branch writes in `contract/index.ts` and `procedures/index.ts` and TUP1's branch in `personal/index.ts` of both; `assistant/rules/personal.ts` and `test/isolation-inputs/personal.ts`, which both branches have.
For the chain session: (TUP3S07, 3) for TAS11 and TUP4: `personal.pages.create`, `update`, `remove`, `get`, `list`; the 31st page is `VALIDATION` with `{ path: 'pages', code: 'too_many' }`; other codes are `title` `required` and `too_long`, `root` `too_large` and those of `screens.share`, `commandId` `invalid_format`, and `CONFLICT` with `{ reason: 'version' }`.
For the chain session: (TUP3S07, 4) TUP5-F6 is real and reaches own pages: a member who leaves, comes back and leaves again before a sweep ran loses their pages sooner than 30 days after the second leaving. It is TUP1's.
For the chain session: (TUP3S07, 5) read, not tested: the company's archive holds `ai_messages` and `ai_proposals`. Once the assistant can store a proposal for `personal.pages.*`, its title and tree would be in the archive, against the default of C47-7. This belongs to the track that lets the assistant run these procedures.
For the chain session: (review finding 1, low) after a restore a member can read from their own page's version an upper bound of how often somebody saved. Belongs to whoever next changes the restore; decide before own fields (TUP2) get a version.
For the chain session: (review finding 2, low) the user in the query key of `/my/<id>` is a second guard that no test can tell apart through the app.
For the chain session: (review finding 3, low, not this track's) `changes.since` gives a colleague who polls a new cursor with empty lists after a change they are not shown. It belongs to the change feed.
For the chain session: TUP1 took the two `change_log` lines of `packages/server-admin/src/lifecycle/export.ts` as they are, so whoever lands second meets a small conflict in one comment there.
For the chain session: `isSeen` in `packages/runtime/src/personal/usePersonal.ts` (TUP1) must know own pages once they are drawn in the menu: whoever lands second does it, with a test.
For the chain session: `main` records `test:a11y` below its own floor; this branch's docs/acceptance/suites.json and floor of 78 repair that when it lands, and a second branch that does the same will conflict there. The row TUP3 of autobuild/UI_DEFERRED.md has no false sentence.
