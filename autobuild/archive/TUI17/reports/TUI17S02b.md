STATUS: DONE

# TUI17S02b: three registered blocks, the runtime's two members, two namespaces

The step was built ahead of its turn in a second worktree, without the full verify, the K1 and K2 gates and the browser suite. The full verify was run afterwards in the main tree by the orchestrator: see "In the main tree" at the end.

## What exists now

- Blocks `inboxLeads`, `inboxConversation` and `meetings`, version 1, with their final settings, slot and events, registered in `standard.ts`; `block-catalogue.json` generated again (14 types).
- **The three components are not finished.** They show "not available" (the client cannot call it), "a type or field is missing", or "loading". With everything present they stay at "loading", because nothing is read yet. TUI17S06 builds `inboxLeads`, S07 to S12 `inboxConversation`, S13 and S14 `meetings`. `label`, `leadId`, `bookingId` and the slot `subject` are accepted but not drawn yet. Each component's head comment says so.
- `useInbox()` / `InboxAccess` and `useMeetings()` / `MeetingsAccess` in `@erp/blocks`; `BlockRuntime.inbox` and `.meetings`; `RuntimeApi.inbox`, `.schedule` and `.files`; `createInboxAccess`, `createMeetingsAccess`; `inboxPrefix`, `meetingsPrefix`.
- Catalog namespaces `inbox` and `meetings`, and the builder's three block names.
- No control exists yet that could need a right; `mayCustomize` stays in both types for later steps.

## Done when

1. `pnpm test packages/blocks/test packages/i18n packages/runtime/test tools/ai/test/block-catalogue.test.ts`

       Test Files  100 passed (100)
            Tests  1495 passed (1495)

   `packages/runtime/test/inbox/provider.test.tsx`: members absent without the feature and without the client's namespace; `ai`, `files`, `mayCustomize` follow `me`, also after a new answer; same object over a render with a client that answers every read anew; three states per block. `packages/blocks/test/inbox/definitions.test.ts`: feature, slot, events, settings accepted and refused.
2. `pnpm test:contract packages/blocks/test/contract`: `Test Files 4 passed (4)`, `Tests 28 passed (28)`. `node tools/checks/imports.mjs`: `imports ok: 4215 files, 21318 imports`, exit 0.
3. `pnpm bundle:report`: exit 0, `"shellKb": 322.05`, `"parserInShell": false`, `"parserFiles": []`.

   Shell after: 322.05 kB (321.26 before the track by the brief, not measured again here; limit 325.26).
4. Full `pnpm verify`: run by the orchestrator in the main tree, see the end.

Also run, all exit 0: `pnpm typecheck` (43 of 43 tasks), `pnpm lint`, `pnpm check` (`selftest ok: 227 fixtures of 37 checks`).
Neighbours: `pnpm test packages/builder/test packages/config/test/templates packages/print/test packages/formula/test/imports.test.ts packages/server/test/ai/builder-help.test.ts apps/client/test`: 111 files, 1602 tests passed.

In an earlier run of that last command `apps/client/test/page-data-builder.test.tsx` ("keeps the previous page visible until the builder and its draft are ready") failed once. It then passed three times alone and once in the full command, without a change to it or to what it tests. The machine was shared; the cause was not looked for.

## `@erp/formula/dates` and the parser

- An import of `../parse/index.ts` put into `packages/formula/src/values/dates.ts` made `packages/formula/test/imports.test.ts` fail with "entry src/dates.ts reaches src/parse/index.ts". Undone; the test passes again (11 of 11). So no test was missing. Line added to `docs/DECISIONS.md`.
- Nothing in the shell uses the entry yet, so the report above proves nothing about it. A second trial imported all six functions into `packages/runtime/src/data/meetings.ts` and built: `parserInShell` false, but **`shellKb` 326.8**. Undone.

## Plan note for S04 (and S05)

The dates entry costs about 4.7 kB when the shell loads it, which takes the shell over the track's limit of 325.26. S04 has to keep it out of the shell (for example loaded with the free times, or only from the blocks' own chunks), or the limit has to change. The trial imported all six functions; S04 needs three (`localParts`, `addDays`, `fromLocal`), which was not measured.

## Existing code (rule 14)

No search: glue over the platform's own contracts. Reused: `keyedType`, `REQUIRED_FIELD_KEYS`, `recordOperandSchema`, `textMap`, `browserTimeZone`, `mountBlock`. No file copied. `lucide-react` (`@erp/blocks`) and `@erp/formula` (`@erp/runtime`) are declared as the brief says; nothing imports them there yet.

Deviations:

- Import rule: `'dates'` added to `browserFormula.subs`, as the brief orders; it also applies to `packages/builder`, which shares the constant.
- `files` also needs the client's `files` namespace; the brief names only the feature.
- `timeZoneOfMember` is the browser's zone (`me` has none), and `UTC` when the browser names none.
- `inboxConversation` asks for the required fields of `lead`, `inbox_message` and `inbox_conversation`.
- Outside "Owns": `packages/builder/test/forms/settings-form.test.tsx` got a sample and an edit for each new block; it demands one for every registered block. New test file `packages/blocks/test/inbox/definitions.test.ts`.

Skipped:

- Full `pnpm verify`, K1, K2, `pnpm test:e2e`, `pnpm test:a11y`: ruled out for this worktree. No page holds the blocks yet (S16, S17a). No `docs/HUMAN_TODO.md` entry: nothing is needed from a person.

## In the main tree (added by the orchestrator, 24 December 2026)

Applied here after main (3dc414200) was merged in c61fee73c. Conflicts were settled by keeping both sides (namespaces, imports of the provider).

- First full verify: exit 1 in 2954 s, with other builders working on the same machine. One failure of 83,850 tests: `packages/intake/test/edge.test.ts` "edge: 100 tables share the work of reading the names of the types", over its 5 s limit. This track does not touch it; alone the file passes (107 of 107).
- Second full verify, on a rebuilt test database and with no other test or build beside it: 83,788 passed, 62 skipped.

Verify: exit 0 in 2023 s

All of `packages/server`'s tests ran in it. K1 and K2 as KPIs were not run.

Shell before: 331.53 kB (main 3dc414200 alone). Shell after: 332.34 kB. At most 335.53 by the rule of 24 December 2026 (`docs/DECISIONS.md`); the numbers further up are from before the merge.

Gates: the first stopped on protected files, because main was merged between the start of the step and its gate, so main's own changes counted as the step's; the step changed none of them. The second stopped on the size check, whose base was older than the merged main. The third stopped on the plan and the briefs, changed for that rule while the step was open. The code of the step is the same in all of them.
