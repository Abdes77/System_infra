STATUS: DONE

# TKNW2S09 · Acceptance run of the track

All suites pass and every KPI reading of the track is at target. No code, test, migration, limit or frozen file was changed.

Verify: exit 0 in 1529 s

## Done when

1. Cheap checks (item 2), all pass:
   - `git rev-parse --is-shallow-repository` prints `false` (fetched); merge base with `origin/main` is `6befe96fab74`.
   - `git diff --stat origin/main...HEAD -- e2e` and `git status --porcelain e2e`: empty.
   - `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`, exit 0.
   - `node tools/checks/findings.mjs --schema`: `findings ok`, exit 0. The track's findings F-3710, F-3711, F-3712 are medium and closed; none open at high.
   - `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: empty.
   - Reviews present and not empty: `autobuild/reports/TKNW2S01`, `S02`, `S06`, `S07`, `S08` `.review.md`, and `autobuild/reports/TKNW2-fable.review.md` (8,219 bytes).
2. KK4, KK5 (item 3):
   - `pnpm test packages/server/test/inbox/ai/knowledge.test.ts`: 15 of 15 passed, `KK4 reach 24 of 24 (system text 9, tool result 15)`.
   - `pnpm test packages/server-admin/test/playbooks.test.ts`: 24 of 24 passed, `KK5 documents 3 of 3 pass; money figures outside price norms 0`.
3. Item 4: `K4_STEP=TKNW2S09 pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`: EXIT 0, all seven `pass` (test:e2e 2060.4 s, selftest 41.6 s, k1 239.6 s, k2 66.2 s, k4 199.2 s).
   One full `pnpm verify`, alone and last, by `autobuild/steps/tknw2-gate.md`: the line above (first run, exit 0).
4. Item 5: `kpi:k3`, `kpi:k5`, `kpi:k6`, `kpi:k7` are all `pass`. In the first run `kpi:k3` was `fail` (stopped at 600 s while still preparing `erp_perf` on this container, no reading), k5, k6, k7 `pass`. I finished the data set with `pnpm kpi:k3` (list p95 56.2 ms, total 829.7 ms) and ran `accept:run --only kpi:k3` again: `pass`, 31.4 s. No limit changed.

## Readings (rows in `docs/KPI_LOG.md`)

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks of 2548 cases; tables 97/97 (`knowledge_playbook_overrides` among them), procedures 228/228 (the three `knowledge.playbook.*` among them), jobs 49/49 | 0 leaks, all covered | met |
| K2 | 13003 of 13003 | 100 % | met |
| K3 | list p95 60.5 ms, grouped 819 ms, index ready 3/3 (first reading 56.2 / 829.7 ms) | 300 / 1000 ms | met |
| K4 | 0 failed of 5105; 1531 jobs, 0 lost, 0 twice; `3710`, `3711` applied under load; p50 658 ms, p95 4845 ms | 0 failed of >= 5000 | met |
| K5 | signup 6.75 s, provisioning 1.45 s | 60 s / 5 s | met |
| K6 | navigation p95 103.8 ms, shell 319.76 kB gzip (recent `main` rows: 82 to 100 ms, 319.67 to 319.71 kB) | 150 ms / 350 kB | met |
| K7 | 69 of 69 | 100 % | met |
| TKNW2-KK4 | 24 of 24 (100 %) | >= 90 % | met |
| TKNW2-KK5 | 3 of 3 documents, 0 money figures outside price norms | all pass, 0 | met |
| Browser suite | 190 passed, 0 failed, 0 flaky, 2060.4 s; 0 new tests | 0 new | met |

K6 was compared with `main`'s recorded rows, not with `main` run again on this machine; navigation time varies with the machine, and this track adds no UI.

The K1 coverage of the platform table and its function is `client-functions.test.ts` and `TKNW2 attack 8`; the generation is the staff worker's runner, not a job.

## Requirements

- Q37.20: `packages/server/test/knowledge/look-up.test.ts`, `packages/server/test/inbox/ai/knowledge.test.ts`.
- Q37.21: `packages/db/test/knowledge-playbook-tables.test.ts`.
- Q37.22: `packages/knowledge/test/playbooks/` (`document`, `diff`, `sources`, `starter`, `overrides`, `placeholders` `.test.ts`).
- Q37.23: `packages/server-admin/test/playbooks.test.ts`, `packages/server-admin/test/playbooks/procedures.test.ts`, `work.test.ts`, `failure-cause.test.ts`.
- Q37.24: `packages/server/test/procedures/knowledge-playbook.test.ts`, `packages/server/test/knowledge/playbooks.test.ts`.
- Q37.25: `packages/server/test/isolation/knowledge-playbooks.test.ts` (TKNW2 attacks 1 to 13).
- Q37.26: the empty `e2e` diff above (no screen, no browser test); ported files have their rows in `THIRD_PARTY.md`, checked by `pnpm check` inside verify (`check:licences`).

## Notes

- `autobuild/FINDINGS.md`: TKNW2-09-1 (`test:e2e` at 98 % of its limit), TKNW2-09-2 (`kpi:k3` does not fit 600 s on a container without its data set; the gate on this container now has it).
- `docs/DECISIONS.md`: two TKNW2S09 lines.
- No UI was built or deferred by this step; no code searched or copied.

Deviations: `kpi:k3` was run a second time, with a `pnpm kpi:k3` in between, for the reason in Done when 4.

Skipped: none by this step. The live playbook research check of `docs/HUMAN_TODO.md` item 9.TKNW2-1 (from TKNW2S05b) still waits for a key.
