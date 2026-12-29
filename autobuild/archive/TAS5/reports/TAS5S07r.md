STATUS: DONE

One "Done when" item holds with an exception: `packages/server/test/email` is not unedited. See the first deviation.

## Done when

- `pnpm test packages/server/test/share/send.test.ts`: passes. `describe('the send job')` has 36 tests (at least 30 asked), 8 of them for the right to export.
- `pnpm test packages/server/test/share/copy.test.ts`: passes. `the copy` 17 tests, `the right to export a type` 3; no existing case edited.
- `pnpm test packages/server/test/share/crash.test.ts`: passes. `crash points` 12, `two runs` 6, `a provider that never answers` 8, `a claim nobody can confirm` 8.
  The three were run together with `pnpm test packages/server/test/share`: `Test Files 9 passed (9)`, `Tests 213 passed (213)`. `send.test.ts` and `crash.test.ts` also passed three times in a row on their own (70 of 70).
- `pnpm test packages/server/test/email packages/server/test/notifications packages/server/test/comments packages/server/test/limits/import-job.test.ts`: `Test Files 35 passed (35)`, `Tests 470 passed (470)`, with one line added to one file (first deviation). Without that line it was 1 failed.
- `pnpm verify`, the full run after the last change of code and tests:

Verify: exit 0 in 2136 s

## What was built

- `share/send.ts`: `shareSendRun`, `defineScreensShareSend`. No process defines the job; `src` holds no `cut`.
- `share/store.ts`: `takeRecipient`, `recordRecipient`, `releaseRecipient`, `giveUpRecipient`, `endShare` (the one end), `recipientTurn`, `overCode`, `shareMailKey`, and `confirmedState(tx, shareId, n)`, the helper that asks the message log and that TAS5S08r uses too.
- `mayExportTypes`, the last line of a copy (`exportOnly`), and the optional last argument of `recipientAccess`.
- `test/share/send-support.ts` (new): the set-up both new suites share.

## Deviations:

- `packages/server/test/email/union.test.ts` has one new entry, `'packages/server/src/share/send.ts': ['tenant:unknown']`. The brief wants that folder to pass unedited, but this test lists every caller of `sendEmail` in the source and says that a new caller is added there; the brief's own call makes it fail. `unknown` is what its pattern reads when the audience is a variable: here it is `member` or `external` for each address. No case was removed or loosened. The alternative, calling `sendEmail` under another name, would have hidden the call from the check.
- An audit action the brief does not name: `screen.share_released`, for giving a lease up.
- A share whose recipients are all final when a run starts ends `done` without step 3, so that a copy that is out is not reported as `rights_changed`. For the same reason `rights_changed` tells the sender only when a mail did not go out.
- The code `copy_failed` for a copy that fails for no known reason on the last attempt.
- The other choices are the `TAS5S07r` lines in `docs/DECISIONS.md`.

## Limits of the proof

- A death is an error thrown in the process or a cut connection, not a killed process; real kills are TAS5S09. A minute of waiting for a lease is simulated by setting its end into the past.

## Skipped:

- None. The provider is a local stand-in, as the brief says; nothing was sent through Resend.

Rule 14: nothing generic was written, so no search was made and no package or copied file was added.

Reuse: `sendEmail` with `messageId`, `signal` and `keyTaken`; `recipientAccess`; `exportAccess`; `makeScreenCopy`; `tenantLink`; `tenantMemberByEmail`; `screenShareMessage`; `notify`; `commitChange` and `ctx.commit`; `@erp/jobs`.

UI deferred: none. A person sees only the mail, the PDF line and the notifications, whose texts are in the catalogs.
