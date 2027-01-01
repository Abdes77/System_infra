STATUS: DONE

# TBLK2S05 · recordView, with inbox.leads

The maker `packages/server/src/module-views/record.ts` and the view `inbox.leads` (`views.inbox.leads`, feature `inbox.core`, no grant). The maker reads records through one `ctx.store.list` and nothing else.

## Done when

1. **records.test.ts**: `pnpm test packages/server/test/module-views`: `Test Files 6 passed (6)`, `Tests 200 passed (200)`; 26 of them are in `records.test.ts`.
   - **Records**: hidden by a role's rule, by a branch (`user.orgUnitsBelow`), in a preview as another role: in no row and in no cursor. Removed between two pages: gone, though its unread state is still there.
   - **A hidden field**: in `hidden`, not in `values`. Whole answers are compared: hidden, not marked, joined, a field's own id, a system name and an unknown name get the same bytes, in five forms of a filter and in a sort.
   - **Without the type**: `FORBIDDEN`, the same answer as the twin, whatever is asked. **Unbound and stale inbox**: the twin's answer, byte for byte.
   - **Join**: it gets only the store's rows without hidden values, and what it gives for another id is dropped.
2. **`lastMessageAt` hidden**: without a sort the view gives `VALIDATION`, `sort`, `unknown_column`, the same bytes as for an unknown column, and the twin refuses too. With `name` as sort it answers all pages, and neither the view's cursor nor the store's cursor inside it holds a time. The same check does find one in the admin's cursors. In the same file.
3. **twins.test.ts**: 260 rounds beside `inbox.leads.list`, seed 6023, each to its last page: nine people (one a support session, one a preview as another role), random filters and page sizes, 90 leads. Same rows, order, versions, values and ends of pages, or the same status and code. 80 more rounds sorted by name beside `records.list`. In the same command.
4. **Unchanged**: `git diff --stat -- packages/records packages/server/src/inbox docs/contracts 'packages/*/test/contract'` prints nothing. In `procedures/inbox.ts` one word changed: `asMember` is exported.
5. **The suites of S01 and the checks of S03**
   - The five inbox files of the brief: `Test Files 5 passed (5)`, `Tests 80 passed (80)`.
   - `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant packages/i18n packages/permissions`: `Test Files 115 passed (115)`, `Tests 23599 passed (23599)`.
   - The three `isolation/procedures*.test.ts`: `Test Files 3 passed (3)`, `Tests 1321 passed (1321)`.
   - `module-catalogue ok: 7 names for client, 0 names for staff, as declared`; `assistant-actions ok: 353 procedures have a row`; `pnpm check:contract` and `pnpm check:imports` exit 0.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Lint has the 61 warnings and 45 infos it had. `pnpm verify` was not run, as the brief says.

**Wider run**, for the context and the assistant's door, which changed: `packages/server/test/ai packages/runtime/test/modules packages/blocks/test/contract packages/server-admin/test/contract`: 46 files, 1,469 tests passed. `packages/blocks/test/modules.test.tsx` and the `module-call` tests of both apps: 43 passed.

**Faults put in by hand**, ten, each found by `records.test.ts` and taken out again: hidden fields not taken out, the kind of a field not compared, a hidden default sort answered by id, no check of the read right, `where` dropped beside a filter, the carried cursor not checked, the store's code passed on, no state of a lead as null, the twin's refusal not used, and raw records given to `join`.

## What the view leaves out

- `unreadOnly`, as the brief says, and all of the record but its eight columns (e-mail, phone, owner and the rest).
- **One value differs in form**: a lead without channels has `null` in `channels`, as its record has none, where the twin writes `[]`. The test compares with the record in the twin's answer, and holds the twin's list to it.

## For the next steps

- **A later `recordView`**: `join` is `{ columns, read }`, and `where` is a condition over columns. The assistant's row takes `grounds: toldGrounds`.
- **S09**: `packages/server/test/module-views/inbox.ts` makes a workspace with a bound inbox and people with a rule, a branch and hidden fields.
- **S06**: `rowAnswers` takes `can` alone and gives `hiddenOf(names)`. `preparedRowsHandler` serves a maker that has to read something to know what is hidden.

## Deviations:

- **`join` names its columns.** With a bare function the server could not know at start which columns are joined, so it could not refuse `sort` or `filter` on one.
- **No params.** `channel` and `assignee` are simply filters, so `channels` is marked `filter` too.
- **`name` is the field the inbox is bound to**, not whatever the type's `labelFieldId` says. They are the same in the template, and the inbox block shows the bound one.
- **What a person sees comes from `ctx.policy` and `ctx.schema`**, which the store was made with, not from `config.recordTypes`.
- **Grounds of the assistant.** A view's rows do not say their record type, so the grounds of the twin could not be made from the answer. `recordView` tells type and ids through `RequestContext.tellRecords`, which only `runAction` sets. This touched `assistant/run.ts`, `assistant/rules/{types,grounds}.ts` and `middleware/context.ts`. When nothing was told, the answer is `overflow`.
- **Other files outside "Owns"**: `query.ts` (option `carriesCursor`), `handler.ts`, `one.ts`, `rules.test.ts` and `grounds.test.ts` of the assistant, `support.ts` of the view tests (`compareTwins` now compares versions and the expected hidden columns), `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

NOT FROM BLOCKS: none; the step has no screen.

Searched and used (rule 14): nothing here is a generic format or protocol, so no search was made. The record store, its cursor, `boundInbox`, `leadStates` and `asMember` are reused.

Skipped: none.
