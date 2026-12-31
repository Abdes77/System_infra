STATUS: DONE

Joins: `git show --remerge-diff a0c6b3e43` read for the code files. A script compared, for the 62 files both sides changed, every line of base, ours, main and merge, and every catalog key of `en` and `ar-XB`: no line and no key of either side is lost without a reason. What differs is what the conflicts joined by hand. Files that only one side changed are that side's, whole; so `fingerprint` in `packages/server/test/isolation/world.ts` is main's.
- `legalEntity`: in every list of field types this track touches (`FieldInput.tsx`, `FieldValue.tsx`, `tools/seed`; the import editor reads the types from `@erp/records`). New test: the editor fills every type but a file, and matches by every type that knows `in`, companies among them.
- Main's new limits, restore kinds and connection uses, `calendarBusy`, and a fake given back: nothing to join. This track has no such list, and no server test of its own before this step (its diff of `packages/server` is one generated file). Full verify is green.
- The three known failures: main's three import codes have their texts; `ShowOnlyContext.displayName` (a name for developer tools) is gone, so `"sideEffects": false` holds without an exception; the list of the gallery's features has the two of main.
- One `rereadType` (now in `packages/runtime/src/data/cache.ts`); `refreshImported` is gone.
- The two tests on side effects share `tools/bundle/test/import-effects.ts`; each keeps its own list of pure calls, and a class is still refused for `@erp/ui`.

Menu entries: open. `origin/main` is `b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26`; `registerShellEntries` is neither there nor in this branch. The table of the three entries in `autobuild/reports/TUI06S15b.md` stands unchanged.

Shell gzip: base 319.4 kB, now 320.17 kB
Browser seconds: 57.0
Verify: exit 0 in 3247.2 s

## Done when

- **The lines of this report**: each at the start of a line.
- **Full verify**: `erp_test` dropped, `pnpm db:setup`, `pnpm db:migrate`, then `pnpm verify` alone, 00:09 to 01:03 UTC: `verify: ok in 3247.2 s`, 97,631 passed, 63 skipped, none failed. After it only this report was written (the checksum of the diff is the same before and after).
- **Plan's checks**: `pnpm kpi:k6 --gate` exit 0 (navigation p95 62.4 ms, `warm-start.spec.ts` green, so order 407 did not show); the size check gives 320.17 against at most 320.4; `node tools/checks/frozen.mjs --reviewed` exit 0; `--only typecheck`, `lint`, `check` exit 0. The two test lists were not run again as lists: verify holds all their files.
- **`docs/DECISIONS.md`**: seven lines `- TUI06S15c:`.

## Points of the brief

- **2, answer screens**: `convertMoney: plain` for the four blocks. The test takes only `true` and `false`, and a hidden amount is refused in the same words with and without the switch. `packages/server/test/assistant` passes whole. The other rows of f9a35d800 are under "Deviations".
- **3, "Add rate"**: a missing `note` keeps the stored one, `''` clears it, a new row stores `''`. It is a `coalesce` inside the upsert, so the note is read under the row lock, also when two people make the same row at once. Tests on the real database: kept (audit row `[x, x]`), cleared, new, two writers at once, another tenant's row neither read nor changed. The rule is in `docs/design/part-14.md` 4.2.
- **5, size**: the merge built to 320.82 kB. `import-jobs.ts` now loads when a list shows its import button; `use-import-jobs.ts` stays in the first load. A start whose code cannot be loaded, or whose user or page is gone when it arrives, sends nothing and says so. Main itself, built today in a scratch copy, gives 319.80 kB, not the 319.4 it recorded. **0.23 kB is left to the limit.**
- **6, time**: three runs of the four files together, in seconds. Nothing was shortened.

| File | 1 | 2 | 3 |
|---|---|---|---|
| `e2e/money-settings.spec.ts` | 10.8 | 10.6 | 10.2 |
| `e2e/extras/csv.spec.ts`, the 1,000 rows | 13.0 | 10.9 | 15.3 |
| `e2e/data-from-outside.spec.ts` | 20.8 | 17.9 | 18.0 |
| `e2e/a11y/data-in.spec.ts` | 14.9 | 13.5 | 13.5 |
| Sum | 59.5 | 52.9 | 57.0 |

- **7, order 449**: confirmed. The track's diff of `packages/server` before this step is `src/ai/block-catalogue.json` only, so it built no procedure that answers about a draft. This step built none either.

Repairs:
- `money.rates.set` erased a note that was not sent.
- Texts for `invalid_answer` (imports and "Try it"), `unknown_entity`, `archived_entity`. The test of "Try it" now reads the codes of `connectors/call.ts` too.
- `import-jobs.ts` out of the first load, with five tests of the way there (`packages/runtime/test/data/use-import-jobs.test.tsx`). The four tests of `e2e/extras/csv.spec.ts` pass with it.
- The fake API of `currencies.test.tsx` and a comment in `HandRates.tsx` said that the server empties a note that is not sent; both follow the new rule.

Proof: nine planted faults, one at a time, each taken out again. Eight were caught by a test: note not kept, `''` ignored, `convertMoney` refused, the check for a user who is gone, following left out, the refresh at the end left out, an effect on import, a code without a text. One was not: without `tenant_id` in the read of the stored row all tests stay green, most likely because the database's row policy hides other tenants' rows by itself; I did not test the policy alone.

Open:
- Menu entries, above.
- The size margin of 0.23 kB: TUI06S16 can turn red through any small growth, also of main.
- `list.createLabel`, `detail.showDelete`, `tabs[].feature` in `screen-refs.ts` come with TUI09's blocks. Both branches change that table and its test: a join for whoever merges second.
- Of TUI06S15b, unchanged: two people setting the same day's rate (the later one wins), no command id on `records.importCsv`, an amount saved before `money.context` answered, entries of the person before in an open tab, and the smaller points listed there.

Plan changes needed:
- TUI06S16: none in what it asks; its numbers come from here (320.17 kB, 57.0 s).
- TUI06S17: the architecture section should name `use-import-jobs.ts` beside `import-jobs.ts` and when the second is loaded, and `tools/bundle/test/import-effects.ts`. The server half of "Add rate" is done, the menu entries are not.

Deviations:
- Point 2: TUI09 is not in main, but its three other settings were not taken. They do not exist in the blocks here, and `screens.test.ts` refuses a row the block catalogue does not have. The changes of f9a35d800 in the three files beside it test only those settings, so they were not taken either.
- `docs/KPI_LOG.md` has one row of this step; the row of a reading taken before the size repair was removed.

Skipped: nothing that needs an account or a key. Not run whole: the browser suite and `pnpm test:a11y` (TUI06S16).

Existing code (rule 14): searched in the repository only, all of it is specific to the platform. Loading on demand follows `packages/runtime/src/device/boot.ts`.
