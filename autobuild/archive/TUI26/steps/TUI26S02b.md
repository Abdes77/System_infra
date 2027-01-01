# TUI26S02b · What the customer is told

Depends on: TUI26S02a. The spec is `autobuild/SPEC.md`; its decisions D1 to D12 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

The customer is told each point of an end by one mail with true words: that it ends, until when it is open, that access ended, how long the data is kept. A day that was mailed is the day that counts.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02b, S03. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S02b: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S02b.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.

## Read

- autobuild/SPEC.md D3, D6, D7, D10; the closing blocks of the reports of S01b and S02a
- packages/server/src/jobs/billing-notice.ts whole (`noticeHolds`, `mailKindOf`, `dateFor`, `sendBillingNotice`); packages/server/src/emails/billing-notice.tsx; packages/server/src/emails/locales/en.json, `billingMail` (its only language)
- packages/server/test/billing/advance-notices.test.ts and advance-support.ts; docs/HOWTO.md, "How to add a notice kind"

## Owns

- packages/server/src/jobs/billing-notice.ts; packages/server/src/emails/**; packages/db/src/contract.ts, only `BILLING_NOTICE_KINDS`, with its assertion in packages/db/test/platform/billing-notices.test.ts:232
- tools/kpi/billing.mjs, only so that KB3 also measures the two new kinds; docs/KPI_LOG.md and autobuild/kpi.json by the command
- packages/server/test/billing/ended-notices.test.ts (new), older tests beside it where this brief changes what they assert; docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/billing/**, migrations: a proven fault there is `STATUS: BLOCKED` with the failing case. The mails of a debt and of a trial beyond the sentences named here.

## Interfaces

- The job mails `ending` and `ended`: conditions looked at again at send time (`noticeHolds`), days from `workspace_end`, in UTC with the word UTC. A held one names the day of `billing_notice_day`, the same in every repeat; with an address that already had it nothing is sent twice.
- The order for an `ending` that names an open-until day (Z4): every mail, then `billing_end_told` with that day, then `billing_notice_sent`. A mail failed or nobody to mail: no `billing_end_told`. A held notice whose hold has become a date meanwhile lapses: it was told.
- Texts by D10, keys `billingMail.ending`, `ending_open` (held and `...:open:`), `ended`, and one sentence more for `payment_failed`, `restricted`, `shut` where `pay_opens_days` is not null; `trial_cancelled` says the two points of D10. Data is "kept until <day>; after that it can be deleted", never "is deleted that day". No mail to an ended customer says that a payment is missing.

## Done when

- every check of the step passes, `kpi:billing --gate` among them: the new kinds 0 claimed twice, 0 mailed twice, 0 unsent
- `ended-notices.test.ts`: each row of D10 that is ours, once per day named, to the billing user, else the admins; bought again before the sending: no mail
- the held one: the mail names a day at least 14 full days on, and the workspace is open until exactly that day; its three ways to fail: no address, one of two mails refused, three failed sends: it stays open without a date
- the same file, the death of the process between the mails and `billing_end_told`, and between that and `billing_notice_sent`; the repeat comes an hour later on the next UTC day: one mail per person, one day, and access never ends before the mailed day
- a debt paid after the end, by events: one mail with the 14 days, then `ended`
- the mails of debts and trials are word for word as before, but for the sentences named here

## Out of scope

- The asking (S02a), procedures for the customer (S03), the deletion's notice (S04b), pages.
