# TINBS16 review

## Problems found

1. **Wrong file named as the mail socket's only importer (low, documentation).** The new section
   "Unified inbox (track TINB)" of `docs/ARCHITECTURE.md`, under "The mail socket", said that only
   `packages/server/src/inbox/email/mailbox.ts` imports `imapflow` and `nodemailer`. The real importer is
   `packages/server/src/adapters/mail-socket.ts`. It is `MAIL_HOME` in `tools/checks/egress-only.mjs`,
   and its header says it is the only importer. `mailbox.ts` uses that adapter's checked socket.
   - Change: I added a correcting paragraph to the same section, before "The system store of the inbox".
     I did not edit the line in place, because the "Done when" item needs 0 deleted lines in
     `git diff --numstat HEAD`. This is a documentation fix only, so there is no test for it.

## Checked, no change needed

- The eighteen procedures in the ARCHITECTURE table match `packages/api-contract/src/contract/inbox.ts`:
  names, feature keys, grants (`inbox.test.receive` is `customize` on `inbox.test`) and input and output
  shapes.
- Tables: tenant migrations 3600 to 3606 hold eight tables, and the platform has 3600 `inbox_routes`.
- Jobs and schedules match `inbox/jobs.ts`, `poll.ts` (60 s), `sweep.ts` (300 s) and `routes.ts`
  (86,400 s, orphans after 900 s). The events exist in the code.
- The webhook path and its two features match `routes/inbox-hooks.ts`.
- Every symbol the documents name exists where they say: `PROVEN_KEY_KINDS`, `leadLockKeys`,
  `registerChannel`, `CHANNEL_KINDS`, `alsoApply`, `MessagingWindowPolicy`, the socket functions, the
  isolation files, `part-36.test.ts`, the fixture `imapflow-import`, and the removal of
  `platform.inbox_routes` in `delete.ts`.
- RUNBOOK: the error codes, `rate_limited`, `secret_required`, the status `active` in
  `inboxChannelSetStatusSchema`, and the poll clearing the error all match the code.
- BUILD_REPORT: the readings match `autobuild/reports/TINBS15.md`. The eleven reviewed steps match the
  `.review.md` files of the security steps and the entries in `autobuild/FABLE_OWED.md`. F-19 and F-20
  match `TINBS14.md`.
- UI_DEFERRED: the five rows are the same as `autobuild/SPEC.md` "Screens for later". They sit under
  "Screens deferred until the owner's mockups".
- HUMAN_TODO 9.TINB-1 is complete (the four variables and `pnpm test:live inbox-email`), and the step
  left it unchanged.
- THIRD_PARTY.md: every file under the inbox, the mail-socket adapter, the webhook route and the inbox
  tests whose header says "Ported from" has a row, and no cell of a customer-support row is empty. The
  check flagged two more files, `test/inbox/support.ts` and `egress/src/testing.ts`, but they are false
  matches: "support of" and "port of a local server".
- Nothing outside the step's "Owns" was changed (code, tests, frozen files). No frozen contract file was
  changed. Nothing was copied.

## Commands run after the change

- `pnpm verify`: `verify: ok`, exit 0 (740 s).
- The three "Done when" greps succeed.
- `report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report` and `pnpm check:licences` are all ok.
- `git diff --numstat HEAD` on the five documents: `2 0 docs/ARCHITECTURE.md`, so 0 deleted lines.
