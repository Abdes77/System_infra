# TS6B: repairs of the review of the merge of main 37dc321c4c

All four findings of TS6BmergeMain37dc3.review.md are repaired, and `TS6B-F27` is written down. Not pushed. `TS6B-F26` itself (events of another region are dropped) stays open; it now holds North America closed.

## Finding 1 (medium): a dropped event can be lost for good

1. autobuild/FINDINGS.md:939: `TS6B-F26` is medium, must be closed before North America is opened, and names both cases: a refund at Stripe or a first dispute of an invoice older than 150 days, and a paid invoice that no charge holds.
2. tools/regions/set.mjs: `TS6B-F26` in `OPENING_WAITS_FOR` and in its comment; tools/regions/test/set.test.ts:379. Also every document that lists the names: docs/RUNBOOK.md:4870, docs/ARCHITECTURE.md:58, docs/THREAT_MODEL.md:820 (and a line of its own, 827), docs/HUMAN_TODO.md:1028.
3. The three wrong sentences: docs/DECISIONS.md:18821, docs/RUNBOOK.md:4908 (now says what to do in each case), the comment at packages/server/src/advertising/funds/events.ts:109.
4. packages/server/src/advertising/funds/events.ts:115: each dropped event writes `console.warn('advertising.funds.event_dropped', { invoiceId, eventType })`, in the form of the module's other lines. It is not behind the limit of `region.misrouted`. A decision says so (docs/DECISIONS.md:18824).

The runbook warns against correcting a late refund with `funds.adjust`: paying back reads the invoice again first (`syncedLook`, refund.ts) and would take the amount out twice. That is by reading, not by a test.

## Finding 2 (low): the times

"Within about 30 minutes; once a day for a closed workspace or one without the key; later when more than ten are due": FINDINGS:939, RUNBOOK:4910, DECISIONS:18821.

## Finding 3 (low): the repair F26 proposes

FINDINGS:939 names both ways: the EU hands the verified event on to the region, or a second address, with what that needs (limited to advertising or proven safe, a `STRIPE_WEBHOOK_SECRET` per project, `holderOf`).

## Finding 4 (low): the tests

packages/server/test/advertising/funds/events.test.ts, "a tenant another region serves":

- The first case delivers a payment and a refund under the other region, expects a line for each within the one minute, and then runs `runFunds` in the tenant's region in place of a second delivery: both are booked.
- New: a list of databases that cannot be read answers 500 and writes no `event_dropped`; with the list back the same event is dropped with 200. The driver is wrapped so that only the reading of the list fails, and the case checks that it was asked for.

## New finding

autobuild/FINDINGS.md:940, `TS6B-F27` (low, open): the three role lists against pools.test.ts, and the clean-up of dispatch-role.test.ts:431 and 485, each with its proposed repair. The id was free in autobuild/, docs/, tools/ and packages/ of this branch; other branches were not searched.

## Red without the repair

| Taken away | Result |
|---|---|
| the log line, and `TS6B-F26` in the list | 6 failed, 93 passed: 4 cases of set.test.ts, 2 of events.test.ts |
| the check of the kind of error (everything swallowed) | 2 failed, 54 passed: the unreadable list (200 instead of 500) and main's own case "the first read fails" |

## Checks

`pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.

`pnpm test` of the five named paths in one run: exit 0, 15 files, 440 tests, all passed (68 s).

Not run, by the brief: full `pnpm verify`, K1.
