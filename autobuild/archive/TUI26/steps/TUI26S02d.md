# TUI26S02d · Given up by Stripe is not cancelled, and is told first

Depends on: TUI26S02b. The spec is `autobuild/SPEC.md`; its decisions D1 to D15 are not reopened here. Protect the paying customer first: a wrong shut is worse than a day of free access.

## Outcome

A customer whose failed payment we never heard of is treated like every other customer with a debt: 14 days from the moment we first hear of it, a mail that says until when, and a website that staff's choice decides. Only who cancelled loses the website on the last paid day.

## Gate note

- **The gate** runs this step's checks from `autobuild/plan.json`: its own test files, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Run each yourself before you report. **Never `pnpm verify` here**: over 5,000 s.
- **The whole run** is GitHub's, on the pushed head at the end of the group S02a, S02c, S02b, S02d, S03. The track session does all of it (`autobuild/archive/TUI26/handoff/WHOLE_RUNS.md`); you do not push, wait or write its line. A gate that says "no line" is the track session's to answer.
- **Tests:** `pnpm test <file> <file>`, never a vitest project by name (`--project node` alone leaves out more than half of the server tests). Nothing in the foreground over ten minutes: `kpi:*` and slow suites detached, output in `.tmp/`, and you read its end.
- **At the same time on 4 CPUs:** typecheck and lint may run beside one database test. One at a time, because they share the local database, fixed ports or the browser: tests of `packages/db`, `packages/server`, `packages/server-admin`, every `kpi:*`, `pnpm test:e2e`, `test:a11y`. `--only check` beside none of these.
- **Rules:** git only to read; never `autobuild/ab.mjs`, no `playwright install`, no other agent; stop every server you start. No test, check or limit weakened, skipped or retried. An older test changes only where it asserts what this brief changes: one line at the end of `docs/DECISIONS.md` (`- TUI26S02d: ...`): the file, what it said, what it says. The repository is public: no secret, no real address, no recipe for an attack.
- **Report** `autobuild/reports/TUI26S02d.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; a line `Verify: whole run of the group owed`; a line `Deploy: ...` (`none`, or what the release does); each changed line of `packages/server/src/billing/events.ts` with its reason, or `events.ts: untouched`; last `## Closing block`, one line each: `Decisions`, `Fields and names for later steps`, `Changed older tests`, `Plan changes needed`, `For the chain session` (`none` where there is nothing). Later steps read only that block.
- **The reviewer** did not see the work, reads the spec's decisions first, tries to shut a customer who pays, and names every changed frozen file by its full path.


## Read

- autobuild/SPEC.md D2, D3, D6, D7, D10, D13, D15 (the parts "Ruled on 30 December"); the closing blocks of the reports of S01b, S02a, S02b and S02c; autobuild/reports/TUI26S02c.review.md, "Seen and left"
- packages/db/migrations/platform/5990_workspace_end.sql: `workspace_end`, `auth_subscription_save`, `billing_end_hold_write`; 5991, which notices a hold with a day gives

## Owns

- packages/db/migrations/platform/5990_workspace_end.sql: `workspace_end` (only `cancelled`), `auth_subscription_save`, `billing_end_checks` and what they need; edited in place, for no server and no other branch has it
- packages/db/src/contract.ts, platform-api.ts, schema/platform.ts, only if a note gets a column; docs/contracts/tenancy.md only if its sentence about `cancelled` becomes untrue, then with its record line
- packages/db/test/platform/ended-cancelled.test.ts, ended-support.ts, the model of ended-workspace.test.ts; packages/server/test/billing/ended-unpaid.test.ts; docs/DECISIONS.md, new lines at its end

## Do not change

- packages/server/src/**, 5991, 5992. If the customer of the second case gets no mail from what S02b built, that is `STATUS: BLOCKED` with the failing case, never a change there.
- `ended_at`, `gone_at` and the days of anybody who cancelled, whose debt we knew, or who pays.

## Interfaces

- `cancelled` by D13 with the ruling. The subscription "over last" is found as S02c finds it.
- The 14 days by D15 with the ruling, by `billing_end_hold_write`, under the locks and in the order of the head of 5990. Nothing asked for (`end_asked`, or the two marks of the row or of the call), no `past_due_since`, no debt known before for this subscription.
- After a change of 5990 make the local test databases that ran it anew, as the brief of S02c says (`erp_test`, `erp_multi_*`, `erp_moved_*`; leave `erp_dev` and `erp_test_platform` alone).

## Done when

- every check of the step passes
- by real events, each also with the events in the other order and each event twice: one subscription, `payment_failed` lost, `unpaid`, then ended by Stripe: open for 14 days from the first of the two we heard, then shut, never longer; the same where only the end is heard, from a row that still said `active`, with `unpaid` nowhere: 14 days when Stripe's event says that nobody asked for it, by what the documentation allows us to know (say in the report what it does not settle, and choose the side that shuts nobody without a word); paid within them: open as before and nothing left of the hold that a later end could use; the debt's event comes late: the debt's stages decide, with its first day
- an end the customer asked for, at the period's end or to a date, and one of staff: no day more than before this step
- given up, paid again, given up again: 14 days from the second time; given up twice without a payment between: the first day
- `cancelled`: an older one cancelled, the last one given up, not asked: false, before and after the 14 days; asked for the end of that one too: true; both given up: false; all cases of S02c as they were
- each such customer gets one mail that names the day, and one when access ended; none of them says he cancelled where he did not, or the report names the sentence and the key for the track session
- the limits of `ended-cost.test.ts` hold unchanged

## Out of scope

- The website's gate, advertising money, pages.
