STATUS: DONE

# TUI17S15a: the page Settings, Scheduling (hours, rules, setting up)

The page is built at `/settings/scheduling`. One part of "Done when" was not run, as ordered: the tests of `packages/api-contract` (a node project). Shell after: 322.57 kB (limit 325.26).

## Built

- `apps/client/src/views/settings/scheduling.tsx` and `scheduling/{model.ts,fields.tsx,hours.tsx,zone.tsx,numbers.tsx,setup.tsx,leave.tsx}`.
- `apps/client/src/router.tsx`: the route with its chunk and pending view in one block, one line in `addChildren`.
- `apps/client/src/api.ts`: the entry `bindSchedule` only (added to "Owns" by the orchestrator).
- `packages/api-contract/package.json`: the export `./schedule`.
- `en.json` (namespace `meetings`, `settings.*`) and `ar-XB.json` generated: `hours.intro`, `lengths.intro`, `limits.intro` (the brief's muted line under each `h2`), `zone.none`, `forbidden`, `notSetUp.stale`, `notSetUp.done`.
- Tests: `apps/client/test/scheduling.test.tsx`, `scheduling-model.test.ts`; one entry each in `page-data-settings.test.tsx` and `page-data-chunks.test.tsx`.

## Done when

1. `pnpm test --project browser apps/client/test/scheduling.test.tsx apps/client/test/scheduling-model.test.ts`: 2 files, 57 tests passed. They cover no right and no feature (not found, no call), load, each kind of field problem, copy to weekdays, closed day, no limit, save with the version, conflict and load new values, lost answer in both outcomes, leaving asked and not asked, set up then save without a conflict, issues in words.
2. `pnpm test --project browser apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/i18n`: 3 files, 30 tests passed. `packages/api-contract`: **not run** (node project; its set-up would close test tenants under another agent).
3. `pnpm typecheck`, `pnpm lint`, `pnpm check`: each exit 0 (lint prints the warnings it had elsewhere; none in this step's files).

Also: `pnpm test --project browser apps/client/test`: 29 files, 306 tests passed (the last run). Two earlier full runs failed: one test of `page-data-builder.test.tsx` (the file then passed three times alone), and 13 tests of `page-data-settings.test.tsx`, where the new entry's page module was not yet loaded; that test now takes it in with the router. The machine was loaded (load average up to 12).

## The bind that sent nothing (orchestrator's finding)

- Confirmed: `@orpc/client` 1.17.3 keeps `bind`, `valueOf`, `toString`, `toJSON` as JavaScript's own (`RECURSIVE_CLIENT_UNWRAP_KEYS`).
- The page calls `bindSchedule()`. The procedure and the contract are unchanged.
- `scheduling.test.tsx` now runs on the real client of `api.ts` with a fake `RPCLink` under it, and checks that a request `schedule.settings.bind` leaves.
- Tried once with `api.schedule.settings.bind()` put back: 5 tests failed ("expected [] to have a length of 1"), 31 passed. Undone.
- For the orchestrator: any other procedure with one of those four names has the same fault. `inbox.settings.bind` is the other track's (`bindInbox`).

## Size

`pnpm bundle:report`: client shell 322.57 kB; the page's chunk `scheduling` 7.42 kB, not in the shell.
A first build with the time zone list in `Popover` + `Command` gave 328.46 kB, over the limit: the bundler puts every used part of `@erp/ui` into the shell's chunk, whoever uses it. The list is therefore a dialog with a search field, made of parts the shell already holds. **This matters for later steps of the track: an `@erp/ui` part the shell does not hold yet grows the shell, also when only a lazy page uses it.**
The same build without the new route gave 322.3 kB (S05 reported 322.06).

## Deviations

- `bindSchedule` in `apps/client/src/api.ts` instead of `api.schedule.settings.bind()` (above; line in `docs/DECISIONS.md`).
- Time zone: a button that opens a dialog with a search field and the list; Enter takes the first match.
- Leaving: nothing asks on the way to `/login`, or to the same page.
- A stored setup that no longer fits (`schedule_binding_stale`, not named by the brief) says so and offers "Set up meetings" again; if that is refused, the missing things are named.
- "Saves with the version just read" after a bind holds while the stored rules are still those the page holds; when somebody else changed them, the save is a conflict.
- "Closed" is a checkbox per day; unchecking gives the day's earlier hours back (else 09:00 to 16:00). The end of a day is 23:59 at most, as the schema's time form allows. A fifth span cannot be added ("Add hours" goes at four); the model test and the server's `VALIDATION` cover the problem text.
- vitest only with `--project browser`; `pnpm typecheck`, `lint`, `check` in place of `tools/verify.mjs` (as ordered).

## Existing code (rule 14)

Nothing generic was written that needed a search: `scheduleRulesSchema` checks the form, `useBlocker` of the installed router guards leaving, `Intl` gives the zones and day names. No new dependency, no copied file.

## Not checked

- No browser: the look against boards 21 v2 and 25, phone width (the sticky "Save" above the bottom bar is tested only with a faked bar height), dark mode, right-to-left, keyboard order and screen reader, `pnpm test:a11y`, `pnpm test:e2e` (browser tests are S17b).
- `packages/api-contract` tests, the full `pnpm verify`, K1, K2.
- No menu entry leads to the page yet (asked of TUI01, SPEC section 7).

## Skipped

None.

## In the main tree (added by the orchestrator, 24 December 2026)

Built in a side worktree, applied here on top of the reviewed steps before it. Browser project, all of `packages/runtime/test`, `packages/blocks/test`, `packages/i18n` and `apps/client/test`: Test Files 205 passed (205); Tests 3332 passed (3332);

Shell before: 341.29 kB. Shell after: 341.78 kB. At most 335.53 (main at 3dc414200 is 331.53); numbers further up are from before main was merged.
