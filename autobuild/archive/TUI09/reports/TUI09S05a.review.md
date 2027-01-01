# TUI09S05a review · Calendar: two faults, a source nobody may read and a phone that scrolls sideways

No changes needed.

No file outside this report was changed, so the full verify was not repeated: `node autobuild/steps/tui09-checks.mjs verified TUI09S05a` says the builder's log is of the code as it is now (exit 0 in 2133 s). The step changed no frozen contract file, copied no file and added no dependency.

## Still open, for the track session

1. **Fault 1 is not repaired (medium).** A calendar whose only source the resolver takes out still says "This block cannot be shown: its settings could not be upgraded." I reproduced it: type not readable, start hidden, end hidden, filter field hidden, and also two sources that both go. The builder's reason holds: the block and the builder's save check use the same schema, and `definition.test.ts` has `{ sources: [] }` refused. The brief allows this outcome; the change proposed under `Resolve:` waits for the agreement with the chain session.
2. **The page scrolls sideways at 768 px (medium, not this step's code).** With the sidebar shown: 162 px in month and week, 256 px in agenda with very long titles. At 640 px and 1280 px it is 0. Likely cause, read and not proven by a change: `packages/ui/src/layout/app-shell.tsx:568` gives the content column `min-w-0` only when there is no sidebar, so any wide block could do the same. That file belongs to track TUI01. The step's own widths, 390 and 320 px, are 0.
3. **Entries of the agenda are 28 px high on a phone, and the two items of an entry's menu 32 px (low).** QU09.20 asks for 36 px. Both are older than this step; TUI09S05 kept entries low on purpose, and its review accepted that. The entries in the new list of an open day are 36 px.
4. **The new browser spec is over its 5 s when run alone on a cold server (low).** The builder says about 6 s. In the "Done when" command I measured 2.8 s. The gate of this step does not measure it.

Seen and left, the same on a desktop before this step: after a keyboard move takes an entry off its day, the focus falls to the page once the new rows arrive; a day left open opens again when the person returns to that month.

Ran:
- `pnpm test packages/blocks/test/calendar packages/blocks/test/standard.test.ts`, with `packages/blocks/test/hidden-settings.test.ts` and `packages/runtime/test/data/unpublished.test.tsx`: 15 files, 229 tests passed.
- `pnpm test:e2e e2e/calendar-phone.spec.ts e2e/blocks-calendar.spec.ts e2e/a11y/calendar.spec.ts`: 11 passed (46.7s).
- `node autobuild/steps/tui09-checks.mjs static`: typecheck, lint and check exit 0.
- `git grep` for a line that starts with `fc.assert(`: hits only outside this step (the output was cut at ten, all in `packages/experiment-rules/test`); not looked at further.
- Not run: the builder's red-first runs against the old code.

Tried (temporary tests and one temporary browser spec, all removed):
- Through `resolveConfig` and then the block: the five cases of the brief with one source; title hidden; read allowed without any other action; own records only; the same type twice with one hidden end; two sources that may be made but not read beside a readable one; two sources both gone. With a readable source left the calendar shows only that one and asks for nothing else.
- `Resolve:`, other blocks: `list.columns` with its only column hidden goes from valid to refused, as the report says. For `detail` and `form` I saw `sections: []` come out and be refused, but my starting settings were not complete ones. A chart grouped by a hidden field goes with its page.
- Month on a phone: an entry over two weeks opens under the right week from each of its days, and a drop from its last day moves it by the right number of days; 131 entries on a day; the open day loses its entries.
- Chromium at 280, 320, 390, 639, 640, 768 and 1280 px, English and right to left, month, open day, week and agenda, with 20 entries on today and titles of about 100 letters without a space: page 0 px everywhere except 768 px (point 2); up to 639 px the month fits its card and no count runs out of its button.
- At 390 px in both languages: Enter on an entry of the open day opens its menu, Escape gives the focus back to the entry. Looked at the pictures of the open day at 390, 320 and 768 px and of the agenda at 390 px.

Read:
- The whole diff; `Component.tsx`, `query.ts`, `phone.ts`, `definition.ts`, `settings.ts` and `move.ts` of the calendar; the test helpers; `prune`, `withoutSolo` and `trimBlocks` of `resolve.ts`; `migrateNode`; `KnownBlock` of `Boundary.tsx`.
- `visibleSources`, all callers: the component, `calendarNeeds` (`data`) and `calendarPrint`. All three now leave out a type that may not be read. The resolver sets `access` on every record type it gives.
- `usePhone`: used by `MonthGrid` only. `WeekdayHeaders`: month and week; the week does not pass `narrow`. `EntryButton`: month, week, agenda and the new list.
- `migrateNode`, other callers: the page prefetch and the print tree both catch the refused settings, so fault 1 shows only the sentence there is.
- The callers of `resolveConfig` and `resolvePreview` listed under `Resolve:` match the code.
- `e2e/calendar-phone.spec.ts`: every `page.`, locator and `expect(locator)` statement is awaited; the three `expect` calls without `await` compare plain values.
