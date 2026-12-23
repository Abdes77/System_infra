STATUS: DONE

# TADOS02b · Cases first: stops, switches, permissions

58 worked stops (107 expected `Pausing`), 133 worked switches, 13 permissions, and their reader. Four new files, all under
`packages/server-admin/test/advertising/overview/`: `cases/stops.ts`, `cases/switches.ts`, `cases/permissions.ts`, `cases-switch.test.ts`.
No product code. Left uncommitted in `/home/user/tado-wt`.

## Done when

- **The reader passes.** `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/cases-switch.test.ts
  packages/server-admin/test/advertising/overview/cases.test.ts`: `Test Files 2 passed (2)`, `Tests 1676 passed (1676)`, exit 0.
  It asks for what the brief lists: every path but 12 once, unique names, the sums, `done` as in Q41.1922, no `done` over a covered pair that
  is `reallyActive` but for path 9 and there for less than 150 minutes, one `Pausing` per stop, thirteen procedures, eight callers. Beyond
  that: `campaigns` is the sum over the covered pairs; rows are such as a reading writes; each command once and twice, on one platform and on
  `all`, by both ways, killed before and after the commit; a refusal writes nothing; a wake reaches all it can or nobody.
- **A line of reasoning beside each expected `Pausing`.** Counted with awk: 107, none without a comment line directly above it.
- **Every choice is listed:** `Decisions:` and `Left open:` below.
- **The gate's other commands:** `protected TADOS02b` exit 0; `scope cases` exit 0; `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check` exit 0. `verified TADOS02b` cannot pass yet: it needs the session's `save` (contract sections 1 and 7). I ran no
  full `pnpm verify`, so there is no line `Verify:`.

Further checks, not kept in the tree. I wrote two throwaway functions from the spec and ran all cases against them: none disagreed. The same
person wrote both, so this finds slips, not a wrong reading of the spec. Then I changed one rule at a time, 50 for the stops and 23 for the
switches (a limit strict or not, a rule left out, milliseconds instead of microseconds, a sum instead of the higher value): each was caught by
at least one case; one was missed at first (exposure and budget added) and got a tenant of its own. Last, five faults put into the data
were all found by the reader, and taken out again.

## Decisions:

Lines for `docs/DECISIONS.md` (step TADOS02b).

Stops:

- TADOS02b: every moment lies at or after every stop of its case, so that each can be written as rows; "the next stop" is a case of its own or a
  later stop of `all`.
- TADOS02b: a tenant that is not active is confirmed by points 1, 2 and 4 of Q41.1922; the whole third point is waived, not only its 150
  minutes. No job of it reads structure, so otherwise a tenant closed before a stop would hold it open for ever.
- TADOS02b: `campaigns` also counts pairs of closed tenants and the last stored number of a pair that is not read; `keyOff` counts active
  tenants only, as it is a part of `running` and `notRead`.
- TADOS02b: a stored `problem` takes a confirmation back at once, though `read_at` and the numbers are still good.
- TADOS02b: a route released before the stop comes back into the set when the latest try failed (`problem` not null), as the rule's words ask; a
  `kept_closed` pair that was quiet before the stop stays out, because its rule names `quiet_since` only.
- TADOS02b: equal times: `quiet_since` equal to the stop leaves the set; `read_at` equal to `released_at` does not; exactly 60 s after the stop
  is not later; exactly 90 and 150 minutes are too old.
- TADOS02b: "running" asks nothing of the structure, so a tenant without the key whose campaigns run is `running`, not `notRead`.
- TADOS02b: a live route beside a row that has been quiet for long stays in the set (an account connected anew).

Switches:

- TADOS02b: ending what is ended already (start, unseal, close, on again) is `changed: false`, not `stale`, whatever value was seen: what the
  caller wanted is so (Q41.1925 "says so"). It wakes nobody and is audited with 0. Only a repeated stop wakes again.
- TADOS02b: the ceiling is stricter, as Q41.1923 says "another one now: CONFLICT": a retry with the value first seen is `stale`, even when the
  ceiling already is what was asked for. With the present value seen it is `changed: false`.
- TADOS02b: `seenAt` is compared only for a breaker that is open for ever; one with an end is named by `breakerUntil` alone.
- TADOS02b: `infinity` in the row is `breakerUntil` null in the call; null in the row is closed. The two are never compared as equal.
- TADOS02b: `still_running` counts routes, not tenants, and also those of closed tenants; `whileRunning: false` is as not said; a standing stop
  does not replace it.
- TADOS02b: a stop wakes tenants with a live route only; `kept_closed` is not live (as in the seal's definition). Two routes, one wake.
- TADOS02b: a seal, the ceiling and the smaller switches wake nobody; start, unseal and closing a breaker wake in the same order as a stop.
- TADOS02b: any first ceiling needs `confirmLarge`, also a small one, and any above 0 after 0; taking the ceiling away (null) needs none.
- TADOS02b: a refusal writes no audit row; every other call writes one, also when nothing changed.
- TADOS02b: `VALIDATION` has the refused member of the input as its reason (`platform`, `reason`, `maxUsdCents`); the spec names none.
- TADOS02b: `tenants` stands in the answer of stop, start, seal (0) and unseal, as in the table of Q41.1940; for the others the number is in the
  audit row only.
- TADOS02b: the cases use the functions' words: `seal` and `unseal` are two commands where the procedure says `on`; command cases have no seen
  value and no `confirmLarge`. `NOW` is the row's time, `STAFF` the caller's id; `updated_at` is among the changed columns.
- TADOS02b: times are PostgreSQL's text in UTC with microseconds, as `tenants.list` keeps them.

Permissions:

- TADOS02b: the paths are those in the staff contract, `advertising.platforms.stop` and so on (router `advertising`, Q41.1940).
- TADOS02b: no permission contains another: `manage` or `money` alone cannot read, because the gate compares one name.

## Left open:

No case decides these; the spec does not, or says two things.

- A pair without an open account whose `structure_at` lies 1 to 60 s after the stop. The third point says later than 60 s, the paragraph on such
  pairs says "later than the stop". For TADOS11 I advise the 60 s: the price is "not read" until that stop ends.
- **A closed tenant whose campaign a person switches on at the platform.** Our mirror says paused and nobody asks the platform, so `done` can be
  true while it spends, without the 150 minutes of path 9. It follows from "not asked for" in Q41.1922, but the limits "said openly" there do
  not name it, and path 9 is called the only exception. I wrote no case, because the reader would have to allow a second one. The runbook
  (TADOS19) should name it, or the spec should decide it.
- A route released at exactly the time of the stop.
- `seal` on a platform that is already sealed, with live routes and without `whileRunning`: `changed: false` or `still_running`.
- `setSwitch` for `events` or `public` with a platform other than `all`.

Deviations: none.

Skipped: none; the step has no live check.

Rule 14: no search; the step is this product's own data. The reader uses Vitest, which is installed.

Provides:
- `cases/stops.ts`: `STOP_CASES: readonly StopCase[]` (TADOS11, TADOS17)
- `cases/switches.ts`: `SWITCH_CASES: readonly SwitchCase[]` (TADOS10, TADOS14)
- `cases/permissions.ts`: `PERMISSION_CASES: readonly PermissionCase[]` (TADOS14)

For the chain session: append the lines under `Decisions:` to `docs/DECISIONS.md`, then `save` (contract section 7). The second point of `Left
open:` wants a decision before TADOS11.

Verify: exit 0 in 1626 s (1605 test files, 64149 tests)
