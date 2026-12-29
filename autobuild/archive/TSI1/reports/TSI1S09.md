STATUS: DONE

`pnpm check` now fails when a file asks a model, or a schedule is defined, and it is neither a registered automation nor on the list with a reason.

## Done when

- `node tools/checks/automations-registered.mjs`: exit 0, `automations-registered ok: accounted for 9 files that ask a model and 23 schedules`.
- Fixtures: `tools/checks/fixtures/automations-registered/` holds `unlisted-caller`, `aliased-caller`, `unlisted-schedule`, `unreadable-schedule-name`, `stale-entry`, `missing-reason` and `unregistered-key`, each with an `expect.txt`. The case with names only in comments and strings (also regex literals and JSX text) is in `tools/checks/test/automations-registered.test.ts`.
- `node autobuild/steps/tsi1-checks.mjs tests tools/checks/test/automations-registered.test.ts`: `15 tests passed in 1 files`, `tsi1 tests ok`.
- `pnpm check:selftest`: `selftest ok: 198 fixtures of 38 checks`; all seven new cases `fails as expected`.
- `node autobuild/steps/tsi1-checks.mjs static`: typecheck, lint and check exit 0, `tsi1 static ok`.

The full `pnpm verify` was not run, as the brief says.

## Existing code used (rule 14)

`@swc/core` (installed; `literal-text` already parses with it) and `tools/checks/lib.mjs` (`sourceFiles`, `isTestPath`, `finish`). No new dependency, no registry search, nothing copied.

## For the reviewer

What slips through is listed at the top of the check: a name reached through a string or built at run time (`model['askModel']`, also a namespace handed on whole); the users of a new wrapper or renamed re-export (the file that makes it is reported); a model asked without the four names (`generateText` directly); work that runs without `defineSchedule` (self-queuing jobs, timers, the fleet tick); whether the `registerAutomation` beside a registered file belongs to that key. A re-export or namespace member naming one of the four is reported (tests). A schedule through a helper is reported as unreadable. `defineSchedule` handed on or renamed on export is an error.

## Deviations

- "`test/` folders" is read as `isTestPath` of `lib.mjs` (the test or e2e folder of an app or package); a `src/test/` folder is still scanned.
- `name:` is read before `job:` (in the code `job:` is a local `JobDef`, `name:` the constant).
- Beyond the brief's errors: `defineSchedule` handed on or renamed, two schedules of one name, an unknown member in the list, and a file that cannot be parsed.
- No line added to `docs/DECISIONS.md`: `TSI1-common.md` leaves the documents to TSI1S14.

## For the documents

- The check parses with swc (TypeScript 7 has no stable compiler API).
- A schedule is accounted for by its `name:`; a constant must be an `export const`.
- A new caller or schedule is registered or added to `packages/server/src/automations/exceptions.json` with a reason of at least 20 characters (`pnpm check:automations`).

## Skipped

None.
