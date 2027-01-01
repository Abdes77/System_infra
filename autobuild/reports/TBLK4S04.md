STATUS: DONE

`device`, `email` and `schedule` are declared as modules that keep their settings themselves, one file each in `packages/module-registry/src/settings`. Their six procedures stand on the list a browser may call by name, with the feature and the grant of the contract. No procedure, contract, table or page was touched.

## Done when

The last run of this step's tests was on the final code, together with `tools/modules`, `tools/test`, `tools/checks` and the settings tests of device and schedule: `Test Files 68 passed (68)`, `Tests 1747 passed (1747)`.

1. **packages/server/test/settings-module/bound-modules.test.ts** passes.
   - 500 seeded answers a module. The mode goes through `readDeviceSetting`, the rules through `readScheduleSettings` over stored JSON with missing, wrong and unknown members, the addresses through `cleanReplyTo`. The counts and the pause of `email` and the binding and Calendly part of `schedule` come from the generator. Every answer passes the contract's output schema.
   - `pick` gives each field a value it accepts as it is; `input` passes the contract's input schema and is the same document.
   - Limits and steps are compared number by number from -10 to 1000, options and defaults with the contract's.
2. **packages/module-registry/test/bound-modules.test.ts** passes: members of a newer server come back unchanged, also when a span was added, moved or taken away. For `email` see Deviations.
3. **packages/runtime/test/modules/bound-modules.test.tsx** passes: 500 answers a module through `pick`, the drafts and `input`; 20 drawn whole, saved without a change and after one. The button is disabled while nothing was typed, so the save without a change goes through the `saveAll` the block uses.
4. **Against the real procedures** (same file as 1): 12 documents a module written by hand, read and saved unchanged leave the same row; an old version is `CONFLICT` and writes nothing; a wrong address, a wrong zone, an end before its start and an overlap come back at their key and place.
5. **The two suites of attack cases** pass: `packages/server/test/isolation/part-60-bound-settings.test.ts` and `packages/permissions/test/matrix/part-60-bound-settings.test.ts`. Each refusal by name equals the one by hand, and rows, audit rows and events stay as they were. The `kpi:k1` and `kpi:k2` gates were not run, as the brief says.
6. **`moduleSettingsFor(ctx)`** throws `SettingKeptByModuleError` for each of the three (same file as 1).
7. **`pnpm settings:docs`, `pnpm modules:catalogue`, `pnpm i18n:test-language`**, run again: `cmp` of `docs/SETTINGS.md`, the client's `catalogue.json` and `ar-XB.json` found no difference.
8. **`bash autobuild/steps/tblk4.sh static`**: `typecheck, lint and check: green`. No file but this report changed after it. The whole run follows the review.

Also run: the test files that name the catalogue, the settings module or its texts, except those of `packages/einvoice` and `packages/script-sandbox`, with all of `packages/i18n` and `packages/settings-registry`: 78 files, 1849 tests, exit 0.

Shell: 329.09 kB, main 328.15 kB: 0.94 over it (at most 2.0). How much of it is this step's was not measured.
Rule 14: nothing searched, the step is platform-specific. Reused: the field builders and `defineBoundModule` of `@erp/settings-registry`, `problemsOfForm` of the runtime in the server's test.
NOT FROM BLOCKS: none

Deviations:
- **Addresses:** the table of the brief says "a text or nothing". The field is a plain text whose empty value means none, not `f.nullable`. `pick` shows '' for null and `input` sends null for an empty text. A nullable field would put a checkbox before each address, beside a help that says "Leave empty for none".
- **Newer members of `emailSettings.get`** are not sent back: they cannot be told from the counts, and the brief fixes what `set` gets. A member left out stays as stored. `device` and `schedule` send theirs back.
- **"Read-only support session":** the code has no such session; it has the rights of its member. Tested instead: a support session in a read-only workspace (reads; its write is `TENANT_READ_ONLY`) and one as a member without the grant (`FORBIDDEN`).
- **Names of the days** are `assistant:card.monday` and so on, the only place the catalog has them; the page of today uses `Intl`.
- **New texts:** only the three titles under `shell:moduleSettings.modules`. They repeat the titles of the pages, because the generator fixes that key.
- **packages/module-registry/test/settings.test.ts** (outside "Owns"): one case said that no module is bound yet. It now names the six procedures exactly.
- **Two helpers beside the tests:** `packages/module-registry/test/bound-documents.ts` and `packages/server/test/settings-module/bound-support.ts`.
- **Left as it is:** a comment in `apps/client/test/api-settings.test.ts` (line 41) says no shipped module is bound yet, which is no longer true. `apps` is frozen for this step; the test passes.

Skipped: none that needs an account or a key.
