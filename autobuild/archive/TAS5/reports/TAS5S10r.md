STATUS: DONE

`screens.share` takes a screen, judges it as the person who shares may see it, and keeps the checked screen as a link or queues
it as a mail (link or PDF copy). No migration, no new dependency, no frozen file changed, no screen.

Verify: exit 0 in 2560 s

`Test Files 2134 passed | 33 skipped (2167)`, `Tests 84215 passed | 62 skipped (84277)`. This step adds no skipped test.
Nothing was changed after this run but this report.

TAS10: merged. All five rows of the table were there before anything was written, with the names and types as the brief gives
them: `schemas/screen.ts`, `assistant/screens.ts` (`ScreenContext`, `checkScreen`, `ScreenIssue`, `trimScreen`),
`assistant/screen-refs.ts` (`SCREEN_REFS`), the group `screens` with `check` and its feature `assistant.screens`, and
`autobuild/archive/TAS10/reports/TAS10S08.review.md` with the line `Verdict: ships`.

## Done when

- **`pnpm test packages/server/test/share/share.test.ts`**: passes, `Tests 34 passed (34)` (26 asked), through `testApp()`:
  - stored: link, mailed link and copy with row, audit row and event each; new ids and no title of the screen's own; the record
    types of a screen.
  - what the sender may not see: the amount as a column, the order and a filter, and a type `limited` may not read, each with the
    same issues as an invented id; an unpublished field (in an open draft), and every share from a preview.
  - the right to export (three): nothing exportable refuses the copy and takes the link; won deals only may ask for a copy; so may
    a sender who may export one of two types.
  - refusals: members that do not go together, addresses, time zone, no export or no renderer in the workspace, each code of
    `checkScreen` that can come, the year 0000, a zero character and half a surrogate pair in text, caption and filter, a screen of
    45 kB, 13 blocks, too large with the ids made here, command id, the 51st of a day.
  - title and note cleaned; a repeat, a repeat after a lost right, ten equal commands at once.
  - marker words of title, note, address and screen in no audit row, event, command row, log line, error report or answer; a forced
    500 is among the calls, and each place watched is shown to be live.
  - who may call: a good API key (404 on `/api/v1`, the same body as an unknown path; 401 on `/api/rpc`), a member from
    `createSsoSession`, not signed in, another tenant's member, a support session, each feature off.
  - the last test compares `SCREENS_SHARE_REFUSALS` with what the file was answered: equal.
  - Every refusal goes through a helper that compares the number of shares, events, audit rows and command rows before and after.
- **`pnpm test packages/server/test/share/codes.test.ts packages/api-contract/test packages/server/test/billing-stage
  packages/server/test/api-keys packages/i18n/test packages/server/test/share`**, run with `packages/server/test/network/harden.test.ts`
  added: exit 0, `Test Files 42 passed (42)`, `Tests 759 passed | 1 skipped (760)`. `codes.test.ts` has 4 tests (2 asked).
  `public.test.ts` is unedited.
- **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (3397 cases, 0 failed; tenant tables covered 125 of 125; tenant procedures covered
  296 of 296; tenant jobs covered 66 of 66)`. Before: 295 of 295.
- **`pnpm kpi:k2 --gate`**: exit 0, `K2: 100% (19594 of 19594 matrix cases pass, 0 fail ...)`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each, run at the same time.
- **`pnpm verify`**: exit 0, the line above.

Plan changes needed: none. TAS5S12r takes `screenTypeIds` from `packages/server/src/share/screen-types.ts`.

Rows for TAS8: `screens.share`, class `always`. The card writes each address out in full and says that a copy cannot be called
back and holds only what the user may export.

UI deferred: the share form (track TAS5, TAS5S10r), opened from a screen: link or mail; for a mail link or copy, one to five
addresses, a note; a title; it says that a copy cannot be called back and holds only what the sender may export, shows the path of
a link to pass on, and the text `records:share.error.<path>.<code>` of a refusal at its member. Calls `screens.share` with one
`commandId` for each press.

Rule 14: no search; everything here is specific to this product or small glue. No code copied.

Reuse: `checkScreen` and `SCREEN_REFS` (TAS10), `createShare`, `shareAddresses`, `mayExport`, `mayExportTypes`, `exportAccess`,
`permissionsVersion`, `isPreviewRequest`, `pdfRendererMode`, and `refuse`, `zoneOf`, `catalogLang` of `procedures/print.ts`; in the
tests the helpers of `test/share/support.ts`, `crmWorkspace`, `overrideFeatures`, `keyFor`, `v1`, `redeemedSupportHandoff`.

For the chain session: no fault found in TAS10's files.

Deviations:

- `packages/server/src/share/addresses.ts`, not under "Owns", has one more condition: an address with half of a surrogate pair is
  `emails.<i>` `invalid`. `plausibleAddress` lets it through and `jsonb` cannot hold it, so it would have been a 500.
- `SCREENS_SHARE_REFUSALS` leaves out `emails` `too_many` and the screen codes `too_many_blocks` and `too_deep`: the schema of the
  input refuses those first (`BAD_REQUEST`), so they cannot come from the handler.
- A repeat is answered `queued` also when the mails of the first share are out by then: the output knows `ready` and `queued` only.
- These and two smaller choices (all misplaced members named at once; what is taken out of a title or a note leaves no space) are
  lines in `docs/DECISIONS.md` under `## Final build, track TAS5`.

PostgreSQL is left running for the gate, as it was found; no other process of this step is running.

Skipped: none.
