# TAS8S05 review: Rows, second half: `limits` to `workflowHooks`; the check goes live

Four problems found and repaired. No frozen contract file changed.

Note: the brief asks for findings before the step report is read. The report was printed together
with the diff at the start of the review, so it was seen first. The findings below come from the
contract and the handlers, not from it.

## Problems and repairs

1. **Medium: five changes of access could run again by themselves.** `members.setRoles`,
   `org.groupMembersSet`, `org.membershipSet`, `offline.settingsSet` and `portalUsers.enable` were
   `repeat: 'safe'`. Their handlers check no version, so a killed call that runs again could give
   back access a colleague took away in between. This is the reason recorded for
   `inbox.conversations.release` in the review of TAS8S04. Now `once`.
2. **Medium: `schedule.calendly.connect` was `repeat: 'safe'`.** `connectCalendly` makes a webhook
   subscription at Calendly before it writes its row. After a call killed in between, a second one
   makes a second subscription. Now `once`.
3. **Low: the `about` of `print.outputAttach` misled a model.** It offered any of the user's made
   files; the handler refuses a report's file (`report_not_attachable`). It now says a PDF from a
   print template, not a report.
4. **Low: the title of `notifications.markRead`** said only "as read", also when the call marks as
   unread. Now "Mark notifications as read or unread" in both catalogs, `ar-XB.json` made again by
   its command.

Tests: one entry added to the list of `once` rows and two new cases in
`packages/server/test/assistant/rules.test.ts`, one new case in `texts.test.ts`. All four failed
before the repairs and pass after them. One line in `docs/DECISIONS.md` for points 1 and 2.

## Checked without a finding

- Classes: compared by script with the table of the brief: 98 rows, no difference, no extra row;
  223 rows in all; no `about` over 160 characters.
- Every `read` and `write` row against its contract and handler. No `read` returns a secret or a
  link that works by itself (a webhook address needs a signed call). `me.get` records once per
  workspace that it was first opened; that is not data of the workspace, and the table says `read`.
- `grounds`: `notifications.list` holds a hidden record's ids as null, and its texts take only the
  label of the record they name; `portalUsers.list` names a linked record also when its label is
  hidden. No `none` row was found that can hold a record's id or value.
- `never` rows without a page: no page of the brief's list does them.
- The check is live: with the row `limits.status` renamed, `pnpm check` exits 1 and names
  `packages/server/src/assistant/rules/limits.ts`; the row was put back.

Left as it is: `schedule.settings.bind` is `once` and `inbox.settings.bind` (TAS8S04, not to be
changed here) is `safe`, though both count a version up. The stricter one does no harm.

## Commands

- `node tools/checks/assistant-actions.mjs`: `223 procedures have a row`, exit 0
- `pnpm check:selftest` on its own: exit 0 in 37.5 s
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: 65 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `pnpm verify`, once, because product code changed: exit 0 in 1432 s
