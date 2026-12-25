# TINB4S08i: note of the second reviewer (25 December 2026, 20:48 UTC; the review is not finished)

The tree with `TINB4S08i.review.patch` is whole and judged right; the first reviewer's repairs are kept. Repairs of the second reviewer (`packages/server/src/inbox/`), each with a case that was red before:

- A (low), `ai/reply/meeting.ts`: only a later text that names an untold meeting hides it from the sweep.
- B (low), `sweep.ts`: one failing meeting no longer throws away the `again` of rows that still wait.
- C (low; F-TINB4-S08i-5), `ai/reply/unsent.ts`: no "not told" notice when another conversation of the lead told of the meeting.
- D (low to medium; F-TINB4-S08i-4), `send/job.ts`: the sweep queues no second send job for a held message. The same source hunk as main's ae1db4f05.
- G (low to medium; F-TINB4-S08i-4), `ai/reply/claim.ts`, `ai/reply/job.ts`, `sweep.ts`: after a take-back by the sweep the waiting customer gets a reply run.

Ran on this tree: inbox, schedule, notifications and `isolation/inbox`: 115 files, 2,097 passed; typecheck, lint, check: exit 0. SHARED WITH TEVL2: none. No frozen file changed.

**The full verify on this tree ended RED** (21:00 UTC, `exit 1 in 2446 s`; typecheck, lint and check passed; tests: 84,610 passed, 1 failed, 73 skipped; 2 of 2,179 files red). Neither is one of the two known exceptions, so the step does not close on it:

1. `packages/server/test/inbox/leads/unconfirmed-facts.test.ts`, "the proven answer names another budget: it stands there, confirmed": `values.budget` was undefined instead of 700000 USD. The file belongs to this track. Cause not known: find out whether the assessment lost its write under load (a real fault) or the test reads too early.
2. `packages/db/test/snapshot.test.ts`: `pg_dump` of `erp_test` failed because another test's schema `pgboss_t_*` was dropped while it ran. It reads as a race between two test files, not proven.

Both files run alone right after: 3 of 3 runs green (48 tests each). This step's changes touch neither file. That is no pass: look for the cause of 1 first (run it beside other test files, under load), then a new full verify.

The four files in that verify: 48.3 s together, over the 45 s of the brief (unsent-meeting 16.0 of 20, lost-turn 13.9, stranger-in-thread 9.9, visitor-bookings 8.5). Make the set-up cheaper, drop no case, change no limit.

Owed: these two points, a new full verify with exit 0 on the final tree, then the report.
Open: F-TINB4-S08i-6 (inbox reply and sweep, low to medium): details to be found again by the next reviewer or from the chain session; decided in S09 at the latest.
