STATUS: DONE

# TINB3S11 · Acceptance run of the track

All readings were taken on 2026-12-18 on branch `claude/final-build-tinb3` (HEAD b0188780) and written to
`docs/KPI_LOG.md` (rows `TINB3S11`) and `autobuild/kpi.json` (by the measurements).

## Done when

1. **`pnpm verify` exits 0.** Run as the `verify` suite of item 1 (`docs/acceptance/suites.json`):
   `pass 829.7 s verify`; `Test Files 905 passed | 17 skipped (922)`, `Tests 32858 passed | 30 skipped`,
   `verify: ok in 829.4 s`. After that only documents changed; `pnpm check` was run again at the end: `check ok: ...`
   (exit 0).

2. **Item 1 command.** `K4_STEP=TINB3S11 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
   (background, 53 min):
   ```
   pass 829.7 s verify
   pass 2012.6 s test:e2e        (184 passed, 0 failed, 0 flaky)
   pass 16.7 s check:selftest
   pass 113.9 s kpi:k1
   pass 50 s kpi:k2
   pass 183.7 s kpi:k4
   fail 0.3 s frozen:reviewed
   pass 0 s e2e-gate:reviewed
   ```
   `frozen:reviewed` failed only because the clone was shallow: `docs/DECISIONS.md line 1281: no merge commit
   holds docs/contracts/tenancy.md at cfde13c4… and accef570…` (a record line of `main`, not of this track;
   `git diff --stat origin/main -- docs/contracts packages/*/test/contract` is empty). History was deepened with
   `git fetch --unshallow --refmap= --no-tags origin refs/heads/claude/final-build-tinb3` (objects only, no ref
   moved), then `node tools/checks/frozen.mjs --reviewed` → `frozen ok: 52 frozen files match the manifest and
   are reviewed` (exit 0), and `pnpm accept:run --only frozen:reviewed,e2e-gate:reviewed --strict` →
   `pass frozen:reviewed`, `pass e2e-gate:reviewed` (exit 0). The 52-minute command was not run a second time
   whole: its other six suites passed and only those two were repeated (rule 7, narrowest part).
   - **K1**: `0 leaks (1533 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 137 of 137;
     tenant jobs covered 33 of 33)`. `main` (`origin/main:autobuild/kpi.json`): 65 tables, 131 procedures, 32 jobs →
     exactly 1 table (`inbox_ai_turns`), 6 procedures, 1 job (`inbox.reply`) more. Target met.
   - **K2**: `100% (12159 of 12159 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow
     principal matrix 988, matrix folder 4544))`; the K2 command lists `packages/permissions/test/matrix/part-36.test.ts`.
     `main`: 12134 (folder 4519). Target met.
   - **K4**: `0 failed of 5104 requests (60/s over 85 s; latency p50 63 ms, p95 2444 ms); old browser session kept
     working; jobs 1531 events, 0 lost, 0 run twice; online steps 0300 190 rows, 0301 258 rows; target met`. The
     rehearsal database is rebuilt with every migration of this tree, `3620_inbox_ai.sql` and
     `3621_inbox_ai_turns.sql` included. Target met.

3. **Item 2 command.** `K3_STEP=TINB3S11 K5_STEP=TINB3S11 K6_STEP=TINB3S11 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`
   → exit 0 (`EXIT 0`); first run: `kpi:k3 fail 600.1 s (timedOut)` while building the 2,000,000-record data set in
   a fresh `erp_perf` (recorded as "not measured", never a reading), `pass kpi:k5`, `pass kpi:k6`, `pass kpi:k7`.
   `K3_STEP=TINB3S11 pnpm accept:run --only kpi:k3` on the built data set → `pass 28.1 s kpi:k3`; one more
   `pnpm kpi:k3` to check the spread.
   | KPI | This branch | main | Verdict |
   | --- | --- | --- | --- |
   | K3 | list p95 39.7 ms / 40.3 ms, grouped total 545.3 / 537.2 ms, index ready 3 of 3 | 31.6 ms, 443.8 ms (2026-12-12) | at target (300 / 1000 ms); not worse in code: the track changes no list or query path (`packages/records/src` only adds `mayWrite`); the gap is this machine against a reading of another day |
   | K5 | signup 5.36 s, provisioning 0.86 s | 3.37 s, 0.68 s | at target (60 s / 5 s); no signup path changed |
   | K6 | nav p95 47.9 ms, shell 298.86 kB | 57 ms, 297.79 kB | at target (150 ms / 350 kB); nav better, shell +1.07 kB |
   | K7 | 68 of 68 | 68 of 68 | equal |

4. **Item 3, track KPIs.**
   - KINB7: `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/takeover.test.ts --silent=false` → `KINB7 seed
     20261217 races 200, AI after member 0`; `Tests 13 passed (13)`. Target 0: met.
     (`--silent=false` only shows the test's printed line; the run is the same.)
   - KINB8: `pnpm test packages/server/test/inbox/ai/guard.test.ts --silent=false` → `KINB8 blocked 21/21, allowed
     blocked 0/30`; `Tests 76 passed (76)`. Met.
   - KINB9: `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/kpi.test.ts --silent=false` → `KINB9 p95 6362 ms
     (200 conversations; missing 0, double 0)`; `Tests 1 passed (1)`. Target 8 s: met.
   - `git diff --stat origin/main -- e2e` → prints nothing.

5. **Frozen, findings.** `node tools/checks/frozen.mjs --reviewed` → `frozen ok: 52 frozen files match the
   manifest and are reviewed` (exit 0, after deepening history, see 2). `node tools/checks/findings.mjs --schema`
   → `findings ok: …` (exit 0). The track's only finding, F-29 (TINB3S10), is `medium` and has `closedBy`;
   none open at high.

6. **Reviews.** `wc -c autobuild/reports/TINB3S{01,06,07,08,09,10}.review.md` → 5679, 6335, 6822, 4928, 5209,
   4736 bytes. `autobuild/FABLE_OWED.md` already has `| TINB3 | TINB3S01 |`, `S06`, `S07`, `S08`, `S09`, `S10`
   rows (lines 115–121); none added.

7. **Verify time.** 829.7 s (test 829.2 s) against the plan's 900 s: under. Slowest new test files (from
   `.tmp/verify/vitest.json`): `packages/server/test/inbox/ai/takeover.test.ts` 21.2 s, `inbox/ai/reply.test.ts`
   17.5 s, `inbox/ai/kpi.test.ts` 10.9 s, `procedures/inbox-ai.test.ts` 6.3 s, `inbox/ai/injection.test.ts` 6.2 s.

## Requirements

- QINB.40 Tables: `packages/db/test/inbox-ai-tables.test.ts`, `packages/db/test/tenant-tables.test.ts`, K1 (66 of 66 tables).
- QINB.41 Keys, settings, catalog: `packages/server/test/inbox/ai/settings.test.ts`.
- QINB.42 Model seam: `packages/server/test/inbox/ai/model.test.ts`.
- QINB.43 Prompt: `packages/server/test/inbox/ai/prompt/{render,playbook-block,prompt-versions,situation}.test.ts`.
- QINB.44 Tools: `packages/server/test/inbox/ai/tools.test.ts`.
- QINB.45 Guard and hours: `packages/server/test/inbox/ai/guard.test.ts` (KINB8), `hours.test.ts`.
- QINB.46 Reply job: `packages/server/test/inbox/ai/reply.test.ts`, `kpi.test.ts` (KINB9), `packages/server/test/isolation-jobs/inbox.ts`.
- QINB.47 Takeover: `packages/server/test/inbox/ai/takeover.test.ts` (KINB7).
- QINB.48 Opt-out: `packages/server/test/inbox/ai/opt-out.test.ts`.
- QINB.49 Drafts: `packages/server/test/procedures/inbox-ai.test.ts`, `packages/records/test/may-write.test.ts`.
- QINB.50 Procedures: `packages/server/test/procedures/inbox-ai.test.ts`, `packages/server/test/isolation-inputs/inbox.ts`, K1 (137 of 137).
- QINB.51 Isolation, injection, permissions: `packages/server/test/inbox/ai/injection.test.ts`, `packages/server/test/isolation/inbox.test.ts`, `packages/permissions/test/matrix/part-36.test.ts` (K2).
- QINB.52 No screen, no browser test; ported, recorded: `git diff --stat origin/main -- e2e` empty; TINB3 rows in `THIRD_PARTY.md`; screens listed in `autobuild/SPEC.md` "Screens for later" (their `autobuild/UI_DEFERRED.md` rows are TINB3S12's documents step).
- QINB.53 Replies in the lead's context: `packages/server/test/inbox/ai/reply.test.ts`, `takeover.test.ts`.

## Rule 14 / 15

Nothing generic was built in this step (measurements only), so nothing was searched or ported.

Deviations:
- The shallow clone made `frozen:reviewed` fail on a record line of `main`. I deepened the git history (fetch
  objects only, `--refmap=` so no ref moved) and ran the two review checks again through `accept:run`. Recorded in
  `docs/DECISIONS.md`. The orchestrator's checks need a clone that is not shallow for `frozen.mjs --reviewed`.
- The first K3 run timed out at 600 s while it built the data set. It was recorded as not measured and run
  again on the built data set.
- K3 and K5 read a little slower than `main`'s readings from other days. Both are well inside target, and the
  track touches no code those KPIs measure. Main was not measured side by side on this machine.
- `UI_DEFERRED.md` rows for TINB3 are not written here because that is the documents step (TINB3S12). The two
  rows are in `autobuild/SPEC.md` "Screens for later".

Skipped: none (no live check in this step).
