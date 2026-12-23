# Review of TWEMS08a: Documents

Four faults in the texts found and corrected, all in `docs/HOWTO.md`, "Use the widget client". No code changed, so no test was added.

## Found and changed

1. **Low to medium: empty form fields.** The text called `name`, `email` and `phone` optional but not that an empty text is refused (`checkProfile` in `src/input.ts` gives `invalid_input`). A form that passes its empty inputs could not start the chat. It now says to leave an empty field out, and how.
2. **Low: the limit of new sessions.** The text said a `start` on every page view uses up the 10 an hour. The server does not count a resumed session (`startSession` in `packages/server/src/inbox/widget/service.ts`). It now gives the real reason: visitors who share an address share the 10.
3. **Low: `profileTaken`.** It is also `false` when a new session started without details; the text named only the resumed session.
4. **Low: "Nothing is sent again by itself".** Too wide: after a readable `401` the client tries once more (D7). It now says this of a message whose answer was lost.

Also made exact: `greeting` is optional and holds 1 to 500 characters (an empty one is refused).

## Checked, nothing to change

- `docs/HOWTO.md` against `client.ts`, `input.ts`, `messages.ts`, `errors.ts`, `transport.ts`, `browser.ts` and TINB2's `connection.ts`, `origins.ts`, `limits.ts`, `service.ts` and `inbox.channels.create`: signatures, statuses, error codes, features, grant, origins, key rotation, code points.
- Every known limit the brief names stands in `docs/HOWTO.md` and in the build report; the assistant's half is `WIDGET_AI_SHARE` in `inbox/ai/model.ts`.
- `docs/ARCHITECTURE.md`: table row, import rule (only `client-contract.test.ts` of `packages/server` imports the package), parts, state rules, and D1 to D11 against `docs/DECISIONS.md`.
- `docs/BUILD_REPORT.md`: last section; its figures match `TWEMS07.md` and `docs/KPI_LOG.md`; F-TWEM-1 matches the register and `docs/HUMAN_TODO.md` 11.5.
- `autobuild/UI_DEFERRED.md`: wording of `autobuild/SPEC.md`, plus the snippet and versioned address that TWEMS04's report handed on. The `docs/DECISIONS.md` line of the brief is there.
- `THIRD_PARTY.md`: every file under `Copied files:` in the track's reports has its row; this step copied nothing.
- No text says that TWEMS08 is blocked. Frozen contract files changed: none.

## Commands, after the last edit

- `pnpm verify`: exit 0, `verify: ok in 1110.4 s`; 1535 test files passed, 27 skipped; 58546 tests passed, 50 skipped; `verify: pnpm check ok in 79.7 s` (the "Done when" check).
- `node autobuild/steps/twem-checks.mjs code TWEMS08a`: `code TWEMS08 ok`, exit 0.

Before the edits, which touch no code: `pnpm test packages/inbox-widget-client` 412 passed; `pnpm build:widget` `KW2: 5638 bytes gzipped of 15360`.
