# Plan review of track T07A

One round, three read-only critics in parallel (9 December 2026):

- Completeness and architecture (fable, high): 13 findings (5 MUST, 8 SHOULD).
- Step design (opus, high): 12 findings (5 MUST, 7 SHOULD).
- Model, effort and cost (opus, high): 13 findings (4 MUST, 9 SHOULD).

Applied by the planning agent (plan valid, 18 steps, no warnings):

- Five tables, not four: K1 target 22 of 22 tables, every floor raised.
- `docs/ARCHITECTURE.md` section 10 rows written by the procedure steps (the contract test reads them); new contract groups inserted before `billing`.
- Deliver job crash recovery: claim by a plain `commitChange`, `again` while `sending` is fresh, one final `ctx.commit`; tested through `runJobsUntilIdle` with seam `deliverHooks.afterClaim`.
- `recipientAccess` builds the store with the recipient as actor; owner-rule and negated-condition tests.
- Digest selects only due users with a cursor; cleanup also removes former members' prefs, user settings and push rows, and deletes nothing by membership when the member read is empty or fails.
- Isolation cases made able to see leaks (sentinel records, `ownIds`, no widened `valid`).
- Push split: T07AS09 adapter (fable review), new T07AS18 subscriptions, procedures, deliver push half (fable review); staff support sessions cannot subscribe; permission prompt first in the click.
- T07AS14 owns threat-model and inventory rows and reviews the whole track diff against design section 5.
- Dependencies fixed (T07AS11 on T07AS10; push procedures on T07AS05, T07AS07).
- Models: T07AS01 sonnet high; T07AS03, T07AS08, T07AS13 opus high; reviews raised on T07AS02, T07AS06 (fable), T07AS08, T07AS12; T07AS16 sonnet medium without review.

Not applied: splitting T07AS02 (kept whole on opus high, review raised instead); `max_attempts` 2.

Session rule (CHAIN.md "Fable builds nothing"): `max_attempts` stays 4. Any build, retry or rescue that `ab.mjs` prints on `fable` is started on `opus` at `high` instead. A review printed on `fable` stays on `fable` at `high` only for the steps the plan gives a Fable review (T07AS01, 03, 05, 06, 07, 09, 14, 18); for any other step it runs on `opus` at `high`. While Fable is at its usage limit, the rules of CHAIN.md "When Fable is at its usage limit" apply.

A second round was not needed: every MUST was applied as written.
