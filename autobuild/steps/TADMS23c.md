# TADMS23c · Leaving: the order, as rules

- Part of the step TADMS06b, not a step of the plan: checks, `scope`, `save` and the report carry that id.
- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1250, Q41.1251, Q41.1252, Q41.1253. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1250
  Q41.1251 Q41.1252 Q41.1253`.
- Beside: wave 2 (contract section 6, point 29)

## Outcome

What comes next when a customer leaves, what it waits for and when it can still be called off is one table for all platforms, so
that no account is closed with a campaign, a bill or money in it.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.17 6.23
  6.28 6.29 7.leave-rules 8`
- `packages/server/src/advertising/managed/{rules,request,look-times,deposit-loss}.ts`
- `packages/server/test/advertising/managed/attacks/{greedy-tenant,people,swapped-ids}.json`, the cases of TADMS23a and TADMS23b

## Owns

- `packages/server/src/advertising/managed/leave-rules.ts`
- `packages/server/test/advertising/managed/leave-rules.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `nextLeaveStep(facts, now)` answers one thing to do or one thing it waits for, never two: (1) pause, (2) wait for the figures
  of every day up to the last pause, (3) money back at TikTok until the balance is 0 or `deposit_stuck` is open, (4) **remove
  every campaign, read back**, then the platform's own way by `PLATFORM_RULES.closes`, (5) the last leads, the row, the place,
  the Page.
- Every fact is a member of the input and may be null for "not known"; null always waits and never goes on. A campaign made at
  the platform meanwhile puts the leaving back to its removal, not to its start.
- The times: 3 days after the last delivery and 10 days of trying at TikTok, 35 days at LinkedIn (`later`), an hour at most for
  the last leads, 10 days for a campaign that cannot be removed: then `close_by_hand`, and leaving goes on.
- `mayCancel(facts)`: only while step (4) has not begun (`closeSentAt` null), and never for a request that was given up
  (`refused`) with an account that was not usable: there the wish waits for `left`.
- `idleCode(facts)`: the codes of Q41.1253 with `keys_missing` and `campaigns_left`, in their order. What a tenant closed by
  billing or `force` skips is said by the caller's facts, not by a second table.
- Nothing says `closed` of an account whose campaigns are only paused, at any platform; nothing says that an account at Google
  or Microsoft cannot spend.

## Done when

- `leave-rules.test.ts`: every platform from the first step to `left`; each step held up by each of its conditions, false and
  unknown; each time one minute before and after
- called off before and after step (4), and after a removal that failed; a campaign that appears in each step
- `idleCode`: every code alone, two at once: the first of the order
- attack cases: the balance is 0 because it could not be read; the figures are complete but for the day of the pause; an account
  of a newer round; `deposit_stuck` opened by another account of the tenant
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/leave-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS23c` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS23c --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS23c` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Doing any of it (TADMS23a, TADMS23b), the look afterwards (TADMS24a, TADMS24b).

## Review

By an agent that did not see the work, on Opus at high effort. Reach `left` with something alive at the platform. Compare each
time with the spec and the contract. A reviewer does not run the full `pnpm verify` (contract section 1).
