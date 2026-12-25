STATUS: DONE

# TUI17S15b: the page Settings, Scheduling: the Calendly section

With the feature `schedule.calendly`, a member with `customize` connects Calendly through an existing connection, sees how it stands and disconnects it. Shell after: 322.54 kB (before this step 322.57, limit 325.26); the page's chunk `scheduling` is 8.74 kB.

## Built

- `apps/client/src/views/settings/scheduling/Calendly.tsx` and `calendly-model.ts` (new).
- `apps/client/src/views/settings/scheduling.tsx`: the section below the form, and the loader reads `connections.list` with the settings (only with `schedule.calendly`, `connectors.core` and the grant `config.edit.workflows`). A connect or disconnect replaces only the `calendly` part of the cached settings.
- `en.json` (`meetings.settings.calendly`): three new texts, `inactive`, `open`, `noRight`; `ar-XB.json` generated. The other texts were there from S15a.
- `apps/client/test/scheduling-calendly.test.tsx` (new).
- One line in `docs/DECISIONS.md`.

Calls of this step: `connections.list`, `schedule.calendly.connect`, `schedule.calendly.disconnect`, `schedule.settings.get`. None ends in `bind`, `valueOf`, `toString` or `toJSON`.

## Done when

1. `pnpm test --project browser apps/client/test/scheduling-calendly.test.tsx apps/client/test/scheduling.test.tsx packages/i18n`: `Test Files 3 passed (3)`, `Tests 79 passed (79)`. The new file alone: 34 passed. It runs on the real API client with a fake link and covers: no feature; no `connectors.core` (connected and not); no right to the connections; list loading and failed; no connection; a switched-off one; choosing and connecting; double press; each refusal; the connection gone; a lost answer (500, `TENANT_BUSY`, `SERVICE_UNAVAILABLE`) in both outcomes and with no read; disconnect confirmed and not, busy, refused, lost in both outcomes; typed hours stay and save with version 3 although the server's read says 9.
2. `pnpm typecheck`, `pnpm lint`, `pnpm check`: each exit 0 (lint prints warnings in other files only; `check ok`).

Also: `pnpm test --project browser apps/client/test/scheduling-model.test.ts apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx`: 3 files, 42 tests passed. `pnpm bundle:report`: shell 322.54 kB.

## Deviations

- vitest only with `--project browser`; `pnpm typecheck`, `lint`, `check` in place of `tools/verify.mjs` (as ordered). All three test paths of "Done when" are in the browser project.
- A member with `customize` but without `config.edit.workflows` cannot read the connections: the section says so, with no link and no call (the brief does not name this case).
- A switched-off Calendly connection gets its own sentence and link, not "There is no Calendly connection yet."
- The section stands below the form, so on the phone it follows the sticky "Save", which covers the hours and rules only.
- The last error is the one catalog sentence for every `errorCode`; the code itself is not shown.

## Existing code (rule 14)

No search: nothing generic. Parts of `@erp/ui` the shell already held (`Badge`, `Select`, `Dialog`, `Label`, `Alert`, `Button`), `Intl` for the time, `namesCause`, `issuesOf` and `refusalTextKey` of S15a. No new dependency, no copied file.

## Not checked

- No browser: the look and the sizes of the brief (only the classes are set), phone width, dark mode, right-to-left, keyboard order, screen reader, `pnpm test:a11y`, `pnpm test:e2e` (browser tests are S17b). The list of the `Select` was opened by keyboard in happy-dom only.
- Nothing against a real server or Calendly: the refusals in the tests are shaped as `packages/server/src/procedures/schedule.ts` raises them.
- The full `pnpm verify`, K1, K2, node-project tests.
- Not handled: a "Save" of the hours that is still out while a connect finishes can answer with the older Calendly state and show it until the settings are read again.

## Skipped

None.

## In the main tree (added by the orchestrator, 24 December 2026)

Built in a side worktree, applied here on top of the reviewed steps before it. Browser project, all of `packages/runtime/test`, `packages/blocks/test`, `packages/i18n` and `apps/client/test`: Test Files 206 passed (206); Tests 3378 passed (3378);

Shell before: 341.78 kB. Shell after: 341.73 kB. At most 335.53 (main at 3dc414200 is 331.53); numbers further up are from before main was merged.
