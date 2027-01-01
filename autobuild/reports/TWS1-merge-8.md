STATUS: DONE

Merge: 5a52953d37, main ce3475a2dd3cb7ef6c219665b245b5b123fbcff1 (bundle 16 with TPO11 and keeper repairs 24, and TIP10) into 64ac6b0b82.
Commit after it: ac8a0a1e99, the test-count baseline. Neither is pushed. No product code needed a repair.

S08b's work, as the reviewers left it, is back in the tree, uncommitted and unstaged. No test failed in any run. The full `pnpm verify` was not run; it is owed on this tree.

## Look at these first

1. **`node tools/checks/report.mjs --extras` still ends with exit 1,** for `kpi:k1` and `kpi:k2`, as after merge 7: `docs/acceptance/suites.json` says they failed, the first rows of BUILD_REPORT say "pass". I changed nothing. It is not part of `pnpm check`; S13b's "Done when" asks for exit 0.
2. **`row-version.test.ts` was green as the first test file on a newly built `erp_test`** (19 of 19), so main's repair of the missing plan `standard` holds. What S08b's report says of it ("none that I know of") is over; I left that text alone, as ordered.
3. **Our run files stayed in place this time.** `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` equal the commit before the merge. What main archived (TIP10, TPO11) came from `autobuild/specs/`.

## Conflicts

The three expected files.

- `autobuild/FINDINGS.md`, `docs/DECISIONS.md`: main's entries, then ours.
- `tools/test/count-baseline.json`: main's changed and new files put into ours by script; no file had been changed by both. Then the counts of five files run here (`hostile`, `row-version`, `sonner`, `live-meta`, `vitest-projects`); main's baseline did not have the first four yet. Now 159,932 tests, 89 skipped, 3,613 files. The files S08b changes keep their old counts until its commit.

`ar-XB.json`, `docs/SETTINGS.md` and the contract record were made again by their commands: no difference.

## Files both sides changed (12), looked at line by line with a script

Besides the three: `.dependency-cruiser.cjs`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `HOWTO.md`, `HUMAN_TODO.md`, `ar-XB.json`, `en.json`, `packages/ui/tailwind.ts`, `pnpm-lock.yaml`. No line of either side is missing, but for the source line and the sum of the baseline. Every file only main changed equals main's.

In the baseline, titles that main's still has and ours no longer has are in test files we do not differ in, or count our own keys and tables. They left ours at earlier merges, when real runs replaced old counts.

No file of TWS7 or TWS18 was changed.

## Migrations

**None came in, so tenant 3811 to 3814 and platform 5990 are still not here.** `pnpm db:migrate` applied 0 files. Our definitions stay the last word.

## What came in that touches websites

- **The client app may ask for the camera** (`camera=(self)`), for its own pages. The websites are untouched: they send `camera=()` themselves (`packages/server/src/sites/headers.ts`).
- `tools/build/app-headers.mjs` reads the headers of an app from its `vercel.json`. `apps/site` has none there by design; nothing asks it for them.
- A code reader in `@erp/ui` and a wire for LinkedIn posts: nothing of ours uses them.

## The step's work, before and after

The same 96 files; `autobuild/state.json` is byte for byte the new copy. A script compared both patches:

- 91 files are the same.
- `.dependency-cruiser.cjs`, `docs/DECISIONS.md`, `pnpm-lock.yaml`, `tools/checks/layout.mjs`: the same change at another line.
- `tools/checks/deploy-config.mjs`: the one conflict of the stash, in the comment at the head of the file. It says now what main says of camera, microphone and location, and after it what the step says of the websites. The step's old half sentence "the camera is closed everywhere" is gone, because it is no longer true. The code of the step in that file is unchanged.

After that comparison I added one thing, as ordered: the section "The check of board 1162" at the end of `TWS1S08b.md`. The common part of merge 7's 19 conflict files and the step's protected list is empty, and none of this merge's three is protected.

The stash is dropped. Copies in `/tmp/claude-0/s/512176328593/scratchpad/`: `s08b-before-merge-8.patch`, `s08b-before-merge-8.tar`, `state.json.s08b-before-merge-8`; after the merge `s08b-final-8.patch` (without the new section).

## What was run

On the merged tree with S08b's work in it, unless said otherwise. Vitest without `--project`, one run at a time.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, with the network | 0 | 4 packages added, lock file unchanged |
| `pnpm install --frozen-lockfile`, with the step's lock lines | 0 | |
| `verify.mjs --only typecheck`, before the merge commit, without S08b | 0 | |
| `verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | self-test 311 fixtures of 49 checks; `deploy-config` and `deploy-build` with the site; `layout` 5 apps, 59 packages |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files |
| `report.mjs --extras` | 1 | point 1 |
| drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate` | 0 | |
| `packages/server-admin/test/plans/row-version.test.ts`, alone, first | 0 | 19 passed |
| `packages/market/test/hostile.test.ts`, alone | 0 | 148 passed |
| `packages/posts/test/text.test.ts`, alone | 0 | 141 passed |
| the 36 frozen test files; `packages/server/test/` `sites`, `settings-module`, `setting-card`, `F-07-headers`; `tools/build/test`, `tools/bundle/test`, `tools/checks`, `tools/test`; `env-urls.test.ts`, `exports.test.ts`; `packages/i18n` | 0 | 130 files, 5,639 passed |
| `packages/ui`, `packages/posts-wire-linkedin`, `packages/ads-signals`, `tools/posts`, `kip10.test.ts`, `code-reader-bytes.test.ts`, `request-id.test.tsx` | 0 | 91 files, 10,431 passed |
| `tools/test`, after the baseline | 0 | 14 files, 287 passed |

`tools/checks/layout.mjs`, `deploy-config.mjs` and `.dependency-cruiser.cjs` are proven by `check` and its self-test.

`erp_dev` has 5 tenants, the newest from 06:53: no test reached it.

Not run: the full `pnpm verify`, every browser suite, every `kpi:` command, `*.slow.test.ts` and `*.replica.test.ts`, and the test files of the packages not named above.

## Left behind

No process of mine runs, and nobody is connected to a database. There was no left-over test database to drop: the four whose names begin with `erp_test` are the standard ones. `erp_test` was used by the runs above, so build it anew before the full verify.

Deviations: none. Skipped: none.
