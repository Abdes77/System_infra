# TINB4S08i: note of the second reviewer (25 December 2026, 20:48 UTC; the review is not finished)

The tree with `TINB4S08i.review.patch` is whole and judged right; the first reviewer's repairs are kept. Repairs of the second reviewer (`packages/server/src/inbox/`), each with a case that was red before:

- A (low), `ai/reply/meeting.ts`: only a later text that names an untold meeting hides it from the sweep.
- B (low), `sweep.ts`: one failing meeting no longer throws away the `again` of rows that still wait.
- C (low; F-TINB4-S08i-5), `ai/reply/unsent.ts`: no "not told" notice when another conversation of the lead told of the meeting.
- D (low to medium; F-TINB4-S08i-4), `send/job.ts`: the sweep queues no second send job for a held message. The same source hunk as main's ae1db4f05.
- G (low to medium; F-TINB4-S08i-4), `ai/reply/claim.ts`, `ai/reply/job.ts`, `sweep.ts`: after a take-back by the sweep the waiting customer gets a reply run.

Ran on this tree: inbox, schedule, notifications and `isolation/inbox`: 115 files, 2,097 passed; typecheck, lint, check: exit 0. SHARED WITH TEVL2: none. No frozen file changed.

Owed: the full verify on this tree with its exit code; the time of the four files in it (at most 45 s together; run alone they took 55.7 s: unsent-meeting 18.0, lost-turn 17.5, stranger-in-thread 12.6, visitor-bookings 7.6; the tree before took 63.0 s the same way). Over 45 s: cheaper set-up in stranger-in-thread and lost-turn, no case dropped, no limit changed, then a new verify. Then the report.
Open: F-TINB4-S08i-6 (inbox reply and sweep, low to medium): details to be found again by the next reviewer or from the chain session; decided in S09 at the latest.
