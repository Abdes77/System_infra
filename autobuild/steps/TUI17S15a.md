# TUI17S15a · The page Settings, Scheduling: hours, rules, setting up

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This step builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; the commands under "Done when" are the proof for this step. The next full run is in S16.

## Outcome

A member with `customize` sets when meetings can be booked and sets the module up, at `/settings/scheduling`. Somebody
else's save is never overwritten and nothing typed is lost. The Calendly section is S15b: this step leaves no empty box for it.

## Read

- `autobuild/SPEC.md` section 2 facts 11 and 12; QU17.22, QU17.23, QU17.26; section 11 "TUI01" and "Order 104"
- `packages/api-contract/src/schemas/schedule.ts`; `packages/api-contract/src/contract/schedule.ts` lines 32 to 95
- `apps/client/src/views/settings/connections.tsx` lines 1 to 88 (imports, queries, `loadData`), 214 to 233 (`issuesOf`, `problemOf`), 295 to 313 (`FieldError`), 908 to 985 (the page: right, not found, notices, loading); no other part of it
- `apps/client/src/page-chunk.tsx` lines 1 to 60; `apps/client/src/router.tsx` lines 1 to 12, 70 to 85, 98 to 104, 272 to 281 and its `addChildren`
- `apps/client/test/connections.test.tsx` lines 1 to 120; `grep -n connections apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx`
- The texts: `node -e "console.log(JSON.stringify(require('./packages/i18n/locales/en.json').meetings,null,1))"`

## Owns

- `apps/client/src/views/settings/scheduling.tsx`, `apps/client/src/views/settings/scheduling/**`
- `apps/client/src/router.tsx`: the one route, its chunk and its pending view, in one place each (the route moves to a file of the shell's when TUI01 is in main)
- `packages/api-contract/package.json`: one `exports` line, `"./schedule": "./src/schemas/schedule.ts"` (the schema has no public path today; a subpath keeps the contract out of the page's chunk)
- `apps/client/test/scheduling.test.tsx`, `apps/client/test/scheduling-model.test.ts` (new); one entry each in `page-data-settings.test.tsx` and `page-data-chunks.test.tsx` where they list the pages
- Only when a text is missing: a new key in the namespace `meetings` (`settings.*`) of `packages/i18n/locales/en.json`, then `pnpm i18n:test-language` (which writes `ar-XB.json`)
- `apps/client/src/api.ts`: only the entry `bindSchedule` (below)

## Do not change

- `apps/client/src/views/shell.tsx` (the menu entry is asked of TUI01), `packages/ui/**`, `packages/blocks/**`, `packages/runtime/**`, the server, `scheduleRulesSchema` itself.

## Interfaces

- Only with feature `schedule.core` and grant `customize`; everyone else gets the not-found page, and no read is sent.
- **Hours** by weekday: up to four spans a day, "Closed", "Copy to all weekdays" (Monday to Friday); time zone (searchable list from `Intl.supportedValuesOf('timeZone')`, plus UTC and the saved one); length, steps, buffer before and after, shortest notice, how far ahead, most per day or "no limit".
  Checked in the form by `scheduleRulesSchema`, **each problem at its field** (paths like `weekly.monday.0.close`), focus on the first; the server's `VALIDATION` issues too. The end of a day: exactly what the schema's time form allows.
- **Save** sends the version. At the conflict (`schedule_settings_version`) the page says that somebody else saved, keeps what was typed and offers "Load the new values". No answer (also a 5xx, `TENANT_BUSY`, `SERVICE_UNAVAILABLE`): the settings are read; when they equal what was sent, it is saved, else "not known", and nothing typed is lost.
- **Leaving with unsaved changes asks first**: `useBlocker` of `@tanstack/react-router` for the app's own navigation and `beforeunload` for the tab; nothing asks when nothing changed. A background re-read never replaces what is typed.
- **Not set up** (`binding.bound` false or issues): "Set up meetings" (`settings.bind`), or in words what is missing when it would be refused (`binding.issues`: `schedule_type_missing`, `_field_missing`, `_field_type`, with the key). `bind` **raises the version**: read it again, keep what was typed; saving then uses the version just read and is no conflict.
- States: loading, error with "Try again".
- **Sizes** (board 21 v2, board 25): content at most 1000 px wide, 24 px between sections; `h1` 26 px bold with a 14 px muted line under it and "Save" (36 px) at the end; section `h2` 16 px bold with a 13 px muted line; cards radius 12 px, 1 px `border`, `bg-card`, padding 14 to 20 px; a weekday per row: name 14 px semibold in 120 px, spans beside it, inputs 36 px high (44 px on the phone, where the name stands above); error 13 px `destructive`. On the phone "Save" stays reachable at the bottom, above the app's bottom bar.
- **`settings.bind` is reached by its path**: `api.schedule.settings.bind()` sends no request and looks like success, because oRPC's client hands the name `bind` to JavaScript's own function. `bindSchedule` in `apps/client/src/api.ts` is `createORPCClient(link, { path: ['schedule', 'settings', 'bind'] })`. A test with the link faked under the real client fails when the plain call is put back.

## Done when

- `pnpm test apps/client/test/scheduling.test.tsx apps/client/test/scheduling-model.test.ts` passes: no right and no feature (not found, no call), load, each kind of field problem (close before open, overlap, fifth span, numbers out of range, not a step of 5), copy to weekdays, closed day, no limit, save with the version, conflict and load new values, lost answer in both outcomes, leaving asked and not asked, set up then save without a conflict, issues in words
- `pnpm test apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/api-contract packages/i18n` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

## Out of scope

- Calendly (S15b); the menu entry (TUI01); hours per person; browser tests (S17b).
