STATUS: DONE

Verify: whole run of the group owed
Deploy: none of its own (no migration, no variable). It goes out in one release with S01b: a server without this step uses up the three attempts of the two new kinds.
events.ts: untouched

## What was built

- The job `billing.notice` mails the kinds `ending` and `ended`. It looks at `billing_state` and `workspace_end` again when it sends. For an `ending` the order is: every mail, `billing_end_told` with the day they named, `billing_notice_sent`.
- Texts `billingMail.ending`, `ending_open`, `ended`, and the sentences `kept`, `payOpens` and `trial_cancelled.takeBack`.
- KB3 has four cases of a cancelled subscription and refuses a reading without a claimed `ending` and `ended`.

## Done when

1. **Every check passes.** The commands of `autobuild/plan.json`, run on this tree on 30 December:
   - `pnpm test packages/server/test/billing/ended-notices.test.ts`: 34 passed.
   - `pnpm test` of the eight older files of the plan: 8 files, 95 passed.
   - `ERP_SLOW_TESTS=1 pnpm test packages/server/test/billing/advance-notices.slow.test.ts`: 3 passed.
   - `pnpm kpi:billing --gate`: exit 0. KB3: 174 notices, among them 21 `ending` and 6 `ended`; 0 claimed twice, 0 mailed twice, 0 unsent, 0 missing, 0 stray; 5 kills of the worker.
   - `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Not run: the check of this report's own lines (writing it is my last action), and the check of the whole run of TUI26S01b; its line does stand in `TUI26-whole-runs.md`.
   - Besides: all of `packages/server/test/billing`, `regions/loops`, `isolation/jobs` and `tools/kpi/test/billing.test.ts`: 50 files, 1252 passed. In a run before that `ended-debt.test.ts` was red, by what this brief changes (see "Changed older tests").
2. **Each row of D10 that is ours, once per day named.** "each point of an end is told once, to the billing user": eight rows with their whole text, day and link; a second sweep, and the same notices claimed again, send nothing; two admins when nobody is responsible for payment. The 7-day notice before a deletion is the lifecycle's. **Bought again before the sending: no mail:** "what is no longer so when it is sent is not mailed", 14 changes, three of them a purchase.
3. **The held one.** "one that ended before the release": the mailed day lies 14 to 15 days on, `openUntil` is that very moment, open a minute before it and shut a minute after. No address, one of two mails refused, three failed sends: open, without a day, also 400 days later.
4. **The process dies.** "the order of telling, when the process dies", between the mails and the day, and between the day and the notice, with two recipients: one mail each, one day, and `openUntil` never before it. The mail service of the file refuses other words under a used key, as the real one does. The next UTC day is made by moving the stored day of the notice back by one, because the database's clock cannot be moved.
5. **A debt paid after the end, by events.** The last flow of the file: the debt's two mails say what paying does; paid: one mail with the 14 days; 14 days later `ended`; nothing more.
6. **Debts and trials word for word.** "the words of the mails of before": six kinds against texts I took from the code before the change. The seventh, `trial_cancelled`, is compared whole with its two new sentences.

I moved `billing_end_told` before the mails once, on purpose: 5 of the 34 tests failed. Restored.

## Known limits

- A notice that lapses is marked as sent, as before. Cancelled, taken back within the seconds between claim and sending, then cancelled again to the same day: no mail `ending` about that day. `ended` still comes.
- When the words change between two attempts of one notice (the workspace is renamed, staff move a day), the mail service refuses the repeat to an address that had the first. The notice then stays unsent after three attempts. A held workspace stays open without a day.
- A held notice whose first sending is more than a day late names a day less than 14 days on, because the day is fixed at the claim. The workspace is then open 14 days from the sending, longer than mailed.

Deviations:
- `tools/kpi/billing-worker.ts` changed too: the harness and the worker have to know the same cases.
- The mail of a plain `ending` names only the day the workspace is open until, not the last paid day beside it when the two differ.
- Rule 14: nothing searched, all of it is specific to this platform.

Skipped: none

## Closing block

- Decisions: ten lines `- TUI26S02b: ...` at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `BILLING_NOTICE_KINDS` has `ending` and `ended`; `noticeHolds(notice, state, end, runtime, now)` takes the `WorkspaceEnd`; mail kinds `ending`, `ending_open`, `ended`; props `keepUntil` and `payOpensDays` of `BillingNoticeEmailProps`; texts `billingMail.kept`, `billingMail.payOpens`, `billingMail.trial_cancelled.takeBack`. The mails already say that the cancellation can be taken back on the billing page and that support sends a copy of the data: S03 and S05 have to make the first true before the release.
- Changed older tests: `packages/db/test/platform/billing-notices.test.ts` (seven kinds, not five); `packages/server/test/billing/ended-debt.test.ts` (a paid debt of an ended subscription brings one mail, not none). No limit changed.
- Plan changes needed: S08 also names the two kinds in `docs/ARCHITECTURE.md`, "The sweep and the notices".
- For the chain session: none
