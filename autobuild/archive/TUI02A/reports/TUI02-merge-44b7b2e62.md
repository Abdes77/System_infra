STATUS: DONE

Merge of main 44b7b2e62c (bundles 15 and 16, TUP5, TPO11, TIP10) into `claude/final-build-tui02-e-a`, 30 December 2026, commit b82783f367, and the corrections of the briefs from TUI02S09, commit 05971ebea0. Two tests are over their 5 s on this machine (below); neither comes from the merge. The whole verify was not run here: the session starts it.

## Joined by hand

- `packages/config/src/{feature-keys,features}.ts`, `packages/api-contract/test/contract.test.ts`: main's four `personal.*` keys, then `access.tags`, the last key and off.
- `packages/server/src/testing.ts` (comment), `packages/server/test/billing/support.ts`: main made the list of the helper plan a constant, `PLAN_FEATURES`; `access.tags` is left out there now.
- `docs/contracts/configuration.md`: joined by git, different clauses (main §5.14; the track §2.3, §2.8, §7.15): the joined file differs from main's in exactly these three. `tools/contract-frozen.json` has the hash of the joined file, `docs/DECISIONS.md` its `merge of` line. The track's merge line of 5067f0a71 is a change record now, because a merge line of main names the same parent and a hash can be one once (docs/HOWTO.md, item 3).
- `docs/DECISIONS.md`, `autobuild/FINDINGS.md`: both sides, main's first.

**Silent joins:** none found. Every file only one side changed is that side's, byte for byte (compared by blob); `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` were the track's after the merge; the catalog was compared text by text (7,567, none lost); `i18n:test-language` and `api:openapi` change nothing.

## Corrections of the briefs

From "Plan changes needed" of TUI02S09's report, with the five corrections of its independent review.

- Design file (sections 3 and 10), S08b, S09, S11, S12b, S13, S14, S16, S17, S18, `plan.json` (note "SHELL SIZE", K6): no sum that moves with main; main's reading plus the allowance, as `tui02-checks.mjs shell <n>` works it out. Limit and allowances as they were.
- S11: what `condition: 'other'` and `none` mean beside lines and a refused rule; the words of the role editor; where the names come from; `roleSetup` and the 30 s cache.
- S12a: "through several roles together", short and empty pages with a cursor, the cache; `e2e/access-rules.spec.ts` in "Owns", in "Done when" and in the gate of `plan.json`.
- S16: the three newer test files of `access.viewers`, also in the gate of `plan.json`; who the lesser admin is.

S11, S12a and S16 were read against the patch of TUI02S10 (`conditionKind`, `totalKind`, `viewerSchema`, the names of its test files): they fit. `ab.mjs validate`: valid, no error; its two warnings are about the shape of the plan, which did not change. The patch no longer applies as it stands: `autobuild/kpi.json`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` moved with main; its code files apply.

## Results

| What | Result |
| --- | --- |
| install, `db:setup`, `db:migrate` (two migrations) | exit 0 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, `frozen.mjs --reviewed` | exit 0 |
| builder, blocks, runtime, config, i18n, api-contract, `tools/seed` | 10,816 of 10,817 passed |
| `node --test autobuild/steps/tui02-checks.test.mjs` | 41 passed |
| server billing, procedures, permissions, isolation, shell, personal, settings-module, assistant; server-admin fleet; the test files main changed in server, server-admin, db, jobs, records and the apps | 10,424 of 10,426 passed |
| browser: access-rules, a11y/access, a11y/role-apps, builder-roles, builder-schema, members | 22 passed |

**Red, not repaired** (FINDINGS TUI02-M5-1 and M5-2), both by the 5 s of a test on a machine that is slower than in the morning:

- `portal-links.test.ts`, "a rule the store refuses for the role is left out ...", and the next test with it once. Main alone is red there too, three of three.
- `kept-rules.test.tsx`, "100 lines in one group": two of three alone. It is the track's own, and near its limit since TUI02S08a. Nothing under `packages/builder` changed; a profile shows no needless draw. No limit and no test was changed.

Both can be red in the next whole run on a slow machine.

## First load

| Tree | kB |
| --- | --- |
| main 44b7b2e62c, three builds in a clean worktree | 341.14 to 341.15, median **341.15** (`MEASURED`; its `kpi.json` says 341.16) |
| the joined tree, three builds | 341.22 to 341.23 |

## For a reviewer

`packages/config/src/feature-keys.ts`, `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts`, `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`, `tools/contract-frozen.json`, `docs/contracts/configuration.md`, the two `CONTRACT` lines in `docs/DECISIONS.md`. No code of isolation, sign-in or permissions was joined by hand.
