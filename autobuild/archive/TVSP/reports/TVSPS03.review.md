# TVSPS03 review

## Problems found

1. **The licence check could pass without checking anything (medium; fixed).** The step rewrote
   `tools/checks/licences.mjs` so that it runs `main()` only when
   `import.meta.url === pathToFileURL(process.argv[1]).href`. Node runs a main script that is
   reached through a symlink from its real path, so `import.meta.url` is the real path and
   `argv[1]` is the link. The comparison was then false, `main()` never ran, nothing was printed
   and the exit code was 0: a silent pass of `check:licences`. A small script proved this
   (`false` through a link).
   - Changed: the guard now compares the real path of `argv[1]` (`isMain()` with
     `realpathSync`). This is the pattern `tools/checks/e2e-gate.mjs` and `frozen.mjs` already
     use.
   - Test added in `tools/checks/test/licences.test.ts`: "runs as a command also when started
     through a link to the script". It runs a symlink to the script on the `gpl` fixture and
     expects exit 1 and `licences check failed`.

No other problem found.

## What I checked

- **Planted failures by hand.** I ran all four cases of `tools/checks/verify-selftest.mjs`: plant
  the file, run the whole `pnpm verify`, remove the file, then list processes right after and
  20 s later.

  | case | verify output | exit |
  | --- | --- | --- |
  | typecheck | `verify: FAILED at "pnpm typecheck"`, test stopped after 4.1 s | 1 after 4 s |
  | lint | `verify: FAILED at "pnpm lint"`, test stopped after 5.8 s | 1 after 7 s |
  | check | `verify: FAILED at "pnpm check"` (layout, imports), test stopped after 52.2 s | 1 after 53 s |
  | test | `verify: FAILED at "pnpm test"`; typecheck, lint and check `ok in` before it | 1 after 958 s |

  - No phase that was stopped was named as failed.
  - No vitest, tsc, turbo or biome process was running afterwards.
  - In the typecheck, lint and check cases, one `[vitest-watchdog] <defunct>` zombie was briefly
    attached to the init process. Init had reaped it within 20 s. This is the behaviour the
    builder reported; it is not a running orphan.
- **Licence equivalence.** I reran `.tmp/tvsp/s03/equiv.mjs --fresh`, which redoes the old
  license-checker walks (90.6 s). The new engine took 0.95 s.
  - Old 752 packages, new 770; only-old 0; only-new 18. The 18 are platform binaries and optional
    packages, all with allowed licences.
  - Licence differences 0; production now development 0; development now production 0; verdict
    differences 0.
  - `pnpm licenses list --json`, the fallback for packages without a licence field, lists the same
    769 entries at the root as with `-r`, so it covers every workspace project.
  - The fixture mode and every licence fixture are unchanged and still pass in `check:selftest`.
    The allowed lists and the `THIRD_PARTY.md` rule are unchanged. The new `not-installed`
    fixture only adds a way to fail.
- **Nothing in `pnpm check` was lost or narrowed.** `index.json`, `run.mjs` and `selftest.mjs`
  are unchanged. Checks that run beside the tests do not write into shared repository state:
  `deploy-build` builds into its own temporary folder and scratch database, and `findings` writes
  only with `--write`.
- **Runner (`tools/verify-run.mjs`).**
  - Labels and the `FAILED at` / `ok in` / `verify: ok in` lines are as the brief asks.
  - Ensure runs alone, and nothing starts when it fails. Lane order holds.
  - Within the 1 s settle window, a second failure is named too. After it, every running phase
    is stopped with its whole process tree: own process group plus a `ps` walk, deepest first,
    SIGTERM then SIGKILL.
  - No phase starts after the first failure.
  - `--only` goes through the same code path and resets `.tmp/verify/`. Unknown, missing or
    repeated arguments exit 2 before anything runs.
  - SIGINT, SIGTERM and SIGHUP stop every phase.
  - The test phase carries the JSON reporter arguments.
- **Tests are honest.** `tools/test/verify-runner.test.ts` uses real child processes and checks
  that pids are gone. `verify-no-browser.test.ts` was only extended. `verify-selftest.mjs`,
  `count.mjs` and its baseline, `vitest.*`, `packages/`, `apps/`, `.github/` and every frozen
  contract file are untouched: the step changed no frozen file.
- **Licences of copied code.** Nothing was copied, and `THIRD_PARTY.md` is unchanged.
- **Commands run after my change:**
  - `pnpm exec vitest run tools/checks/test/licences.test.ts`: 8 passed.
  - `pnpm exec vitest run tools/test/verify-runner.test.ts tools/test/verify-no-browser.test.ts tools/checks/test`:
    12 files, 300 tests passed. I ran this before my change; afterwards I reran only the licence
    file, which is where my test was added.
  - `biome check` on the two changed files: clean.
  - Whole `pnpm verify`, in the background: exit 0. It printed:
    - `verify: node tools/db/ensure.mjs ok in 0.2 s`
    - `verify: pnpm typecheck ok in 0.4 s`
    - `verify: pnpm lint ok in 2.5 s`
    - `verify: pnpm check ok in 46.4 s`
    - `verify: pnpm test ok in 900.8 s`
    - `verify: ok in 901.0 s`

    `.tmp/verify/vitest.json` exists (10,316,508 bytes).
  - `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`: exit 0
    (904 files, 32409 tests; 32 tests added, none lost).

## Files changed by this review

- `tools/checks/licences.mjs`: the main-script guard follows links (`isMain()` with
  `realpathSync`).
- `tools/checks/test/licences.test.ts`: one test for that fix.
