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

## Replan 9 December: owner rule 16

The owner's rule of 9 December 2026 (builder rule 16: no new UI until the owner's mockups; new
features as data, logic, API procedures and background work, proven by API-level and unit tests)
was applied to the steps not yet built. T07AS01 to T07AS09 and T07AS18 are unchanged.

- Removed: T07AS10 (bell and inbox page) and T07AS11 (settings pages), which were only new UI.
- T07AS12 is the push logic only: `apps/client/src/pwa/push.ts` (`enablePush`, `disablePush`,
  `pushState`, `pushSupported`; permission first, worker update, neutral text, subscribe), the
  worker's `push`, `notificationclick` and `PUSH_TEXT` handlers in `sw-push.ts` registered by
  `sw.ts`, unit tests of the order and of the handlers, `disablePush()` at sign-out only as a
  call in the existing menu entry; no button, no `e2e/pwa/push.spec.ts`; the existing pwa suite
  must still pass. Depends on T07AS18 only. Review stays opus at high.
- T07AS13 is the integrate step closing M1 at the API level: one test through
  `runJobsUntilIdle` (notify, deliver, fake-inbox email, `notifications.list` and `markRead`,
  fake push, digest, cleanup, `me.get` unread), seam repairs, K1, "Plan changes needed:"; no
  browser spec, no `minPassed` change. Opus at high, review opus at medium. Depends on T07AS05,
  T07AS06, T07AS07, T07AS08, T07AS12, T07AS18.
- T07AS14 also: the independent review of the change T07AS08's reviewer made to
  `packages/server/src/auth/members.ts` (sign-in code nobody independent has read; the step's
  reviewer is that review), a per-user cap on `notifications.test` with a test, and a bounded
  `notification.read` event for `markRead` with `all: true` with a test. Review model as planned.
- T07AS15 depends on T07AS09 only; its launch items say that push and the emails' links wait
  for the deferred screens, and that the three feature keys stay off until then.
- T07AS16 runs the existing `test:e2e`, `test:a11y` and `test:pwa` (they must stay green) and the
  other acceptance commands; no floor is raised (`tools/accept/suites.json` protected).
- T07AS17 writes `autobuild/UI_DEFERRED.md` on the track branch (eight rows: bell, inbox page,
  settings page, defaults page, push button, browser specs, accessibility scans, pwa push spec)
  and reports Q7.15, Q7.16, Q7.18 and the button half of Q7.17 as deferred, never as met.
- Requirements Q7.15, Q7.16 and Q7.18 are prefixed "Deferred by owner rule 16 (no new UI): " and
  mapped to T07AS17 only so the plan check counts them; Q7.17 keeps its logic half on T07AS12.
- Checks added: no new file under `apps/client/src/views/` or `e2e/` (T07AS12, T07AS13); the two
  `T07AS14:` tests; the deferred rows and `UI_DEFERRED.md` lines (T07AS17).

`node autobuild/ab.mjs validate`: valid, 16 steps, one warning, answered here: T07AS14's brief
is over 140 lines because the three items above belong to the track's final isolation pass and
its one Fable review (a separate step would need a second Fable review for about 40 lines of
code).
