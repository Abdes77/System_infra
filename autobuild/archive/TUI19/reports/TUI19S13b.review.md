# TUI19S13b · Review

Two problems found, both repaired. Everything else holds. No frozen contract file changed.

## Problems

1. **Medium: the staff workspace app could still grow code of its own.** Tried: `apps/workspace/own.ts`, imported by `apps/workspace/src/main.tsx` and used. `check:markers` and `check:imports` both passed. The three-file rule reads `src` only, as the brief says, but the Outcome asks for more. The build's report named this gap and left it open.
   Changed: import rule `workspace-src-own-folder` in `.dependency-cruiser.cjs` (`apps/workspace/src` imports nothing of `apps/workspace` outside `src`), fixture `tools/checks/fixtures/imports/workspace-code-beside-src`, a line in `docs/DECISIONS.md`. The same try now fails: `apps/workspace/src/main.tsx -> apps/workspace/own.ts: workspace-src-own-folder`. With the rule taken out, the fixture passes, so the fixture proves it.
2. **Low: the fixture `markers/missing-marker` had no `expect.txt`**, so any failure counted, and this step gave the check more ways to fail. Changed: `expect.txt` with `packages/server-admin/src/marker.ts is missing`.

## Known limits, not changed

- Code written into `main.tsx` itself, or a second script named in `apps/workspace/index.html`, is refused by no check.
- The bundle check sees console code only when its mark is used. Repeated: `main.tsx` calling `registerStaffBlocks` passes `check:markers` and fails `check:imports` (`subpath:workspace->blocks-staff`). The import rule is the firm border, as the build's report says.

## What was run

- `pnpm check:markers`: `markers ok: 6 markers, 152 client files and 153 workspace files clean`.
- Each of the 8 `markers` fixtures and the 10 new `imports` fixtures of the build, one by one: each fails with only the findings the build's report names.
- Guards taken out, one at a time: 8 changes of `markers.mjs` (in a copy: each banned mark, each needed mark, the file list, the search in subfolders) and 11 of `.dependency-cruiser.cjs` (put back after). The matching fixture caught all 19.
- By hand, then undone:
  - `main.tsx` importing `@erp/blocks-staff` with its mark used: both checks fail.
  - `apps/client/src/app.tsx` importing the workspace blocks by path: both checks fail (`client-reaches-staff`; `STAFF_WORKSPACE::blocks-staff::7f3a` in `apps/client/dist`). By package name it was not repeated in the app; the fixture `client-workspace-blocks` covers it.
- After the repairs: `node tools/verify.mjs` with `--only typecheck` ok (0.8 s, from the cache), `--only lint` ok, `--only check` ok (134 s, `selftest ok: 263 fixtures of 45 checks`).
- `pnpm check:selftest`: 32.7 s before the repairs with 262 fixtures, 35.5 s after with 263; limit 60 s. The build measured 27.9 s and 28.2 s.
- `pnpm test apps/workspace/test tools/checks/test/floating-promises.test.ts`: 4 files, 35 tests passed.
- `fc.assert` search: the only two unawaited lines are fixture strings in `tools/checks/test/floating-promises.test.ts`.
- Not measured again: how much longer `pnpm check` takes than before the step.

## Files read

The brief; SPEC QU19.10, QU19.16 and section 5; the whole diff with every fixture; `tools/checks/{markers,selftest,lib,imports,run}.mjs` and `index.json`; `.dependency-cruiser.cjs`; `apps/workspace` (`src`, `server`, `vite.config.ts`, `index.html`, `package.json`, `test/app-files.test.ts`); `packages/blocks-staff` (`src/index.ts`, `src/marker.ts`, `src/workspace`, `package.json`). Callers of `markers.mjs`: `package.json`, `run.mjs` by `index.json`, and `selftest.mjs`.

No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

The coordinator's rule of 29 December 2026 replaces the reviewer's own full run: code changed (`.dependency-cruiser.cjs` and two fixture folders), and no full run was started.

full verify owed

The full verify after these changes was run by the coordinator (fresh `erp_test`, 6096 s, log `.tmp/TUI19S13b-review-verify.log`):

Verify: exit 0
