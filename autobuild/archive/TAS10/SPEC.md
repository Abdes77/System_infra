# Spec of track TAS10: a screen made of blocks

Part 46, the assistant (`docs/design/part-46.md`; read D14, D15, 4.6). A screen is data: a title and a tree of existing blocks. This track describes it, checks it for the person who asks, trims it for another person and draws it. It knows
neither the assistant nor sharing. Needs: nothing. No migration (4650 to 4659 are reserved).
Step ids `TAS10S01` and on. Branch `claude/final-build-tas10`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- `BlockNode` (`docs/contracts/configuration.md` 2.6): `{ id, type, v, settings, on?, visibleWhen?, roles?, children?, slots? }`.
- The blocks: `packages/blocks/src/standard.ts`; their settings for the server: `packages/server/src/ai/block-catalogue.json` (made by `pnpm ai:catalogue`), checked by the function behind the issue `block_settings` in `ai/builder-help.ts` (lines 218 to 250). The server may not import `@erp/blocks`.
- What a user may see: `ctx.config` (`resolveConfig`): `recordTypes` with only the visible fields, `views`, `pages`. `ctx.policy.types[typeId].read.allow`; a type the user may only create is in `config.recordTypes` too, so both are checked (as `readableType` in T13D's `ai/parts.ts`).
- Drawing a page: `packages/runtime/src/render/`: `OpenPageProvider`, `BlockTree`, `PageView`; `ResolvedPage` of `@erp/config`. Blocks read through the hooks of `@erp/blocks`.
- Filters are JSON expressions: `parseExpr`, `conditionFields` (`packages/config/src/format/refs.ts`).

## Requirements

- **Q46.180 The shape.** `ScreenDoc`, its Zod schema `screenSchema` and `SCREEN_BLOCKS` in `packages/api-contract/src/schemas/screen.ts`, browser-safe; limits of design 4.6. Unknown members are refused.
- **Q46.181 Checking.** `checkScreen(ctx, input)` in `packages/server/src/assistant/screens.ts`, pure over the caller's configuration, policy and features: block type in the list and its feature on; settings valid by the catalogue; every record type readable; every field, in columns, grouping, measures, sorting and filters, visible to the caller and of that type; a view
  the caller has; no `on`, `visibleWhen`, `roles`; depth, count, size. New ids by `newId()`. Issues are `{ path, code }` and never say whether a hidden thing exists: unknown and hidden give the same `not_available`.
- **Q46.182 Which members of a block's settings mean what** is one table, `SCREEN_REFS`, per block type: type, field, view, filter, sorting, and **text** (every free text: captions, titles, labels); a test fails when a block of the list has a setting in the catalogue that the table does not know. A filter is walked with `conditionFields` and its literals are listed with the kind of field they are compared with.
- **Q46.183 A dry run.** `probeScreen(ctx, screen)`: runs each list and total once with limit 1 through the caller's store, at most 12, within 3 seconds; a refused query is an issue.
- **Q46.184 Trimming.** `trimScreen(ctx, screen, { dropText })`: takes out blocks and columns this viewer may not see, a whole block when its filter, grouping, measure **or sorting** uses a hidden field, and empty containers; counts what is gone. With `dropText` also: the title is emptied, `text` blocks go, every setting of kind text is emptied, and a block goes when a filter compares with free text or a number, or
  names a record that `getMany` of the viewer's store does not give back (choices, dates, yes/no, "me" and readable records stay). Its result always passes `checkScreen`.
- **Q46.185 The tools.** `screenTools`: `get_blocks({ types? })` (short descriptions and settings of the allowed blocks, at most 12,000 characters, only the features the tenant has) and `show_screen({ title, root })` (check, probe; issues back to the model, two tries), as plain tool definitions the assistant will register (TAS4).
- **Q46.186 Procedure** `screens.check({ screen }) → { screen, removed }`, effect `read`, feature `assistant.screens` (off): what the browser calls before it draws a stored screen, so a right taken away since then counts. Its row (`read`) in `assistant/rules/screens.ts` when TAS8 is in `main`; otherwise TAS8 adds it when it merges `main`.
- **Q46.187 Drawing.** `AnswerScreen({ screen })` in `packages/runtime/src/render/AnswerScreen.tsx`, lazily loaded: the title and the blocks through `BlockTree` as a page of its own that is in no navigation; events do nothing; a block that fails shows the existing error of a block. Text of a `text` block: headings, lists, bold only, never a link or picture. Plain look of the present design system.
- **Q46.188 Documents.** `docs/ARCHITECTURE.md`, `docs/BLOCKS.md` (what a screen may hold), `docs/HOWTO.md` ("Let a block be used in a screen"), `docs/DECISIONS.md`. Isolation inputs for the procedure.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Never shows what is hidden | generated screens over 6 roles: 0 hidden types or fields after `checkScreen` or `trimScreen`, 0 differences between "hidden" and "unknown", 0 orders by a hidden field, 0 free texts after `dropText`, of 5,000 | `pnpm test packages/server/test/assistant/screens.test.ts` |
| Time of check and probe | ≤ 20 ms and ≤ 300 ms at p95 for 12 blocks on the seeded tenant | the same, printed |
| K5, K7 | the start of the app unchanged | `pnpm kpi:k5`, `pnpm kpi:k7` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing: no place in the app shows a screen until TAS4 and TAS7.

## Independent review

Step S08, on Fable at high effort, before the merge: TAS4, TAS5 and TAS11 all stand on what this track lets a person see.

## Frozen clauses changed

None. A screen uses the page format and does not change it.

## Out of scope

Who makes the screen (TAS4), keeping (TAS11), sharing (TAS5); forms, buttons, chat; report and print blocks.

## Decisions taken by default

- Eight blocks that only show. A new block joins by a line in `SCREEN_BLOCKS` and in `SCREEN_REFS`.
- The browser checks again before drawing an old screen: rights may have changed.
- `trimScreen` asks the viewer's store for the records a screen names with and without `dropText` (plan review, A1): a right to one record can be taken away too.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| The look of a made screen, its title and its actions (keep, share) follow the mock-ups; until then as Q46.187 | `screens.check` |

## Step outline

Corrected by the plan review of 23 December 2026 (`autobuild/PLAN_REVIEW.md`). Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS10S01 | Shape and table of references | build | Q46.180, Q46.182. `pnpm test packages/api-contract packages/server/test/assistant/screens.test.ts` | opus, high | opus, high | Q46.180, Q46.182 |
| TAS10S02a | Test world, fixtures, server and blocks agree | test | Six roles with a hand-written list of what each sees; example blocks; the blocks' own schemas say the same as the files. The same suite, `pnpm test packages/blocks/test/screen-settings.test.ts` | opus, high | opus, high | Q46.181, Q46.182 |
| TAS10S02b | Checking | build | `checkScreen` with a case per rule. The same suite | opus, high | opus, high | Q46.181 |
| TAS10S03 | Trimming | build | `trimScreen`, generated screens. The same suite | opus, high | opus, high | Q46.184 |
| TAS10S04 | Dry run and tools | build | `probeScreen`, `screenTools`. The same suite | opus, high | opus, high | Q46.183, Q46.185 |
| TAS10S05 | Procedure and key | build | `screens.check`, isolation input, feature. `pnpm kpi:k1 --gate` | opus, high | opus, high | Q46.186 |
| TAS10S06 | Drawing | build | `AnswerScreen`; test with every block of the list; hostile text. `pnpm test packages/runtime` | opus, high | opus, high | Q46.187 |
| TAS10S07 | Harden | harden | A read as someone who writes a hostile screen document. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TAS10S08 | Independent review | review | `checkScreen`, `trimScreen`, `SCREEN_REFS`, `probeScreen`: can a person see, count, order or read anything of what is hidden? Findings repaired, each with a case. `node tools/checks/findings.mjs --closed TAS10S08` | opus, high | **fable, high** | all |
| TAS10S09 | Acceptance | accept | `pnpm verify` (must exit 0), `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, and `pnpm accept:run --only <id> --strict` for `check:selftest`, `test:a11y`, `test:e2e`, each on its own | sonnet, medium | none | all |
| TAS10S10 | Documents | docs | Q46.188 | sonnet, medium | opus, high | Q46.188 |

Order: S01, S02a, S02b, S03; S04 after S03; S05 after S04; S06 after S02a; S07 to S10.
