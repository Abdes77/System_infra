STATUS: DONE

Merge: 15f700bed7, main 9a262aa7a4c3d89afff5b8f31baa6122b9c8cb55 (bundles 17 and 18) into 15b10e2ab1.
Commits after it, none pushed:
- cf9313811b: the staff workspace stands in the list of processes with the seams of the websites (`register.test.ts`)
- bd16fd583c: the test-count baseline

S08b's work is back in the tree, uncommitted and unstaged, with **one file more than before** (point 1). The full `pnpm verify` was not run; it is owed on this tree.

## Look at these first

1. **Main's new app `apps/workspace` turned two tests red on the joined tree; both are repaired.** It runs the client API for the staff's own workspace.
   - `packages/server/test/sites/register.test.ts`, "no app is left out", wants every app in one of two lists. The workspace runs the client API, so it belongs to those that need the seams of the websites. I added it there; the test loads it and finds the same seams as everywhere. This is the commit cf9313811b, because the merge alone needs it.
   - `tools/dev/workspace.test.ts` wants `pnpm dev:workspace` to set what `pnpm dev:stack` sets. S08b adds `SITES_DOMAIN` and `SITES_RISK_CHECK` to the stack, so `tools/dev/workspace.mjs` sets them now too, to the same values. This only holds together with S08b, so it is **uncommitted and part of the step's work**. It is outside the step's "Owns" and no reviewer has seen it.
2. **`health.ts` was not touched, and its tests pass unchanged** on main's repaired `role-safety.ts`.
3. **`node tools/checks/report.mjs --extras` still ends with exit 1:** `kpi:k1` and `kpi:k2` as before, and now `test:pwa`, which main's `suites.json` records as failed. I changed nothing. It is not part of `pnpm check`.

## Conflicts

Six files, none under S08b's protected list.

- `.env.example`: main's two names of the staff workspace, then our two of the websites.
- `FINDINGS.md`, `DECISIONS.md`, `en.json`: main's entries, then ours. `ar-XB.json` is written by its command.
- `tools/test/count-baseline.json`: main took a whole new baseline this time, so 15 files had been changed by both sides. They were joined test by test against the common base and then settled by the real counts of the runs here. Now 170,981 tests, 89 skipped, 3,775 files. The files S08b changes keep their old counts until its commit.

`docs/SETTINGS.md` and the contract record were made again: no difference.

## Files both sides changed (15), looked at line by line with a script

Besides the six: `.dependency-cruiser.cjs`, `FABLE_OWED.md`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `HOWTO.md`, `HUMAN_TODO.md`, `RUNBOOK.md`, `packages/ui/tailwind.ts`, `pnpm-lock.yaml`. No line of either side is missing, but for the head and sum of the baseline and the titles in it that count our keys and tables. Every file only main changed equals main's.

- **`autobuild/ab.mjs` is main's byte for byte.** I ran neither the old nor the new one.
- **`autobuild/archive` equals main's.** Git moved nothing of ours this time.
- `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` and our steps, reports and handoff equal the commit before the merge.
- No file of TWS7 or TWS18 was changed.

## Migrations

**None came in: tenant 3811 to 3814 and platform 5990 (`workspace_end`) are still not here.** `pnpm db:migrate` applied 0 files. Our definitions stay the last word.

## Do main's new lists know ours

- **Apps:** `layout.mjs`, `.dependency-cruiser.cjs`, `deploy-config.mjs` and `deploy-build.mjs` name both `apps/site` and `apps/workspace`. No browser app may import either.
- **Features, modules, schedules:** main changed none of these lists. Nothing under `packages/config`, `packages/server/src`, `packages/jobs`, `packages/settings-registry` or `packages/api-contract` came in.

## The step's work, before and after

98 files before, 99 now; `autobuild/state.json` is byte for byte the new copy. 88 files are the same. The others:

- `docs/DECISIONS.md`, `.env.example`, `pnpm-lock.yaml`, `register.test.ts`: the same change at another line.
- `.dependency-cruiser.cjs`, `tools/dev/lib.mjs`: the same lines beside new ones of main. In the first, two conflicts of the stash: both entries, both groups of rules.
- `tools/checks/layout.mjs`: the list has `site` and `workspace`.
- `tools/checks/deploy-build.mjs`: main made a table of what a bundle may not hold. The step's condition `app === 'portal' || app === 'site'` is now a row `site` in that table, with the same pattern and the same words. The comment at the head says both.
- `tools/checks/deploy-config.mjs`: the comment at the head says both, and the last line counts five `vercel.json` files. The step's check is unchanged.
- `tools/dev/workspace.mjs`: new in the step's work, see point 1.
- `autobuild/reports/TWS1S08b.md`: one line added at the end of "The check of board 1162", as ordered.

The stash is dropped. Copies in `/tmp/claude-0/s/512176328593/scratchpad/`: `s08b-before-merge-9.patch`, `s08b-before-merge-9.tar`, `state.json.s08b-before-merge-9`; the work now is `s08b-final-9.patch`.

## What was run

On the merged tree with S08b's work in it, unless said otherwise. Vitest without `--project`, one run at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, then `--frozen-lockfile` with the step's lock lines | 0, 0 | nothing new to load |
| `verify.mjs --only typecheck`, before the merge commit, without S08b | 0 | |
| `verify.mjs --only typecheck`, `--only lint`, `--only check`, again on the final tree | 0, 0, 0 | self-test 331 fixtures of 49 checks; `layout` 6 apps; `deploy-config` 5 files; `deploy-build` 5 functions, site 5.2 MB |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files |
| `report.mjs --extras` | 1 | point 3 |
| drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate` | 0 | |
| the 36 frozen test files; `packages/server/test/sites`, `settings-module`, `setting-card`; `tools/build/test`, `tools/autobuild`, `tools/checks`, `tools/test`, `tools/dev`; `packages/db/test/` `role-safety.test.ts`, `placement.test.ts`, `env-urls`, `exports`, `tenant-tables`; `packages/i18n`; both contract tests | **1** | 138 files; 5,911 passed, **2 failed**: those of point 1 |
| after the repair: `register.test.ts`, `health.test.ts`, `tools/dev`, `apps/workspace` | 0 | 10 files, 120 passed |
| `apps/admin`, `apps/workspace`, `packages/blocks-staff`, `packages/ui`, `packages/db/test/role*`; `module-settings.test.tsx`; `server-admin/test/` `export-delete`, `settings-presets`; five files of `server/test/isolation`; `procedures/settings-module.test.ts` | 0 | 113 files, 4,995 passed |
| `tools/test`, after the baseline | 0 | 291 passed |

After the repair only the files of its row ran again, not the whole group. The merge without S08b's work was only typechecked; cf9313811b was tested with that work in the tree.

`erp_dev` has 5 tenants, the newest from 06:53: no test reached it.

Not run: `pnpm dev:workspace` itself, the full `pnpm verify`, every browser suite, every `kpi:` command, `*.slow.test.ts` and `*.replica.test.ts`, and the test files of the packages not named above.

## For the chain session

- **S08b's reviewer** should look at `tools/dev/workspace.mjs` and the row in `deploy-build.mjs`: a few lines.
- **S10:** `minPassed` of `test:e2e` is 266 now. **S13a:** `test:a11y` asks for 64.
- **S13b:** the staff workspace is a hosting project of its own that runs the client API. `.env.example` says "client, admin and site" for `SITES_DOMAIN`. If staff are to work with our own company's website there, that project needs the variable too.

## Left behind

No process of mine runs, and nobody is connected to a database. There was no left-over test database: the four whose names begin with `erp_test` are the standard ones. `erp_test` holds 250 tenants of these runs, so build it anew before the full verify.

Deviations: `tools/dev/workspace.mjs`, point 1. Skipped: none.
