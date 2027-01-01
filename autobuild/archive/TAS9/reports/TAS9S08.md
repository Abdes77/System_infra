STATUS: DONE

# TAS9S08 Acceptance

Taken on commit `fd5ba7cde`. No code, test, check or time limit was changed.

Verify: exit 0 in 1650 s
KTAS9A: 100 % of 578 hostile files (434 pictures, 144 texts and tables) end as a code or a valid copy; slowest 1104 ms (target 2 s); memory 59 MB pictures, 85.5 MB texts (target 128 MB); target met
KTAS9B: 0 of 40 photos keep place, device or thumbnail; target met
KTAS9C: p95 35.9 ms for a 1.5 MB photo and 40.3 ms for a 1 MB text, without the scan (target 300 ms); target met
K1: 0 leaks, 2527 cases, 0 failed; tables 97 of 97, procedures 228 of 228, jobs 50 of 50; 230.9 s of 240 (second run; the first was stopped at 240 s); target met
K2: 100 %, 13003 of 13003 matrix cases, 97.1 s; target met
K4: 0 failed of 5109 requests; old session kept working; jobs 1534 events, 0 lost, 0 run twice; latency p50 1554 ms, p95 5435 ms; 252.7 s; target met

## Red runs, each run once more alone

- Full verify, first run: exit 1 after 1812 s. 1,584 test files passed and 1 failed suite: `tools/kpi/test/kpi.test.ts > runSuite`, `HookTimeoutError: Hook timed out in 10000ms` (the `beforeAll` at line 228, which starts a nested Vitest run). 62,450 tests passed. The second run: 1,585 files passed, 26 skipped, 62,454 tests passed, exit 0 in 1650 s. The file is not part of this track. It can fail again on a loaded machine, so GitHub's `verify` is worth watching.
- `kpi:k1`, first run (fresh test database): stopped at the 240 s limit, result fail, no reading. Second run (database recreated again, machine idle): pass, 230.9 s. The margin is 9 s, so K1 can run over the limit again.

## Done when

- Both logs end with `VERIFY-END exit 0`:
  - `.tmp/tas9/verify-TAS9S08.log`: `VERIFY-END exit 0 in 1650 s`.
  - `.tmp/tas9/accept-TAS9S08.log` (`--only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k2,kpi:k4 --strict`): all `pass`, `VERIFY-END exit 0 in 2504 s`. test:e2e 2106.5 s with 191 passed, 0 failed, 0 flaky, 0 skipped; check:selftest 45.7 s; frozen:reviewed 1.5 s; e2e-gate:reviewed 0 s.
  - `.tmp/tas9/accept-k1-TAS9S08.log` (`--only kpi:k1 --strict`): `pass 230.9 s kpi:k1`, `VERIFY-END exit 0 in 231 s`.
- `node tools/accept/run.mjs --floor --raise`: `raised test:e2e: 190 -> 191`, `floor ok`. `--floor` alone: `accept: floor ok`, exit 0.
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`: `validate: autobuild/kpi.json ok`, exit 0.
- `ASSISTANT_FILES_KPI=1 pnpm test packages/server/test/assistant-files`: `Test Files 8 passed (8)`, `Tests 119 passed (119)`. The `KTAS9C` lines were printed with `--reporter=verbose` added in a second run.
- Rows for K4 (written by its command), KTAS9A, KTAS9B, KTAS9C, K1 and K2 are in `docs/KPI_LOG.md`.
- `node tools/verify.mjs --only lint`: ok. `--only check`: ok, all checks and 203 selftest fixtures.
- No server or test process is left running. `git status` shows `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `tools/accept/suites.json` and `autobuild/kpi.json`, plus this report. `autobuild/PLAN_REVIEW.md`, `autobuild/plan.json` and `autobuild/state.json` were already modified when the step started and were not touched.

## Q46.160 to Q46.167

- Q46.160 table and key: `packages/db/test/assistant-files-table.test.ts` (checks, keys, tenant isolation of `tenant.assistant_files`) and the "feature keys" case of `packages/api-contract/test/contract.test.ts` (`assistant.files`); `packages/config/src/features.ts` describes the key as off unless granted.
- Q46.161 procedures: `packages/server/test/assistant-files/procedures.test.ts` ("a file from its upload to its removal", "whose file", "who", "the limit"); the job in `sweep-job.test.ts`.
- Q46.162 readers: `readers.test.ts` ("the built-in readers", "the codes": no reader is `kind_not_readable`, a second reader throws, 8 seconds) and `procedures.test.ts` "reading" (outside any transaction, two `get` store one reading).
- Q46.163 pictures: `pictures.test.ts` ("what a copy is", "hostile pictures", "photos with things that must not leave").
- Q46.164 text and CSV: `text.test.ts`, `table.test.ts` and `readers.test.ts` "the limits, for every reader".
- Q46.165 for the model: `for-model.test.ts` ("who gets which file", "lines", "the way out of the block", "attachmentForModel keeps nothing").
- Q46.166 browser side: `packages/runtime/test/assistant/files.test.ts` and `e2e/assistant-files.spec.ts` ("a photo is sent upright, small and without its marks, by code loaded on demand").
- Q46.167 nothing leaks: `attacks.test.ts` "TAS9 attack 8" (with attack 4 for the uploader who loses the right) and attack 1 to 9 around it.

Deviations:
- K1 ran first and alone on a fresh test database and the other six suites in a second `accept:run`, as the brief's K1 section says.
- The suite prints no slowest time, only asserts under 2 s per file. The 1104 ms of KTAS9A comes from a scratch script, `.tmp/tas9/slowest.ts` (not in the tree), timing `cutPicture` and `readContent` over the same `hostilePictures()` and `hostileDocuments()` sets (slowest: "short rows (text/csv, true)").
- The `verify` entry in `docs/acceptance/suites.json` is still the old `fail` of 21 December: verify ran outside `accept:run`, as the brief says, so nothing rewrote it.

Skipped: none.
