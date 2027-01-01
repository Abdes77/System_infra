STATUS: DONE

TWS1S08d "The website of a company that does not pay: a staff setting" (order 977, C45-6). The work is in the working tree, not committed.

Verify: exit 0 in 4674 s

(`.tmp/verify-TWS1S08d.out`: `verify: ok in 4674.4 s`, `VERIFY EXIT 0`; 3,326 test files passed, 41 skipped; 147,453 tests passed, 89 skipped; 30 December, 03:44 to 05:02 UTC. The first full run over main 79c123d8e2 and over the repair of S08c's review: nothing was red. The hash of the changes in packages, docs and tools was the same before and after.)

Before it `erp_test` was dropped, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone (65 passed). `pnpm db:migrate` reaches `erp_dev` only, so `erp_test` was still empty and `vacuum analyze` had nothing to do. I noticed that seconds after starting the verify, stopped that start, dropped `erp_test` again, let the start of one small test file migrate it (279 files), ran `vacuum analyze`, and started the run reported here. 0 test tenants before it; those of the run were not counted.

What was built:
- `packages/server/src/sites/settings.ts` (new): `sites.unpaid.website`, `until_shut` (default), `keep`, `until_restricted`; preset layer only, `staffOnly`.
- `serve.ts`: the gate asks the choice for `restricted` and `shut` only, after `closed` and before the site's status; `siteMode` `pages`; `why` `restricted`; `aroundSite` refuses a `POST` in `pages` with the 403; `goesOn`; `processSiteGate`.
- `defineSetting` takes `staffOnly`; `settings.module.get`, `.set` and `.reset` answer as if such a setting were not there.
- `tenant-payments/seams.ts`: `isActiveSiteAddress` asks the gate.

## Done when

The commands were run on the final code before the full verify, each exit 0 (`.tmp/s8d-tests.out`).

1. `pnpm test packages/server/test/sites/unpaid.test.ts`: 24 passed. Every item of the brief has its case. A deleted company is one whose rows are gone while a gate still keeps its name.
2. `pnpm test` of `gate`, `order` and `keep`: 65 passed. `until_restricted` is a line of the list of "off" in `gate` and in `order`, and "closed, though staff keep the sites" one more in `order`. With `keep` in `shut` every `GET` and its `HEAD` has the same status, headers and body as in `restricted` (of a ticket only the length of the body is compared). A refused `POST` is not counted by its limit, and a part that is switched off is the 404 also with `goesOn`.
3. `pnpm test packages/server/test/isolation/sites.test.ts`: 16 passed, with the new case (25 at once, then in turn, then the choices changed round).
4. `pnpm test` of the settings (registry, module, procedures, isolation, setting card, staff presets): 250 passed. The answer of `settings.module.get` is the same text for each choice and for a value that is none; `sites` answers `get`, `set` and `reset` exactly as an unknown module does, also for a bad value. For every other module the hash equals the one the reader gives.
5. `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/payments.test.ts`: 707 passed, with the new cases on the shipped function.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm i18n:test-language` and `pnpm settings:docs` were run. `docs/DECISIONS.md` has the four lines, and one of mine about the shared gate.

Besides: `packages/server/test/sites` 572 passed; `tools/test` and `packages/i18n/test` 256 passed.

Planted faults, four, one at a time, taken out again; each turned fitting tests red in `unpaid` or `order`: the plan left out of the key of the kept choice; `goesOn` turned round; `closed` no longer asked before the stage; the choice kept 1 ms longer. None was planted in the settings procedures or in `seams.ts`.

## Old tests that changed

- `settings-module/registry.test.ts`: the exact list of imports has `../sites/settings.ts`, as the brief says.
- `settings-registry/test/define.test.ts`: the declaration's defaults name `staffOnly: false` too. All else is added cases.

## Deviations

- **One gate for the process:** `createSiteApp` without a clock now uses `processSiteGate()` instead of a gate of its own (`packages/server/src/sites/app.ts`, not under "Owns"; it is the wiring item 9 asks for). There is no circle of imports.
- **Files outside "Owns":** `packages/server/test/tenant-payments/site-address.test.ts` (new) holds each kind of "off" for the payer's way back, because it moves the clock and answers for the switch; `prepare.test.ts` and `isolation/payments.test.ts` have the whole way. `sites/region.test.ts` has a case with two real regions. `sites/support.ts` has `chooseUnpaid` and `removeUnpaidChoices`, and two of its helpers take a narrower type. `server-admin/test/settings-presets/setting-presets.test.ts` has the staff cases of item 4.
- The log line for a bad stored value has the name the settings reader uses, `settings.module.invalid_value`, and also names the module.

Used: `presetNameOf`, `module_setting_presets_of`, `resolveSetting`, `hashValue`, `ttlCache`, the gate and its host resolver, `staff.settingPresets.*` as they are. No package was added. No search for existing code: this is platform-specific (rule 14).

Skipped: none.

Screens owed: the staff page of presets, where this setting is chosen (TUI08). Until then the procedures; `docs/RUNBOOK.md`, "The website of a company that does not pay", says how. The console call written there was not tried in a browser.

For the chain session:
- **Independent review is owed:** the step touches what a tenant may read, and the payer's way back. `docs/HUMAN_TODO.md` says so for `payments.tenant`, which stays off.
- **TWS8:** draw no form when `site.mode` is `pages`; the sentence for `site_presentation_only` (403) is yours.
- **TWS2 and TWS10:** take something new only when the mode is `open`. The visitor's cancelling and the withdrawal on the site set `goesOn: true` on their route, or they are refused after the shut.
- **TWS10 and whoever calls `preparePayment`:** the address question may read the tenant's database (the site's row, kept 10 s) while the caller's transaction is open, which takes a second place of the tenant's cap. On a site's own request the gate has just answered, so it is kept. Elsewhere, with a cap of 1 that is enforced, the call would wait 2 s and fail with `TenantBusyError`. This is from reading the code, not from a test.
- **TUI08:** the page of presets is where this setting gets its screen; `settings.module.list` for customers has to leave `staffOnly` out.
- **S08b:** the site app needs no gate of its own; without `now` it has the one of the process.
- **Documents not changed, being outside "Owns":** `docs/HOWTO.md` ("Declare a module setting") and the settings part of `docs/ARCHITECTURE.md` do not name `staffOnly` yet.
- Nothing was missing in the files of TWS7 or TWS18, and none was changed.
