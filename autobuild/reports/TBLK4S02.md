STATUS: DONE

`useModuleSettings(module, params)` and `modules.settingsHref(module)` now answer in the runtime, for modules of the settings registry and for bound ones. `packages/runtime/src/data/module-settings.ts` is in the shell (which members there are); `module-settings/` is the chunk that holds the catalogue, the rights, both ways of keeping, the writing and the problems.

## Done when

1. **settings.test.tsx: both ways of keeping over a stand-in server that counts requests and keeps versions; TUI08's cases by the same name.** `pnpm test packages/runtime/test/modules packages/blocks/test/modules.test.tsx` on the final files: `Test Files 3 passed (3)`, `Tests 112 passed (112)`. It holds the cases about versions, lost, late and trimmed answers by TUI08's names, another user signing in (late read, late save, lost answer), `NOT_FOUND` at a save with the feature gone, `TENANT_READ_ONLY` with the stage changed, `constructor` asked and `__proto__` not, and a module only the server knows. Eight rules were taken out of the code one by one to see whether a test fails: six failed at once; for the other two (a read due when the right goes; an old read answering after the page was left) a case was added, and both fail now.
2. **No feature, no grant, a retired bound entry, a locked or missing entry; no write in a read-only stage.** In the same file, "without the right" (see Deviations for the missing entry).
3. **cost.test.tsx.** Its cases are unchanged (no line removed). A new case draws the four pages with the `modules` the runtime gives itself: the same requests, neither catalogue nor declarations loaded. A second one shows that loading the declarations would be seen.
4. **Shell.** See the line below.
5. **The gate's commands.** `tblk4.sh static`: `typecheck, lint and check: green`. `tblk4.sh gate packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace`: `Test Files 594 passed (594)`, `Tests 14737 passed (14737)`, exit 0, on the final code. `pnpm verify` was not run, as the brief says. No browser suite was run: nothing is drawn.

Shell: before 342.24 kB, after 342.86 kB (main 342.26; 0.6 over it, at most 2.0)
Rule 14: nothing searched, the step is platform-specific. Used what is installed: TanStack Query (cache, `hashKey` for comparing values), the runtime's own `later`, `askFor` and `ownCache`, `PROBLEM_CODES` of `@erp/ui/setting-field`.
NOT FROM BLOCKS: none (no screen in this step)

## Deviations

- **RuntimeDataProvider.tsx has a little more than import, memo and member:** three constants for the parts of `me` the memo hangs on, and `useSettingsLayer()`, without which `modules` could not become a new object when the catalogue arrives. `RuntimeApi` has `settings?`.
- **packages/blocks/src/modules.ts:** besides optional members, two existing constants are exported under the names `MODULE_ROWS_UNAVAILABLE` and `MODULE_ROW_UNAVAILABLE`, and the comment of `error` says that it may stand beside `ready` (values read before, a later read failed). No existing member's type changed, but for the optional last argument the brief asks for.
- **A missing entry in `me.shell.settings`** makes `settingsHref` null and sends nothing. `settings()` itself does not look at the menu: by "Reading" only the name, the feature and the grant decide, so a person who holds both still reads on a page of the company.
- **A rule of TUI08 that is not here:** after a save that succeeded the page read `me` again. The runtime reads its own `me` after the three refusals only; the app's follows by the event of TBLK4S02b.
- **Chosen where the brief is silent** (docs/DECISIONS.md): the code `BUSY` for another value while a write is on its way; an empty `current` when the newest value cannot be read; an issue of a bound module that meets no setting is in no `problems` when the module has several; `saveAll` keeps what it is not given.
- **pnpm-lock.yaml** was edited by hand (one workspace link), because a full resolution needs registry data that is not in the offline cache. `pnpm install --offline --frozen-lockfile` accepts it.

## Skipped

None.
