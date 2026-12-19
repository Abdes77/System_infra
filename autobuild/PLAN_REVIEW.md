# Plan review of track T21C

One round, three read-only critics in parallel (19 December 2026), each on Opus at high effort
(the completeness and architecture critic would have run on Fable; chain B runs no Fable, line in
`autobuild/FABLE_OWED.md`):

| Critic | Model | Findings |
| --- | --- | --- |
| Completeness and architecture | opus, high (instead of fable) | 8 MUST, 7 SHOULD |
| Step design | opus, high | 4 MUST, 7 SHOULD |
| Model, effort and cost | opus, high | 3 MUST, 10 SHOULD |

Applied by the planning agent (every MUST, every SHOULD except two), recorded as
`- T21C plan (review 1):` lines in `docs/DECISIONS.md`. The main changes:

- T21C's runtime modules live in `packages/runtime/src/offline-app/`; T21A's `src/offline/` and
  its protected tests (`harden.test.ts`, `exports.test.ts`) stay as they are.
- T21CS02 may change only the version expectation of T13A's `store.test.ts` (version 2, six stores).
- Only the Web Lock holder writes the queue; other tabs send their change over the channel
  (no lost change across tabs). Replay starts only after a `me.get` answer in this page.
- The first download and the policy fetch have callers; one window-renewal path (`recheckAll`);
  `noteSeen` has callers; the device key is wrapped at enrolment; every wipe rule has a named caller.
- Permissions §5.5 keeps the "says it is offline and since when" sentence and adds that no device
  can be enrolled until that notice exists; UI_DEFERRED rows say so.
- A declined sign-out stops every caller (`signOut(): Promise<boolean>`).
- T21CS09 split into 09a (runtime boot), 09b (app wiring), 09c (§5.5 with its frozen-contract review).
- Test-time budgets per new file checked on the gate's `vitest.json`; all new T21C files at most 90 s.
- Case titles checked as passing tests, not by grep; K6 baseline handles a later merge of main.
- T21CS15's builder runs no suite itself; T21CS14 gates `kpi:offline`; T21CS16 skips the full verify.
- Model changes: T21CS05 sonnet high, T21CS11 sonnet medium, T21CS16 review opus medium.

Not applied: dropping T21CS12's review (it may repair isolation code, and the completeness critic
asked for a section-12 reviewer focus there); T21CS13 at xhigh (the chain B rule keeps opus high).

A second round was not run: every MUST was applied and the plan validates (18 steps).
