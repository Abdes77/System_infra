STATUS: DONE

# TVSPS03 · `pnpm verify` runs its phases in parallel, can run one phase alone and writes the vitest report; the licence check by cause

Verify run 1: 990.0 s (arrangement chosen: the tests beside one lane typecheck → lint → check; exit 0; `.tmp/tvsp/s03-verify-1.log`)
Verify run 2: 996.8 s (measurement arrangement: all four at once; exit 0; `.tmp/tvsp/s03-verify-2.log`)
Verify run 3: 963.7 s (arrangement chosen, final code; exit 0; `.tmp/tvsp/s03-verify-3.log`)
Licences: old 752, new 770, only-old 0, only-new 18, verdict differences 0 (licence differences 0, production now development 0, development now production 0; the 18 only-new are installed platform binaries such as `@esbuild/linux-x64`, `@turbo/linux-64`, `lightningcss-linux-x64-gnu` (MPL-2.0, dev) and optional packages `pg-cloudflare`, `@tiptap/extension-bubble-menu`, `@tiptap/extension-floating-menu`, all allowed)

Per-phase seconds against TVSPS01 (TVSPS01: 3 runs in series; here: runs 1 / 2 / 3):

| phase | TVSPS01 | TVSPS03 |
| --- | --- | --- |
| ensure | 0.17, 0.17, 0.18 | 0.2, 0.2, 0.2 |
| typecheck (warm turbo) | 0.74, 0.38, 0.49 | 0.4, 0.5, 0.4 (in parallel with the tests) |
| lint | 3.01, 2.58, 3.00 | 3.5, 4.2, 2.8 (in parallel with the tests) |
| check | 175.1, 161.7, 145.9 | 51.8, 51.7, 48.9 (in parallel with the tests) |
| check:licences | 129.54, 117.70, 106.50 | 0.97 to 1.07 alone (`time node tools/checks/licences.mjs`) |
| test | 1094.90, 1097.20, 1084.78 | 989.9, 996.6, 963.6 (vitest Duration 988.89, 995.46, 962.46) |
| verify (whole) | 1114.70 and 1115.66 (phase sums 1273.9, 1262.1, 1234.3) | 990.0, 996.8, 963.7 |

Arrangement: measured on whole verify runs, lane beside the tests 990.0 s, all four at once 996.8 s; equal within noise. The lane was kept because it leaves the tests three CPUs while GitHub's cold typecheck (30 to 43 s of tsc, TVSPS01) runs. Recorded in `docs/DECISIONS.md`.

## Done when

- Whole `pnpm verify` three times in the background (`pnpm verify > .tmp/tvsp/s03-verify-<n>.log 2>&1`, waits of at most 4.5 min): each exits 0 (`exit 0` at the end of each log), prints every `ok in` line and `verify: ok in <s> s`. Run 3:
  ```
  verify: node tools/db/ensure.mjs ok in 0.2 s
  verify: pnpm typecheck ok in 0.4 s
  verify: pnpm lint ok in 2.8 s
  verify: pnpm check ok in 48.9 s
   Test Files  887 passed | 17 skipped (904)
        Tests  32378 passed | 30 skipped (32408)
  verify: pnpm test ok in 963.6 s
  verify: ok in 963.7 s
  ```
  `.tmp/verify/vitest.json` exists after each run (10,314,897 bytes after run 3).
- `pnpm exec vitest run tools/test/verify-runner.test.ts tools/test/verify-no-browser.test.ts tools/checks/test`: `Test Files  12 passed (12)`, `Tests  300 passed (300)`.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` after run 3: `count: 904 files, 32408 tests (30 skipped); baseline 901 files, 32377 tests (30 skipped); added 31 tests in 5 files`, exit 0 (also passed after run 2). Afterwards `node tools/verify.mjs --only lint` (below) emptied `.tmp/verify/` as designed; run 3's `vitest.json` was copied back unchanged from `.tmp/tvsp/s03/verify-3-report/`.
- `docs/DECISIONS.md` ends with three `- TVSPS03:` lines (arrangement with its seconds; the stop of the process trees; the licence engine with the equivalence result).
- Also run: `node tools/verify.mjs --only lint`: `verify: node tools/db/ensure.mjs ok in 0.2 s`, `verify: pnpm lint started`, `verify: pnpm lint ok in 2.5 s`, `verify: ok in 2.6 s` (2.65 s). `pnpm check`: exit 0, `check ok: layout, pins, licences, …, deploy-build, selftest`. `pnpm check:selftest`: `selftest ok: 157 fixtures of 28 checks`, 15.9 s. `pnpm lint`: exit 0 (86 warnings, as before). Licence check cold (`rm -rf node_modules/.cache/erp-licences`; there is no cache now) 0.97 s, warm the same.
- Planted failures by hand (the cases of `tools/checks/verify-selftest.mjs`, file planted, `pnpm verify`, file removed): lint → `verify: FAILED at "pnpm lint"`, `pnpm test stopped after 5.8 s`, exit 1 in 6.3 s; check → `verify: FAILED at "pnpm check"`, `pnpm test stopped after 55.1 s`, exit 1 in 55.6 s; typecheck → `verify: FAILED at "pnpm typecheck"`, `pnpm test stopped after 4.1 s`, exit 1 in 4.6 s. No vitest, tsc, turbo or biome process ran afterwards. When the tests are stopped within their first seconds, vitest's main process is blocked in its global setup and cannot reap its pool and watchdog, so these show for a few seconds as ended (`<defunct>`) children of the init process. The init process reaps them: none were left 20 s later. The test case was not planted by hand: it fails only at the end of a full test phase, and `verify-runner.test.ts` covers that path.

## What was built

- `tools/verify-run.mjs` (new; plain Node). `parseArgs` handles `--only <phase>` and `--only=<phase>`: an unknown name, a missing name, a repeated `--only` or any other argument is refused with exit 2 before anything runs. `plan` builds ensure plus lanes. `run` does the following:
  - Ensure runs alone. Then the lanes run beside each other, and the phases of a lane run in turn.
  - Buffered phases print one `--- <label> ---` block when they end, also on failure or stop. Ensure and the tests stream.
  - It prints `verify: <label> ok in <s> s`, `verify: FAILED at "<label>"`, `verify: <label> stopped after …` and `verify: ok in <s> s`. A failure ends with `verify: failed in <s> s at "<label>", …`.
  - A failure in the first second after the first one is also named. Then every running phase is stopped with its process tree. Each phase is the leader of its own process group. Its descendants come from `ps` and are signalled deepest first, SIGTERM and then SIGKILL after 5 s, and the runner waits until none runs. A stopped phase is never reported as failed.
  - SIGINT, SIGTERM and SIGHUP stop every phase.

  `main` empties the report folder (`.tmp/verify/`) at the start. `--only` goes through the same path.
- `tools/verify.mjs`: the `pnpm install --frozen-lockfile` bootstrap is unchanged. The labels are exactly the old ones. The test phase is `pnpm test --reporter=default --reporter=json --outputFile.json=.tmp/verify/vitest.json`. `LANES = [['typecheck', 'lint', 'check'], ['test']]`.
- `tools/checks/licences.mjs` has a new engine, `installedPackages`:
  - One `pnpm ls -r --depth Infinity --parseable` lists every package. Each listed folder's package.json gives name, version and licence. Private packages and listed folders that were never installed (other platforms) are left out.
  - The production split is a walk from each workspace project over `dependencies`, `optionalDependencies` and peers. An optional peer counts only when that project installs it, which reproduces the old split exactly.
  - A package with no licence field takes the licence pnpm reads from its licence file (`pnpm licenses list`), called only in that case.
  - A root that has no `pnpm-workspace.yaml` is scanned with `--ignore-workspace`. `NODE_ENV` and `npm_config_production`-like settings are cleared for the listing.
  - Two new ways to fail: an unreadable package.json, and a package.json with dependencies but nothing installed. The second has the new fixture `tools/checks/fixtures/licences/not-installed/` with `expect.txt`.
  - The fixture mode (`packages.json`), the allowed lists, the verdicts and the `THIRD_PARTY.md` rule are unchanged. `verdict` is now exported.
- Tests:
  - `tools/test/verify-runner.test.ts` (new, 9 tests) covers these cases:
    - All pass.
    - One fails: its FAILED line, and a slow sibling with two children (one in its own process group) stopped. All three pids are gone, and the children are not even left as zombies. The sibling is not named.
    - Two fail together (a file barrier): both are named.
    - Ensure fails: nothing else starts.
    - Lane order, and a failure in the lane starts no later phase.
    - `--only lint`, `--only=test` and `--only ensure`.
    - Refusals: also through the real `node tools/verify.mjs --only nope`.
    - The report folder is reset.
    - The real phases carry the reporter arguments and the five labels.
  - `tools/checks/test/licences.test.ts` (new, 7 tests): a small pnpm-like folder with symlinks and a fake pnpm shows the split rules, the licence-file fallback, a production MPL failing and an unreadable package.json; the real check on the repository passes in seconds; a not-installed folder fails.
  - `tools/test/verify-no-browser.test.ts`: one test added that reads `tools/verify-run.mjs` too. The existing test is kept as it was, because renaming it counts as a lost test in the count compare.

Rule 14 search: these installed tools were checked first: pnpm's own `pnpm licenses list` and `pnpm ls`, and the already-used `license-checker-rseidelsohn`. `pnpm licenses list` (1.4 s) was tried and refused, because it drops the aliased `path-to-regexp@6.1.0` that `@vercel/routing-utils` installs (a loosening). `pnpm ls --parseable` lists it, so the engine uses that. The runner needs no package: verify runs before `node_modules` exists, and no tree-kill package is installed (TVSPS02 found the same), so I searched no registry for it. Nothing was copied, and `THIRD_PARTY.md` is unchanged.

Equivalence script: `.tmp/tvsp/s03/equiv.mjs` (not committed). It runs the old engine (`.tmp/tvsp/s03/old-scan.mjs`, the pre-step code, 107.4 s, result in `old.json`; `--fresh` reruns it) against the new `installedPackages`. It writes `old-set.tsv` and `new-set.tsv` (`name@version`, licence, dev or production) and prints the differences, ending `equivalence: ok`.

Deviations:
- No cache folder. The single pass takes about 1 s cold, so `node_modules/.cache/erp-licences/` is not created (the brief allows either the cache or one pass).
- Item 3 (concurrent checks or selftest cases, turbo transit pattern) was not done. Check (about 50 s) and a cold typecheck run beside a test phase of about 960 to 1000 s, so neither would shorten verify. `run.mjs`, `selftest.mjs` and `turbo.json` are unchanged.
- The new engine sees 18 more packages than the old one, all allowed, and the same 752 with the same licence and split. `license-checker-rseidelsohn` stays in `package.json` and the lockfile, because the lockfile is protected in this step and `pins.mjs` names the package. Only the check no longer calls it.
- Besides the brief's lines, the runner prints `verify: <label> started` for buffered phases, `verify: <label> exited with <n> after <s> s` after a FAILED line, and the closing `verify: failed in … at …`. Ensure and the tests print `verify: <label>` before streaming.

Skipped: none (no live check in this step; nothing added to `docs/HUMAN_TODO.md`).

UI deferred: none (no screen in this step).
