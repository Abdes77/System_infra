STATUS: DONE

Merge of main 5656e4d24a (bundle 13: TUI18, T20D, TPO10 and the archive of TUI08) into `claude/final-build-tui02-e-a`, 30 December 2026, with four small repairs. The whole verify was not run here: the session starts it.

## Joined by hand

- `contract.test.ts` (title), `server/src/testing.ts`, `server/test/billing/support.ts` (comments): main's `portal.links` beside `portal`, and `access.tags`. `access.tags` stays the last key and off.
- `tools/contract-frozen.json`: `configuration.md` is the track's and `permissions.md` main's, one hash from each side. Neither file was changed on both sides, so there is no `merge of` line.
- `docs/DECISIONS.md`, `autobuild/FINDINGS.md`: both sides, main's first.

**Silent join, repaired:** main had moved the files of TUI08's run into `autobuild/archive/TUI08/`. Git followed the move without a conflict: this track's `PLAN_REVIEW.md`, `SPEC.md`, `plan.json` and `state.json` were gone from `autobuild/` and stood in TUI08's archive. The merge commit holds them in `autobuild/` as before the merge, byte for byte, and the archive as main has it.

Read and right without a change: the catalog (7,180 texts compared key by key, none lost), the lists of keys, the seed, `ar-XB.json` and the openapi file (the generators change nothing), `link-config.ts` of main (a public link leaves out the tags of fields).

## Repairs

1. `server-admin/test/fleet/alert-rules.test.ts`: the hunk of TS6B's commit 47ccee15ba, the same lines. One line on TS9C-M2 in `FINDINGS.md`.
2. `builder/src/schema-editor/{FieldForm,TagsEditor}.tsx`: after a refused save that leaves the button off, the focus goes to the group of the tags when they are too many, else to the heading of the form.
3. `TagsEditor.tsx`: with more than 20 tags, the message that a name cannot be a tag is shown too.
4. `server/test/billing/advance-notices{,.slow}.test.ts`: the turn is given back in `finally`. Bundle 14 covers these files with `holdLock`; nothing of it was taken over, and the block has the same shape, so `release` takes the place of `endTurn`.

`Changed tests:` `field-tags.test.tsx`: two cases say more (focus, both messages); the two new assertions were red before the change. No assertion was lost. Without a test: the focus on the heading, when the button stays off for another reason than the tags; and the `finally`, which only shows when the cleaning fails.

## Results

| What | Result |
| --- | --- |
| install, `db:setup`, `db:migrate` (one migration) | exit 0 |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, `frozen.mjs --reviewed` | exit 0 |
| `pnpm i18n:test-language`, `pnpm api:openapi` | change nothing |
| builder, config, i18n, api-contract, blocks, runtime, ui | 10,469 passed |
| server billing, procedures, permissions; server-admin fleet; `tools/{seed,checks,bundle}` | 4,182 passed |
| browser: access-rules, builder-schema, builder-roles, a11y/access | 9 passed |

## First load

| Tree | kB |
| --- | --- |
| main 5656e4d24a, five builds in a clean worktree | 340.61 to 340.63, median **340.62** |
| the joined tree, three builds | 340.46 to 340.49 |

Before this merge the track stood at 349.86 kB: main's cut (the library of the messages and the code of the PDF load on demand) brings 9.4 kB. The limit is 350 kB; what binds the steps now is main plus their allowance. Corrected: `TUI02-DESIGN.md`, the briefs S08b (main has done its item on the PDF's code), S09, S11, S12b, S13, S14, S16, S17, S18, two places of `plan.json`, `MEASURED`.

## For the second reviewer

`packages/builder/src/schema-editor/FieldForm.tsx`, `packages/builder/src/schema-editor/TagsEditor.tsx`, `packages/builder/test/schema-editor/field-tags.test.tsx`, `packages/server/test/billing/advance-notices.test.ts`, `packages/server/test/billing/advance-notices.slow.test.ts`, `packages/server-admin/test/fleet/alert-rules.test.ts`, `tools/contract-frozen.json`. No code of isolation, sign-in or permissions was joined by hand.

## Review

Independent review of the merge at d3c64d0596: APPROVED, with two lows in `FieldForm.tsx`: the focus after a stale refusal in the form that adds a field, and a focus given back more than once. Both are repaired with TUI02S08b (its report, "Addition").
