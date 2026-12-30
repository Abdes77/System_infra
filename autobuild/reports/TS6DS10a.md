STATUS: DONE

The patch of the first build (`autobuild/failed/TS6DS10a.patch`) applied cleanly and was checked against "Outcome" and
"Done when". The patch and its note are left where they are.

## Built

- `packages/server/src/hosting/move-notice.ts`: `hostingMoveScheduled`, registered as
  `outboxHandlers['hosting.move_scheduled']` in `packages/server/src/cron.ts`.
- `packages/server/src/emails/hosting-move-notice.tsx`, `hostingMoveNoticeMessage` in `emails/index.ts`, namespace
  `hostingMove` in `emails/locales/en.json`.
- `packages/server/test/hosting/move-notice.test.ts` (9 cases), `packages/server/test/isolation-jobs/hosting.ts`.
- `packages/server/test/email/union.test.ts`: one added entry in its list of `sendEmail` callers.

Changed against the patch:

- A second event for the same window with another text. `sendEmail` does not hide Resend's 409: it throws
  `EmailSendError` with code `provider_409`, so the handler failed and the outbox would have repeated the event until
  its attempts ran out. The test was written first and failed with `EmailSendError: email: Resend answered 409`
  (1 failed, 8 passed). The handler now counts exactly this code as already sent. `sendEmail` is unchanged.
- A second new case: another refusal (422) still fails the event.
- In `union.test.ts` the added entry is moved above the billing comment, which it had separated from its entry.

Searched and used (rule 14): nothing to search; the existing `sendEmail`, `react-email` layout and `tenantAdmins`.

## Done when

1. `pnpm test packages/server/test/hosting/move-notice.test.ts`: `Test Files 1 passed (1)`, `Tests 9 passed (9)`.
2. `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 53 passed (53)`, with
   `✓ ... tenant job on.hosting.move_scheduled: runs for A while B and C hold marked rows; ...`.
3. typecheck, lint and check, in the one full `pnpm verify` after the last change: `pnpm typecheck ok in 49.2 s`,
   `pnpm lint ok in 8.2 s`, `pnpm check ok in 93.4 s`; `Test Files 1507 passed | 26 skipped (1533)`,
   `Tests 57768 passed | 48 skipped (57816)`.

Verify: exit 0
Verify time: 1492 s

Before this report `ps -ef | grep -c "[v]itest"` printed 0.

## Findings:

- Once per window rests on the email provider's idempotency keys, which Resend (and the fake) keep for 24 hours. A
  repeat more than 24 hours after the first send would mail again; platform mail has no log row of its own.
- Resend also answers 409 while another request with the same key is still in progress, and the provider adapter drops
  the body that tells the two apart, so both are counted as sent. If that other request then fails, its own delivery
  fails and is repeated, so the mail is still tried. Resend's behaviour is as documented; it was not tried here.
- The fake provider never answers 409 (it answers `repeated` for any message under a held key), so the case is proven
  with a stubbed `fetch` behind the Resend driver.

## For TS6DS10b

- `windowAt` must be `YYYY-MM-DDTHH:MM:SS[.fraction]Z` (what `Date.toISOString()` writes). A PostgreSQL text form
  or a `+00:00` offset is refused. All three fields must be present; `expectedMinutes` is `null` when unknown.
- The idempotency key uses `windowAt` normalised with `toISOString()`, so two spellings of one instant are one window.

DECISIONS: TS6DS10a: `windowAt` is accepted only as ISO UTC with `Z` and seconds, and is normalised in the
idempotency key, so one instant is one window however it is written.
DECISIONS: TS6DS10a: an expected length of 1 is written "about 1 minute".
DECISIONS: TS6DS10a: added the new platform-mail caller to the list in `test/email/union.test.ts` (outside "Owns"),
because that test requires every `sendEmail` caller to be listed there.
DECISIONS: TS6DS10a: the provider's 409 for a held idempotency key counts as already sent in this handler only, so a
second event for a window with another text (workspace renamed, another expected length) does not fail.

Deviations: the one added entry in `packages/server/test/email/union.test.ts` (above). No file that the unmerged
tracks change was touched; no doc was edited.

Skipped: none. No live check: no email account is used.

Plan changes needed: none
