# TADRS11a · [after TADS, TADM] Capacity: the staff's setting, and who connects

Brief to be corrected from TADRS04.

## Outcome

Staff can set how many accounts a platform holds; a tenant that connects an account when the platform is full is told so and keeps its turn for 36 hours. Accounts that run notice nothing.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.2209 Q41.2211 Q41.2212`
- `CAP/{defaults,limit}.ts`; `packages/server/src/advertising/accounts/connect.ts` (whole); `packages/server/src/advertising/managed/settings.ts` (`settingSchemas`, reading in a transaction); the contract of `advertising.accounts.connect` in `packages/api-contract/src`; `docs/HOWTO.md` "How to change a frozen contract"
- `packages/server/src/advertising/locales/en.json`

## Owns

- `CAP/settings.ts`, `CAP/ask.ts`, `CT/settings.test.ts`, `CT/connect.test.ts`, `CT/imports.test.ts`
- `packages/server/src/advertising/accounts/connect.ts`, `packages/server/src/advertising/managed/settings.ts`, `packages/server/src/advertising/locales/en.json`
- `packages/api-contract/src/**` (the error code of this one procedure), `packages/api-contract/openapi/**`, `tools/contract-frozen.json`, `docs/contracts/**` (only what `pnpm contract:record` writes)

## Settled

- `askPlace(tx or db, { platform, tenantId, subject, holdMinutes })` and `givePlaceBack(...)` in `CAP/ask.ts` are the only callers of the two functions; it reads the setting in the same call, logs `broken` keys by name once, gives `accountLimit` and whether this tenant passes. `on: false` answers `taken` to everybody and still counts (`p_passes` true).
- **`accounts.connect`**: after the account was read and found usable, before its route is claimed, held for 10 minutes. `wait`: error `platform_full`; nothing of the account is stored; the row keeps its turn. A route that another tenant holds, or a commit that fails, gives the place back.
- The text, word for word: "This platform is full at the moment. We have noted your place." No number, no other tenant.
- The staff task `capacity_full` is TADRS11b's; here the caller tells `CAP/ask.ts` that somebody waits, by one function with a listener that 11b fills.
- **Exactly two callers**: `CT/imports.test.ts` reads the imports; no file of `changes/`, `sync/`, `watch/`, `leads/` imports `capacity/`, and only `accounts/connect.ts` and `managed/create.ts` import `CAP/ask.ts`.
- `platform_full` is an added error code. `pnpm contract:record`, the clause and the reason in `docs/DECISIONS.md`.
- From the review of TADRS02a (`autobuild/reports/TADRS02a.review.md`): `passes` keeps a tenant id in capitals as it was typed, and `capacityOf` reads a stored null as broken. The setting's writer takes both into account, and a test shows it.

## Done when

- `settings.test.ts`: `managedSettings.set` takes the key `capacity` with its audit row, refuses a broken value; a value that is broken in the table is the default and one log line; a change acts with the next call
- `connect.test.ts`: taken, full, the turn kept and used, a route in use, a commit that fails, a reconnect after a disconnect, `passes`, `on: false`, two tenants for the last place at once
- a tenant whose platform's keys are off never asks for a place
- `C apart CT/ packages/server/test/advertising packages/api-contract packages/server-admin/test/advertising packages/server-admin/test/boundary packages/server-admin/test/contract`, `C types`, `C needs`, `C scope TADRS11a` pass; `pnpm check` in it accepts the contract record; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Contract:` (clause and record line)

## Out of scope

- Managed accounts and the task (TADRS11b). A screen: the text of `platform_full` at "Connect an account" goes under `For the screens:` in the report.
