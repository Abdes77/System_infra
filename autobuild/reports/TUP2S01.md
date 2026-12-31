STATUS: DONE

# TUP2S01: What an own field is, and its values by type

Verify: shared run of TUP2S02, not run yet

## Done when

1. Named tests in one call, `own field` with at least 26 cases.
   `pnpm test packages/records/test/model packages/server/test/share/share.test.ts packages/server/test/share/store.test.ts packages/server/test/share/mail.test.ts packages/server/test/experiments/units.test.ts packages/server/test/experiments/tenant-units.test.ts packages/server/test/api-keys/format.test.ts packages/server/test/api-keys/credentials.test.ts packages/server/test/offline/harden.test.ts packages/server/test/offline/devices.test.ts packages/server/test/offline/settings.test.ts packages/server/test/procedures/portal-links.test.ts packages/server/test/portal/link-attacks.test.ts`
   gave `Test Files 15 passed (15)`, `Tests 409 passed (409)`. `pnpm test packages/records/test/model/personal-field.test.ts` gave `Tests 28 passed (28)` (titles `own field 1:` to `own field 28:`).
2. Each of the seven importers has a case with NUL or half a surrogate pair: see `Moved:`.
3. `node tools/verify.mjs --only check` gave `check ok: layout, pins, licences, imports, ...` (`verify: pnpm check ok in 169.6 s`). `@erp/records/model` imports only the contract types, `values.ts` and its two new pure files; typecheck and the package border check pass.
4. `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 115.4 s`. `--only lint`: `verify: pnpm lint ok in 32.1 s`. `--only check`: ok as above (run before the last formatting-only change to the new test file; typecheck, lint and the named tests were run after it).
5. The lines named in the gate note are in this report.

Rule 14: no registry search, the step is product rules and small glue. Reused: `normalizeValue` for every rule of a type, the text rule of `storable-text.ts` (moved, not rewritten), and the form of the "nothing to see" expression already in `packages/ads/src/plan-rules.ts`.
Types: text (accepted trimmed, markup, emoji, 500 characters; refused 501, line break, number), longText (lines kept, blank is no value; refused 20,001, array), number (1.5, -0 to 0; refused string, NaN, 2^53), money (minor units with code; refused fraction, lower-case or NUL code, bare number), date (leap day; refused impossible day, year 0000, other form), dateTime (offset to UTC; refused without zone or time), boolean (true, false; refused string, 0), choice (own option; refused unknown, label, array), multiChoice (option order, once, empty is no value; refused unknown, string), email (trimmed, lower-cased; refused no @, NUL, lone surrogate), phone (separators taken off; refused too short, words), url (https, http; refused javascript:, data:, file:, mixed case, leading space, no scheme, ftp:, exactly as an ordinary url field).
Moved: `unstorableText` now lives in `packages/records/src/model/storable-text.ts`; `packages/server/src/storable-text.ts` only re-exports it. Callers and their cases: share/screen-types.ts (share/share.test.ts "refuses a zero character and half a surrogate pair in a text, a caption or a filter"); experiments/unit-name.ts (experiments/units.test.ts "a NUL", "half a surrogate pair"); experiments/moves.ts (added: experiments/tenant-units.test.ts "with a NUL or half a surrogate pair are refused by name"); procedures/api-keys.ts (added: api-keys/credentials.test.ts "with a NUL or half a surrogate pair is refused as invalid"); procedures/portal-links.ts (procedures/portal-links.test.ts "a NUL and half a surrogate pair in the note are invalid"); offline/devices.ts (offline/harden.test.ts "an enrolment label with a NUL character or half a surrogate pair"); offline/settings.ts (offline/harden.test.ts "a working-set filter holding a NUL character or half a surrogate pair").

Deviations: none from the interfaces. `test/procedures/api-keys.test.ts` already had a NUL case for the key name, but it is not among the tests named for this step, so a short one was added to `credentials.test.ts`. Choices the brief left open are in `docs/DECISIONS.md` (`TUP2S01` lines).
Skipped: none.
