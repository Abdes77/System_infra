# TS6DS10a · The mail that announces a move

Group 1 (before the merge of `main`): this step needs nothing of tracks TS6A or T11F. It is the **last step
before the merge**; its kind `integrate` only makes the run stop after it. The report has a line `Plan changes
needed: none`, or what the group 1 reports call for.

## The work exists already: apply it, check it, do not build it anew

This step was built once (23 December 2026). Its own tests, typecheck, lint and check passed; the full verify was red twice
only because the machine had become slow (`autobuild/failed/TS6DS10a.md`). The work is `autobuild/failed/TS6DS10a.patch`. Your job:

1. `git apply autobuild/failed/TS6DS10a.patch`. Leave the patch and its note where they are.
2. Read it against "Outcome" and "Done when" below; change only what misses one of these.
3. One point to settle, from the first builder's findings: a second event for the same window (same idempotency key) with
   another text (the workspace renamed, another `expectedMinutes`) is answered 409 by Resend. "Outcome" says such an event
   sends nothing new, so it must also not fail and be repeated until its attempts run out. Look at how `sendEmail` and the
   fake treat that answer, write the failing test first, and count exactly this answer as already sent, inside the handler
   and without changing `sendEmail` for other callers. If `sendEmail` hides the answer, say so in the report and leave it.
4. Run the two test commands of "Done when", then the one full `pnpm verify`. Write its output to files with names of your
   own: the scratchpad may hold older `verify` files of other runs.
5. Write a new report. Carry over from `autobuild/failed/TS6DS10a.md` the section "For TS6DS10b" and the `DECISIONS:` lines,
   corrected where you changed something. The added entry in `packages/server/test/email/union.test.ts` is allowed.

## Outcome

When an event `hosting.move_scheduled` is written in a tenant, each of its admins gets one mail with the time of
the read-only window in UTC and its expected length (the mail half of Q30.60, design 2.22). Nothing writes the
event yet: the sweep of TS6DS10b does.

- **The event's payload** (a contract with TS6DS10b): `{ moveId: uuid, windowAt: ISO UTC, expectedMinutes: whole
  number from 1 or null }`. The three fields must be present and valid, else the handler throws with the topic
  and event id only, so the outbox keeps the event. Any other field is ignored and never read.
- **Handler** `hostingMoveScheduled(event)` in `packages/server/src/hosting/move-notice.ts`, registered as
  `outboxHandlers['hosting.move_scheduled']` in `packages/server/src/cron.ts`. It mails
  `tenantAdmins(event.tenantId)` through `sendEmail({ …, platform: true, tenantId, idempotencyKey })`; one
  admin's failure does not keep the others from theirs, then the event fails and is repeated (the shape of
  `packages/server/src/domain-events.ts`).
- **Once per window and person**: the idempotency key is `hosting-move:<moveId>:<windowAt>:<user id>`. A repeat
  of the event, or a second event for the same window after a crash, sends nothing new; a rescheduled window is
  a new mail. (The spec says the event id is the key; this key also covers the second event.)
- A window that has passed when the job runs: no mail, the event is done.
- **Template** `packages/server/src/emails/hosting-move-notice.tsx` with `hostingMoveNoticeMessage(to, props)`
  in `emails/index.ts`, texts in `packages/server/src/emails/locales/en.json` namespace `hostingMove`. It says:
  planned maintenance; the workspace's name; the day and time in UTC, written `2026-12-22 21:00 UTC`; "read-only
  for about <n> minutes" (or "for a few minutes" when null); that everything can be read meanwhile, saving
  pauses, nobody is signed out and nothing has to be done. No link, no database id, no reason text of staff.
- **Isolation entry** `on.hosting.move_scheduled` in `packages/server/test/isolation-jobs/hosting.ts`: A's
  event, and the same event carrying B's and C's tenant and user ids beside it: only A's admins get mail, only
  about A. `windowAt` is computed from the current time (a fixed date would pass one day, and no mail would be
  sent).

## Read

- `docs/design/part-30.md` 2.22; `docs/HOWTO.md` "React to an event" and "Send email"
- `packages/server/src/domain-events.ts`, `packages/server/src/emails/domain-notice.tsx`,
  `packages/server/src/emails/index.ts` (the `domainNoticeMessage` part), `packages/server/src/tenant-admins.ts`
- `packages/server/src/jobs/billing-notice.ts` lines 190 to 240 (an own idempotency key)
- `packages/server/test/isolation-jobs/README.md`, `domains.ts`; the test of the domain notices (`grep -rl
  "domains.expired" packages/server/test`)

## Owns

- the new files named above, `packages/server/test/hosting/move-notice.test.ts`
- added entries in `packages/server/src/cron.ts` (`outboxHandlers` only), `packages/server/src/emails/index.ts`,
  `packages/server/src/emails/locales/en.json`

## Done when

- `pnpm test packages/server/test/hosting/move-notice.test.ts` passes: one mail per admin with the time and
  minutes; the text without minutes; a repeat and a second event for the same window send nothing new; another
  window sends again; a passed window sends nothing; a malformed payload throws without its content; one failing
  address does not stop the others
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with `tenant job on.hosting.move_scheduled: …`
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The sweep, `hosting.notice`, the banner texts in `packages/i18n` (TS6DS10b).

Builder rule 14: mail goes through the existing `sendEmail` and `react-email`; nothing to search.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- **Files the unmerged tracks change** are not touched, by the builder or the reviewer (the gate compares them):
  `package.json`, `pnpm-lock.yaml`, `.env.example`,
  `packages/db/src/{index,contract,env,migrate,platform-api,tenant-db,testing,dated-parts,logs,storage}.ts`,
  `packages/db/package.json`, `packages/db/migrations/**`, `packages/db/test/write-path/exports.test.ts`,
  `packages/db/test/client-role.extras.json`, `tools/db/lib.mjs`, `tools/db/global-setup.mjs`,
  `tools/contract-frozen.json`, `docs/**`, `packages/i18n/locales/**`. Do not copy or imitate code of those
  tracks. A decision goes into your report as a line starting `DECISIONS:` (not into `docs/DECISIONS.md`,
  whatever the general rules say: TS6DS01a writes them there).
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
