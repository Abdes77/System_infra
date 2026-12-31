# Keeper repairs 2: the independent reviews

Each review was made by an agent that did not see the work. Its two lists say what it ran and what it read.

## H: the builder form patch of TUI17 (2ed5810b0): accepted with changes, changes taken

The source line is right and unchanged. The test that came with it was red here: it names the block
`meetings`, which exists on `claude/final-build-tui17` only, so it failed with and without the
change. The builder of this batch had committed it without running it. The reviewer's tests replace
it (cases on the block `form`, and one through the page editor).

| Fault planted | The patch's own test | The tests now |
| --- | --- | --- |
| The change undone | not caught (red either way) | 5 red |
| A required value cleared too | caught by an older test | 2 red |
| Cleared on an empty variable | not caught | 1 red |
| `0` and `false` cleared | not caught | 1 red |

- Old pages with `{value: ''}`: only `form.recordId` is optional here. They load without an error, show
  "No record is chosen." at run time as before, and are repaired by giving an id.
- New and intended: emptying the record id of a form in edit mode now holds the page back and disables
  Publish until an id is given. Before, a form that can only say "No record is chosen." was saved. A page
  nobody empties is not held back.
- Trap for later blocks: an optional operand must list `value` before `var`, as all do today; otherwise
  choosing "value" jumps back to "var".

Ran: `packages/builder` and `packages/blocks/test` as committed (1 failed of 1,046) and with the new tests
(1,051 passed); four planted faults over both packages; the patch on TUI17 (69 passed, two faults); all nine
`e2e/builder-*.spec.ts` (14 passed; a first run was void, another agent's start ended its stack).
No browser spec touches a record id, so that run shows no general regression and not the change itself.
Read: `SettingsForm`, `OperandEditor`, `ActionEditor`, `puck/save.ts`, the settings of `form` and `detail`,
parts of `PageEditor`, `store`, `Builder`, the CRM template's pages.

## Items C, D, I and the race in experiments.test.ts

Reviewed by an agent that did not see the work (Opus, high), old against new, on scratch databases
made from the template. Verdict: all four accepted; two of the reasons first given were corrected.

| Item | Verdict | What the reviewer planted and saw |
| --- | --- | --- |
| C, `rollup/isolation.test.ts` | accept | the tenant filter removed with row security open: 10 red; the same only in parallel workers: 4 red; the policy function not parallel safe: 4 red. With `reltuples` 0 and autovacuum off the old test is red 3 of 3, the new one green 3 of 3 |
| D, `billing-policies.test.ts` | accept, one loss | beside a neighbour that adds and removes plans: old 4 red of 25, new 0 of 25. Three faults the old test missed are found now (`default` lists every plan; wrong order; the save of `default` answers plans of other policies). Two it found are missed now: a plan that does not exist, or a missing plan that is not the test's own, in the save answer of `default` only |
| Experiments, attack 6 | accept with a change, taken | a mark in a standing scratch queue, in the real job queue and through an open policy: all red. A schema of an unknown name that vanishes: red |
| I, `audit-export-limits.test.ts` | accept the test, not the cause | a refused page that ends the file as if whole, a refusal that is reported, the cap not enforced, pages read ahead, a page asked again and again: all red; a refusal replaced by a plain error is found only by the new test |

- **Order 366 stays open.** The order says the export can read its later page before the hold has the
  slot. It cannot: the old test read the answer only after the hold stood, and one second put
  between them changed nothing. The old case ran 40 of 40 green beside four processor burners. The
  first red was never reproduced; the new test says which step failed when it comes back.
- **The race of the experiments test was half repaired.** The schemas `t_…` and `meta_t_…` of
  `packages/db/test/migrate` vanish in the same way; the reviewer's change (`e723fbdba`) skips them
  by exact name and only when the relation is gone.
- A mark that sits in a scratch queue which is dropped between the listing and the reading is not
  named. The old test went red there too, but only by accident and without naming a leak.

RAN: each new file 5 of 5 alone; the old and the new version beside a neighbour made to disturb them;
25 planted faults, each against old and new; at the end all four files on `erp_test`, 51 of 51.
ONLY READ: the product code behind them, the shared helpers (none was changed), the other tests that
analyse the totals table. NOT RUN by the reviewer: `pnpm verify`, K1, K2, browser suites.

## Item K, the waits of the stored totals (923ea823c, 9bd16328a): holds, after a change

First look at 923ea823c alone: the time-out is repaired, one check was weakened. Second look at both
commits: holds. The two belong together.

- **Found and repaired:** the split of `memory-separate` made a new store in each case. A store that
  repeats its own stored answer was red in the old file and green in the split one. One store is asked
  twice again, and the fault is red.
- **Found and repaired:** `owner/stored-totals.test.ts` waited in the same way inside a 5 s case.
- **Older transactions held open:** for 7 s, the file of item K before the repair 4 red, after it green;
  the owner file 2 red before, green after. For 13 s the hooks themselves end (`Hook timed out in
  10000ms`); that limit stands.
- **Notes, left:** in shuffled order both files are red (no script shuffles); a failed hook is counted as
  skipped cases, with the file failed; the owner file's "asked afresh" case stays green when `fresh` is
  ignored, before and after (`fresh-pending-live` in the other file finds that).

RAN: ten faults in the product code of stored totals against old and new, and one in the hand-over; held
transactions of 2 to 13 s; each split case alone; 124 files (4,036 cases) with the per-store fault.
ONLY READ: the other callers of the wait. NOT RUN: `pnpm verify`, `pnpm test:legacy`, runs under load.

## Item B and the rest (c00f09778, 15db2044a, 54f7c8b72, the merges, b2e7f8f84): holds

First by reading, then with planted faults on b2e7f8f84. No must; each finding was taken.

| Part | Verdict | What was planted |
| --- | --- | --- |
| B, K1 compares four more tables | holds | A's requests counted for B: red, in the new case alone; A's `ai_tokens` written to B: 4 red; a row of B in `trial_uses`, `billing_notices`, `funnel_events`: red, each by its name; seven ways in for erp_client to a table left out (column grant, PUBLIC, membership, view over view, function through function, trigger, dynamic SQL): 7 red |
| The three K1 cases changed for B | hold | `sessionsEnd` and `policySet` on A reaching B's sessions; the notice job marking B's notice or working on the tenant named in the event: all red |
| `casesEnded` before the network clean-up | holds | a timed-out case that sets A's list late: the next case 403 in the old order, clean in the new |
| `totals-tenant-parallel` | holds | row security off: 6 of 6 red |
| Overrun report (`limits.test.ts`) | holds after a change | no `over.` check, `max` for `sum`: red. A range one day too long stayed green: one assertion added, now red (run by the author, not by the reviewer) |
| Builder form | holds | `required` ignored: 2 red |
| Merges of main, item F | hold, by reading | main's `e2e/two-users.spec.ts` stands |

- **Not covered:** an `over.*` count written outside a request (jobs, and some branches of the limits) for a
  wrong tenant would not be seen by the new case.
- **Note:** `isolation/jobs.test.ts -t "billing.notice"` is red alone (3 mails for 1) and green in its file.
- **Not judged by a reviewer:** 77dcf59d1 (two cases near their 5 s limit), the widget address counter and
  the one statement of `resolve-tenant-domain` other than by reading, A2 and A4 other than by reading, the
  one line of `tools/standby/test/pg-local.slow.test.ts` (red without it, green with it, run by the
  author), `keeper-budget-table.md`.

NOT RUN by the reviewer: the whole K1, `pnpm verify`, the browser suites.

## KINB9's reading (ac6c3ae1f): fair, one hole found and closed

The reviewer ran a real worker beside the test (figures in `keeper-repairs-2.kinb9.md`) and called the new formula fair and nearer to
the truth than the old one. Planted, old against new: ingest standing still 3 s (both green, rightly) and 7 s (both red), answers 2 s slower
(old red, new green at 7,603 ms: slightly lenient at the border) and 3 s slower (both red), lost answers (both red), a second wait of 60 s and
slow answers on a busy machine (both green, wrongly). The last two are red since the repair the reviewer had tried itself.

- **The repair itself (077916319)** was read afterwards, not run by the reviewer: equivalent to its own, no conversation read twice.
- **Left:** a delayed run that the queue loses is not seen by this test, before or now.
- **Not proven:** the count of double replies; the planted second reply ended the test in another way.
- **Not judged:** the form with 200 conversations.
