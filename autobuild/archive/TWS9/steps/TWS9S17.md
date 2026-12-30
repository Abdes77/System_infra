# TWS9S17 · A refund list that is older never wins

## Outcome

When two looks at one payment overlap, the list of refunds that was read first can never replace the one read later. What was given back is then never too high and never too low, also with refunds made by hand of which one failed.

## Read

- autobuild/reports/TWS9S08b.review.md, "Open" 1, and autobuild/reports/TWS9S08b.md, "Not repaired": the race in both directions, with figures
- packages/server/src/tenant-payments/facts.ts (`isBehind`, `mergeRefunds`, `mergeFacts`), and look.ts, apply.ts, refunds.ts, accept.ts where they read or store the facts; the adapter's reading of the refund list (`grep -rn "ProviderRefund" packages/server/src`)
- the migration files 4531 and 4533 in the tenant migrations, and the schema in packages/db that mirrors 4531
- autobuild/SPEC.md Q45.905, Q45.906, Q45.911; the tests of facts, look and refunds in packages/server/test/tenant-payments

## Owns

- facts.ts and what stores or reads its fields in packages/server/src/tenant-payments; migration 4531 (and the guards of 4533 where they name its columns); the matching schema; their tests; in tools/kpi/payments* and tools/stripe-mock only what this breaks; docs/DECISIONS.md

## The repair

- The row keeps two numbers of the list last merged: how many refunds it had, and how many of them had failed (or were cancelled). At the provider neither ever falls: a refund is not removed, and a failed one stays failed. A list with fewer of either is the older one and changes nothing about refunds.
- Check that premise against the code first: is the whole list read, over all pages, or refused? Is it always the list of the same intent? A list that was cut short must never be stored as a complete one. Where the premise does not hold, repair that too, or take a rule that holds, and say why in a DECISIONS line.
- `refundedMinor` may fall when a refund failed, and `isBehind` must allow that: today's rule on the sum refuses every fall. Say in the report how a newer list with a smaller sum gets through, and test it. Keep each condition of `isBehind` that still adds something; one that the two numbers make needless goes, with its reason.
- When a list is refused as older, nothing of it is used: not the sum, not `refund_pending`, not the state of a refund of ours, not an alarm.
- The two columns are not null with default 0, whole numbers of at least 0, failed at most as many as all. Who may write them follows the other columns of the look.

## Rules of this track

- Migrations 4530 to 4533 were never merged or applied to a hosted database: change the file **in place**, no 4534. After every change: `node autobuild/steps/tws9-db.mjs`.
- Every lock on a payment row is `for no key update`; no call to Stripe while a transaction is open. Tenant rows only through `getTenantDb(tenantId)`, writes only through `commitChange`. Money in whole minor units with a currency.
- No key, token, page address or provider event in a log, an audit row, an outbox event or an answer.
- No new procedure, feature key, screen or browser test. No check, limit or test is loosened. No call to a real provider.
- Decisions: lines `- TWS9S17: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts (TWS9S14 and TWS9S08b accepted this limit) says "replaces ...". Remove no line of a shared document.

## Done when

- tests that fail on the code of before and pass now, each written with the order of the two looks fixed, through the function that stores the look and the real database, not `mergeFacts` alone:
  1. a refund by hand of 400 fails between the lists; the look that read first is stored last: the total stays 0 and the purpose is told once in each direction
  2. one by hand of 500 had failed, a second of 300 is made between the lists: the total stays 300, and a refund of ours that is too large by it is refused
  3. the same two with the looks stored in the right order
  4. two refunds change between the lists, one failed and one new, with equal sums
- a refund that fails still lowers the total at the next look, as before
- the reading of KWS20 shows 0 for all five counts with 1,000 histories (`--dry --gate`), and `never met: nothing`
- the report has these lines, each at the very start of a line, in plain text without `#`, `-` or `**` before it: `Verify: exit 0`, `Tests changed:`, `Race:` (which tests failed before the repair)

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 1000 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S17`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Look for a pair of lists, in either order, that the two numbers do not tell apart and that still changes money, a state or a message. Look for a look that is newer and is refused for ever, so that the row never catches up. Take the repair out for a moment and see the new tests fail. You need not run the full verify.

## Out of scope

The order of disputes; the pay address; anything outside the payments of this track.
