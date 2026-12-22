# TVSPS01 review

## Problems found

1. **Test names that are `Object.prototype` keys break the count (minor, correctness).**
   `summarize` in `tools/test/count.mjs` collected names in a plain `{}`. For a top-level test
   named `constructor`, `toString`, `__proto__` and the like, `names[n] ?? [0, 0]` returned the
   inherited prototype member instead of a new entry. `--write` then wrote a baseline whose names
   did not add up, and `--show` refused it. I reproduced this with the original tool: it wrote
   "2 tests", then `--show` reported `baseline file inconsistent`. In `--compare` the same name
   crashed the tool with a TypeError when it destructured a function. Neither case could let a
   lost test pass, but a correct suite could still fail or crash the guard. `__proto__` would
   also have written to `Object.prototype` itself.
   Fix: `names` is now `Object.create(null)`. In `compare`, the lookups by file path (`b.files`
   for a move's old file, and `files` for the missing check and the supply) use `Object.hasOwn`.
   Test: `tools/test/count.test.ts`, "counts `constructor`, `toString` and `__proto__` as
   ordinary names". It covers write, show, a clean compare, and a lost `constructor` that is
   refused and named.

## Checked, no change needed

- Compare semantics against the brief:
  - Names are counted as a multiset per file, as `[count, skippedCount]`.
  - A baseline name fails when its count falls or its skipped count rises.
  - `pending`, `skipped` and `todo` all count as skipped.
  - A failed test fails, and so does a failed file with no failed test.
  - A run fails when no report is given or found, when a file is duplicated within or across
    reports, or when a baseline file is missing.
  - A move or a rename counts only when `--moves` lists it. Stale move entries fail. A split or
    merge is grouped through a union-find.
  - `--rerun` takes only files that failed in the main reports. Any other file is refused, a
    missing rerun file fails, and so does a file that fails again.
  - `--write` refuses the same failures.
  - I found no path where a lost, renamed (not listed) or newly skipped test passes.
- Paths from another root come out as `../…` and do not match the baseline, so the compare fails
  safe.
- `--slowest`: project names follow the `vitest.config.ts` path rules (`api-contract*`,
  `server*`, the node packages and `tools/` are node; the rest are browser).
- Baseline: `--show` exits 0. It has 901 files and 32,377 tests (30 skipped). Every key is a
  repository-relative `*.test.ts(x)`, `commit` is 4dda0556 and `sources` is
  `.tmp/tvsp/base-3.json`. Runs 1 and 2 compare clean against it.
- `node autobuild/checks/count-mutations.mjs`: removed, skipped, removed-file and renamed are each
  refused; `count-mutations ok`.
- `node tools/checks/kpi-log.mjs KVSP1` and `KVSP2`: ok. The report has every required line
  prefix.
- Frozen contract files: none changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- The test, check, verify, vitest, CI and limit files are untouched.

## Commands run after the fix

- `pnpm exec vitest run tools/test/count.test.ts`: 18 passed.
- `pnpm lint`: exit 0, 86 warnings, the same count as before.
- `pnpm typecheck`: exit 0.
- Mutation check, `--show` and the KPI checks: ok.
- `pnpm verify`: exit 0 (`verify: ok`, 901 files, 32,378 tests with 30 skipped; vitest Duration
  1001.5 s).
- The baseline was not rewritten. Its sources are the measured run, so `count.test.ts` now has one
  more test than the baseline, and the compare lists it as added.
