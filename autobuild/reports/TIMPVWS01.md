STATUS: DONE

# TIMPVWS01 · The joints: one table type, the choice in a project, the state of a read

New: `packages/server/src/intake/connected/{state,ask,kind,reader}.ts` and `packages/server/test/intake/connected/{state,ask,joints}.test.ts`. Gone: `intake/sources/table.ts`. Nothing calls the new functions but `refuseUnlessFiles` (in `insertSource`), and no project of a connection can be made by a person yet.

## Done when

Command for the first two items, the one of the gate:
`node autobuild/steps/timpvw-gate.mjs tests --wait 540 <the eight files of the plan> 125 'round trip:' 'damaged:' 'marks:' 'swept:' 'largest:' 'deciding:' 'paced:' 'refused:' 'bounded:>=4' 'source:>=2' 'files refused:' 'reader:>=4'` → `197 tests passed`, `timpvw-gate tests ok`.

1. **state**: `round trip:` (3), `damaged:` (3), `marks:` (3), `swept:` (2), `largest:` (2), `deciding:` (2) pass.
   - `damaged:` walks every member of a full state and gives each six wrong values, and takes each required one out; a second test holds bounds and members that do not fit each other.
   - `largest:` measures both values as the check of the table does (`octet_length` of the `jsonb` text) in PostgreSQL.
   - `swept:` uses the sweep's own `marksOf`, with objects called `since`, `mark`, `at`, `objects`, `v`, `__proto__`, `constructor` and `toString`.
2. **ask and joints**: `paced:` (2), `refused:` (5), `bounded:` (9: the cursor just used; circles of 2, 3 and 57, also after other pages; too many pages; times nobody saved), `source:` (3, the limit of projects among them), `files refused:` (2, one through `intake.files.start`), `reader:` (6) pass, with `projects`, `uploads`, `table-types`, `microsoft-notices` and `airtable-harden`. The `known gap:` test of the lists is now `lists refused with the form … are asked again after 30 s and more, and end with quota_spent`; it expects `intake/connected/ask.ts` as the only caller of `askSource`. No other test of that file changed.
3. **Table type and sizes**: `intake/sources/table.ts` is gone; `grep -rn "sources/table" packages` finds nothing (exit 1). `git diff --numstat` (added, removed): `run.ts` 1 1, `define.ts` 1 1, `store.ts` 9 5, `uploads.ts` 2 0. The import moved up where the import order asks for it. The `paths` and `lines` checks of the plan are ok.
4. **static**: `node autobuild/steps/timpvw-gate.mjs static` → typecheck, lint and check each `exit 0`, `timpvw-gate static ok`.

No whole `pnpm verify` was run, as the brief asks.

Rule 14: nothing outside the repository was searched (platform-specific code), no package added, no file copied. Used from here: `askSource`, `nextWait`, `isoTime`, `cleanText`, `SOURCE_LIMITS`, `commitChange` and the insert of `createProject`, `zod` (already a dependency) for the shapes. The SPEC's table "Used, not built anew":
- Every server function it names is there, and so are `matchProfile`, `planFromProfile`, `profileSchema`, the kind `intake_project`, `oauth-accounts.tsx`, `kit.ts`, `long.ts` and `needles.ts`. I checked that they exist, not each one's behaviour.
- **Not true yet, one row:** "Page, frame, steps, following a run". `apps/client/src/views/settings/data-imports` and `useActiveRun` are not on this branch; they come with TIMPSC, for which the plan waits before S06a.

Deviations:
- `DECIDING_NOTICES` has six codes more than the brief, which asked to look for such: `rows_fewer`, `row_repeated`, `order_unsure` (Jobber), `rows_added` (Google Sheets), `subitems_not_given`, `subitems_not_compared` (monday.com). Reasons in `docs/DECISIONS.md`.
- `Asking` is declared in `state.ts` and exported by `ask.ts` too, so that the files do not import each other.
- Beyond the brief: `jsonOf` throws `ReadStateError` for a state `stateOf` would refuse; `askPage` answers `cursor_expired` for a place whose times lie more than a day and an hour ahead; `askPage` and `askAccount` throw a `TypeError` when `source` is not the opened one. `ask.ts` also exports `Listed`, `QueryOf`, `ItemOf`.

For the next steps:
- `objects` of the progress has exactly the keys of `order`: whoever sets `order` sets an entry `waiting` for each.
- Times are saved as `toISOString` writes them; any other form is refused.
- `beginObject` must not be called with `bySignature` for a connected source: it then writes `firstNew` or `replaced` into `progress`, which `stateOf` refuses.
- `askSource` does not hand on the wait a vendor asks for with a refusal (`Retry-After`), so a list waits by `nextWait` only; `readSlice` does respect it. Changing that needs `run.ts`, closed to this step.
- The bound of `RUN_STATE_MAX_BYTES` is proved for characters of up to four bytes. A vendor's cursor or keys made wholly of control characters take six bytes each and could go over it; `saveCursor` or `saveProgress` then refuses the save.
- `docs/ARCHITECTURE.md` still has a row for `sources/table.ts` (about line 12051); the file is outside this step's paths, so S08 should take the row out.

Skipped: none. Only fakes were used; there was no live check to run.
