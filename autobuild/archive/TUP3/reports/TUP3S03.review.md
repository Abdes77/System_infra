# Review of TUP3S03

One finding, in a test; the product code needed no change.

Ran: `pnpm test` of `personal/pages`, `pages-part`, `matrix`, `forget`, `packages/api-contract/test`, `packages/server/test/share` and `api-keys/access` in one call: exit 0, 34 files, 864 tests passed. `pnpm test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test`: exit 0, 62 files, 2374 passed. `pnpm test:contract` with the three isolation files: exit 0, 3 files, 1314 passed. `assistant-actions.mjs --only-groups=personal` and `personal-tables.mjs`: ok. After the repair: `pages.test.ts` alone 35 passed; `verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok. No whole run was made, as the brief says for the reviewer.
Planted: 18 faults, one at a time, each run with `pages.test.ts` and `matrix.test.ts` (those in the assistant's rows with `card.test.ts`, one also with `rules.test.ts`); the code was put back after each, and `git diff --stat` shows only the repaired test and the orchestrator's `autobuild/state.json`. The list is below.
Callers: `createOwnPage`, `updateOwnPage`, `removeOwnPage`, `StalePageError` are used by `procedures/personal/pages.ts` alone; `listOwnPages` by it and by `ownPages`, which only `personal/parts/pages.ts` (the start of the app) uses and which still answers no `version`; `forgetPages` by the same part, unchanged. `typedText` and `typedLines` have the callers `screens-shared.ts` and (the first) `procedures/personal/pages.ts`; the moved text is the same as before. The kind `ownPage` is used by `rules/personal.ts` alone and named in `names.ts`; the two new `IDS_SHOWN` entries by `card.ts`. `whileHeld` and `elsewhere` of `held.ts` by the two test files of the pages.
Read: the brief, the whole diff, `personal/caller.ts`, `makers.ts`, `forget.ts`, `packages/db/src/personal.ts`, the migration of the table, `commitChange`, `checkScreen`, `insertShare`, `store-errors.ts`, the assistant's `decide.ts`, `run.ts`, `card.ts`, `screen-rows.ts`, `names.ts`, and the matrix. The assistant's three rows that save: nothing lets it keep, change or remove a page unasked. All three are `always`; `decide` answers `run` for a saving row only when its class is `write`, `approves` in `run.ts` refuses `none` and `permit` for `always`, and none of the rows has `covers`. A colleague's page id hides the card.

## Findings

1. **Medium, test, repaired.** The brief's fault "the renumbering without `order by id for update`" (both words gone) stayed green: 56 of 56 passed. The case that should catch it held the page with the lowest id while another one moved, but that page got a new number too, so the renumbering itself waited for it, and whether other pages were locked by then depended on the order PostgreSQL chose to write them in. Added to the same case in `packages/server/test/personal/pages.test.ts`: the held page stands first and keeps its number, so only the reading `for update` can wait for it. Afterwards red in two runs of two each: without both, without `for update`, without `order by id`, and with `order by id desc`.

No other finding. Not a finding, but seen: `PERSONAL_LIMITS.pageBytes` equals `SCREEN_LIMITS.bytes`, so `checkScreen` refuses a page over 32,768 bytes first, with the same path and code. The handler's own check does nothing until one of the two limits changes; the brief asks for it, and it stays.

## Planted faults

| Fault | Red tests |
| --- | --- |
| the input stored instead of the checked screen | 2 |
| the search for `commandId` without the user | 2 |
| the issues reported before the search | 2 |
| the count before `markPersonal` | 1 |
| `markPersonal` after the change | 2 |
| the renumbering without `order by id for update` | 0, after the repair 1 |
| the same without `for update` alone | after the repair 1 |
| the same without `order by id` alone | after the repair 1 |
| the same with `order by id desc` | 1, after the repair 1 |
| PostgreSQL's own error passed on | 1 |
| the title in the event | 2 |
| own: `remove` asks `personalCaller` for `read` (a support session could delete) | 1 |
| own: a stale version passes when a place is given | 1 |
| own: `jsonbHolds` left out | 1 |
| own: the renumbering ignores the order of the menu | 1 |
| own: the assistant's `remove` is `write` instead of `always` | 2 |
| own: title and place left off the card | 2 |
| own: twice `pageBytes` allowed | 0: changes nothing a caller can see (above) |

No frozen contract file was changed, and no path the builder was not allowed to change. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
