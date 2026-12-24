# TUI17, review of the merge of main (c4f5e9277: track e2318f1ce, main 1a4435b2d)

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

The merge itself is right: nothing of main and nothing of the track was lost. Two faults showed when both ran together, and two gaps in the tests of the seed. All four are repaired here. One thing stays open: five browser tests of the device copy are red, on main alone as well.
Nothing is committed. No frozen contract file changed.

## Found and repaired

1. **Medium, made by the merge: a browser test of main was red every time.** `e2e/extras/puck.spec.ts`, "drag a text block above the first block of the dashboard" (3 of 3 runs red). The visual editor now offers 14 kinds of block instead of 11, so "Text", the last of the list, begins at 934 px while the editor ends at 794. The list scrolls; the test pressed beside it. The product is right, the test was not: it now scrolls the list to "Text" as a person would, and asks that "Text" is wholly and the first block at least partly on the screen before it drags. No assertion was dropped. Green 2 of 2 alone and in the full run.
2. **Medium, of the track, not of the merge: on a phone, a lead opened a second time from a scrolled list showed its beginning,** with the newest message behind the reply (Tomasz on the seeded acme: message at 783 to 883 px, reply from 587). A conversation that was kept is drawn at once, while the browser still stands where the list was scrolled to. `useOpenAtEnd` took that for a scroll of the member and gave up. The phone test never saw it, because its lead needs no scrolling with eight leads.
   Repair: `open-at-end.ts` counts the place from the top of the page when the conversation is drawn at once. Tests: three new ones in `open-at-end.test.tsx` (the fault; a member who scrolled while it was read; a page with much above it), and the phone test in `e2e/inbox.spec.ts` now goes back to a scrolled list. With the old code the first new one and the phone test are red.
3. **Low: main's features of globex had no test.** Without `ai.builder` and `records.formulas` in the seed, every test stayed green.
4. **Low: acme's generic records had no real test.** With them made after all, only the phone test went red, and only through fault 2.
   Repair of 3 and 4: the existing test "sign-in works and me.get returns the tenant" in `e2e/smoke.spec.ts` now also asks that acme and globex have the features the seed gives only to them, and that generic records of the four types of the inbox and the meetings are in globex and not in acme. About 1.3 s more; no new browser test, so the floors of S20 stay as planned.

## Planted faults, each taken out again

| Fault | Caught by |
| --- | --- |
| tenant `basic` on the plan `standard` | `e2e/extras/csv.spec.ts`, `pdf.spec.ts` ("a workspace without the feature"); no test of `tools/seed` |
| gallery without `design.packs` | `e2e/design-pickers.spec.ts` |
| globex without `ai.builder` | nothing before; now `e2e/smoke.spec.ts` |
| acme's generic records of the four inbox types made | by accident before (see 4); now `e2e/smoke.spec.ts` |
| acme's second override replaces the first (the inbox features are gone) | `e2e/smoke.spec.ts`, as it is now |
| import rule without `dates` of the formula package (track) | `pnpm check:imports` |
| import rule without `@erp/intake` for the server (main) | `pnpm check:imports` |

## Judged and found right

- **The eight files both sides changed.** Each difference to main is the track's and each difference to the track is main's. The two catalogs hold every key of both sides with its text and no other (compared key by key). In `tools/seed/index.mjs` the plan `basic`, its tenant and the features for globex and the gallery are there, beside the inbox demo and the names. No other file differs from the side that changed it.
- **The assistant's table `SCREEN_REFS`.** It needs no row for the three new blocks: `SCREEN_BLOCKS` does not name them, so the assistant can put none of them on a screen, and `screens.test.ts` holds table and catalogue together. That file, the engine of experiments and the lint rules were already in the track before this merge; main changed none of them since.
- **The builder's AI help** is on in globex only, and offers only blocks whose feature is on: none of the inbox or the meetings there.
- **The formula editor** adds texts and a provider around the builder; the track's blocks and pages do not touch it.
- **Record counts.** On a new database: acme 80 generic records, 84 messages, 2 meetings; globex and basic 120 each; gallery 30. The second run makes nothing. The tests that main moved from globex to basic and the gallery hold.
- **Size of the shell:** 321.65 kB against 319.62 kB of main 1a4435b2d, measured the same way: 2.03 of the 4 kB allowed. Read before repair 2, whose file is not in the shell. For S20 the limit at this main is 323.62 kB (its brief still says 323.4).

## Open

- **For the keeper of main: five browser tests of the device copy are red, on pure main 1a4435b2d as well,** so neither the merge nor the track is the cause.
  - `e2e/device/warm-start.spec.ts`, all three: in the full run, alone, and twice on main. The entry `config` never reaches the copy (45 s).
  - `e2e/device/wipe.spec.ts` 267 (180 s) and 285 ("an empty device copy"): in the full run and on main; not run alone on this branch.
  - What is known: lists are stored; `me` and `config` were not within 12 s in a probe on main. The configuration is 57 kB, so no size limit. A built `apps/client/dist` is not the cause.
  - Not known: the cause, and whether it is this machine (no internet here) or main. S20 runs these tests.
- **Red once on its time limit:** `e2e/device/settings.spec.ts` "the admin keeps nothing on devices", at its 30 s in the full run; run once more it passed in 20.0 s (20.5 s on main).
- **Low:** the test of a wrong plan for `basic` is only in the browser suite.

## Changed files

- `packages/blocks/src/blocks/inboxConversation/open-at-end.ts`
- `packages/blocks/test/inboxConversation/open-at-end.test.tsx`
- `e2e/inbox.spec.ts`
- `e2e/extras/puck.spec.ts`
- `e2e/smoke.spec.ts`
- `autobuild/reports/TUI17-merge.review.md`

## What was run

All in this worktree through the side network and its own database (7722776204609520497), one after the other. "After" means with the repairs.

| Command | Result |
| --- | --- |
| `pnpm typecheck` | 48 of 48; run anew with an empty cache, since the first run was only replayed from the cache shared between worktrees. After: 48 of 48 |
| `pnpm lint`, `pnpm check` | exit 0 before and after |
| `packages/server/test/assistant/screens.test.ts` | 317 passed |
| `tools/seed` | 47 passed; after, with `packages/blocks/test/inboxConversation`: 156 passed |
| `pnpm seed`, twice, and once more after | `basic` got its 120 records the first time, nothing new the second and third |
| `pnpm test --project browser packages/blocks packages/runtime packages/i18n apps/client packages/builder` | 3,999 passed, before the repairs |
| `packages/blocks/test/inboxConversation packages/runtime/test/inbox` | after: 638 passed |
| node tests of `packages/server/test/{assistant,inbox,schedule}`, `packages/config/test/templates`, `isolation/inbox` and `isolation/schedule` | 1,847 passed |
| node tests of `procedures/inbox*` and `schedule*`, `ai`, `ai-eval`, `intake`, `billing-stage`, `crm-template-reach`, the permission matrix, `contract.test.ts` of the API, `tools/ai`, `tools/dev`, the KPI of intake, the formula editor | 17,423 passed |
| `pnpm test:e2e` for inbox, crm, home, navigation, rtl, design-pickers, csv, pdf, puck, admin/tenants, blocks-calendar, builder-gates, builder-page, dialog-place, a11y/inbox | 44 passed, 1 failed (fault 1) |
| `pnpm test:e2e`, the whole suite, after | 193 passed, 6 failed, all in `e2e/device` (see "Open"); 38.5 minutes |
| `e2e/device` on a copy of pure main 1a4435b2d | warm-start 3 of 3 red, twice; wipe 2 of 7 red; settings green |
| `pnpm bundle:report`, here and on that copy | 321.65 and 319.62 kB |

Twelve repeats of the phone test on one database were 11 times red. That says nothing: each run adds a message to the same lead, which the test does not expect.

## What was read

- The differences of the eight common files in both directions; main's changes to `e2e`, `apps`, the builder, the seed, `features.ts` and the packages' lists; the files of the track's change by name, and of its code: the three blocks' definitions and settings, `open-at-end.ts`, `scroll.ts`, `opened.ts`, `keys.ts`, `cache.ts`, the provider's additions.
- `tools/seed`: `index.mjs`, `inbox-demo.mjs`, `platform.mjs` and the tests of the CRM seed, the inbox demo and the gallery.
- `screen-refs.ts`, the first part of `screens.test.ts`, `builder-help.ts` where it uses features; the specs named above and `e2e/device/helpers.ts`; the reviews of S17b and S19 in part, the brief of S20.

## Not checked

The full `pnpm verify`, K1, K2 (by order) and the other KPIs; the node and isolation tests not named above; main's intake code line by line; Safari, a real phone, a screen reader; the scroll of repair 2 above a bottom bar or in a window of a page; the device tests on the track before the merge and on another machine; the drag of fault 1 on pure main (that it passes there follows from the measured heights, it was not run).
