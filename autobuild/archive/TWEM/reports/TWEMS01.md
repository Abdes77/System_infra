STATUS: DONE

# TWEMS01 · Package, input rules, token storage and transport

`packages/inbox-widget-client` exists with `ports.ts`, `wire.ts`, `errors.ts`, `input.ts`, `store.ts`, `transport.ts`, `index.ts` and four test files.

## Done when

- `pnpm test packages/inbox-widget-client`: `Test Files 4 passed (4)`, `Tests 135 passed (135)`. All twelve tags are present.
- `imports:` and `no-dom:` (`test/imports.test.ts`) read every file under `src` except `src/testing/**` and `src/browser.ts`, each with failing samples; `imports:` also asserts there is no run-time dependency.
- `node autobuild/steps/twem-checks.mjs code TWEMS01`: `135 tests in 4 files`, `code TWEMS01 ok`.
- `pnpm install --frozen-lockfile`: `Done`, exit 0.
- `pnpm check:imports`: `imports ok: 3604 files, 17493 imports`.
- `pnpm check:licences`: `licences ok: 809 packages`.
- `node tools/checks/egress-only.mjs`: `egress-only ok`.
- `node tools/checks/layout.mjs`: `layout ok: 4 apps, 36 packages`.
- Full verify (`twem-checks.mjs verify TWEMS01`): exit 0 after 1485 s, 1527 test files, 57756 tests.

Verify: exit 0

Rule 14: nothing generic in this step (the e-mail pattern is Zod 4.6.7's, MIT, from the installed package, as the brief says)

Copied files: packages/inbox-widget-client/src/store.ts, packages/inbox-widget-client/src/transport.ts (ported from the owner's widget-embed `load`/`save`/`call`), packages/inbox-widget-client/src/input.ts (Zod's `email` pattern); each has its THIRD_PARTY.md row

## Deviations

- `wire.ts` also exports `NAME_MAX`, `EMAIL_MAX`, `PHONE_MIN`, `PHONE_MAX`; `input.ts` also exports `isToken` (used by the store and the transport). `errors.ts` holds `WidgetClientError`.
- `ClockPort` members are written as function properties, not methods (same type), so that the source scans do not read them as calls.
- Three decisions beyond D1 to D12 are in `docs/DECISIONS.md` (token shape of a session answer, `retry-after: 0`, measuring of `name`).

## For later steps

- TWEMS04 (`src/browser.ts`): pass wrappers, not the platform functions themselves (`fetch: (url, init) => fetch(url, init)`, the same for the timers). The transport calls them as members of an object, and a browser answers that with `Illegal invocation` for its own functions.

## Skipped

- none
