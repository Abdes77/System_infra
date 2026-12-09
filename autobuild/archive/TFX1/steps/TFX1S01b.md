# TFX1S01b · The board's keyboard drags: CRM board :81 repaired by its cause, board :88 one bounded reproduction

## Outcome

This step has two tests, both keyboard drags of the same board block (`packages/blocks/src/blocks/board/`),
each with its own ending and its own report line: **`e2e/crm.spec.ts:81` first** (part A, below:
it has failure evidence and is to be repaired), then **`e2e/blocks-board.spec.ts:88`** (part B: one
bounded reproduction; check the crm :81 cause first as the lead for it).

## Part A: `e2e/crm.spec.ts:81` (CRM board keyboard drag)

"sales: a company, a contact and a deal; the deal moves on the board; the dashboard changes" failed
in 2 of 4 full browser runs (`pnpm test:e2e`, all files) at track TK4's closing (the chain
session's note); alone it passed 12 of 12. Its board part moves the deal Lead → Won one column at a
time: focus the card, `Space`, wait for the status `is over <origin>`, `ArrowRight`, wait for
`is over <label>`, `Space`, wait for the card in the next column.

**Likely cause (confirm, do not assume):** an arrow key sent before dnd-kit's keyboard sensor
listens for it. `KeyboardSensor.attach()` (`node_modules/@dnd-kit/core/dist/core.esm.js`, class
`KeyboardSensor`) calls `handleStart()` (the drag starts, the live region announces it, the overlay
and `aria-pressed` render) and only then adds its `keydown` listener in a `setTimeout`. An
`ArrowRight` that the browser handles before that timer is lost, and the status stays at
`is over <origin>`. Note what the test already does: it waits for `is over <origin>` after `Space`,
and that announcement comes from the drag start, before the timer. So first establish the order:
does the announcement (or `aria-pressed`, or the overlay) appear before the listener is attached?
Under load, Chromium runs input before timers, which can widen that window.

**Reproduce on the old code (`HEAD`) first,** within the bounds below, with the leads that fit:
the files that run before `crm.spec.ts` in the default order plus it (the full-run condition, not a
whole `pnpm test:e2e`), under load and with a CPU throttle via a CDP session; a `TEMPORARY` aid
that widens the window (for example an init script that holds the page's zero-delay timers back,
or sending `ArrowRight` right after `Space` without the wait, to show the key is lost when it
comes first). If `gh` works, the TK4 branch's failed `ci` runs may hold the failure message
(`gh run list --status failure --limit 40 --json databaseId,headBranch,createdAt`, then
`gh run view <id> --log-failed`, searching for "the deal moves on the board"); at most about 10
minutes; if `gh` is refused, say so and go on.

**Repair by the cause:** the test waits for the drag to be active, by an event that provably comes
after the sensor listens, before it sends the arrow key: an aria state (such as `aria-pressed`),
the live-region announcement or the drag overlay, if your reading of the sensor shows it follows
the listener; no longer timeout, no retry, no sleep. If no observable state follows the listener
(every one renders from the drag start), the fault is in the product (a user who presses an arrow
right after the lift loses it too): repair it in `packages/blocks/src/blocks/board/` (for example
a keyboard sensor whose listener is attached at once and ignores the key that started the drag, or
a state set only once it listens, which the test then waits for), with a unit test in
`packages/blocks/test/board/` that fails on the old code (QFX1.4). A helper both specs use goes in
`e2e/helpers.ts`. Then rerun the reproducing condition on the repaired code at least as many runs
as it took to fail, and prove 20 in a row under load (below).

crm :81 has failure evidence, so it ends **repaired**. Only if a bounded attempt really shows
nothing (no condition, no aid makes the arrow key or anything else fail) does it end as
"not reproduced, not verified", like :88's second ending below: `e2e/crm.spec.ts` unchanged, no
product change made for it, every condition recorded.

## Part B: `e2e/blocks-board.spec.ts:88`

`e2e/blocks-board.spec.ts` "board: the keyboard lifts a card, moves it to the next column and drops
it" (line 88 before TFX1S01a, about line 99 now; find it by its title) has failed now and then for
months, always with the same symptom: after the drop, the card was not in Open within 5 s. This
step makes one more bounded attempt to make it fail on the old code (`HEAD`) by a cause, with leads
the first attempt did not use, and ends in one of two ways, both `STATUS: DONE`:

- **Reproduced:** the cause is named, the test or the product is repaired by that cause (QFX1.1;
  a product bug with a unit test, QFX1.4), and the test passes 20 runs in a row under load.
- **Not reproduced** within the bounds below: `e2e/blocks-board.spec.ts` stays exactly as in
  `HEAD`, and the product and helpers change only by part A's repair (if that is in the product or
  a shared helper, :88's proof shows it holds there too, and the report says so); the report records every condition tried with its run count; the test is listed as
  "not reproduced, not verified" for the track report. That is a finding, not a failure.

Why the second ending exists: the first attempt, TFX1S01, ran :88 about 61 times on the old code
and it never failed as reported, so "each test was made to fail on the old code" could not be met;
the replan corrected that requirement for this one test (impossible as written for a test that does
not fail locally). You record that correction (below).

**Already tried** (`autobuild/reports/TFX1S01.md`, ":88: NOT reproduced"; `.tmp/tfx1-b88-old*.log`):
`-g` alone ×20 under load; after `blocks-actions.spec.ts:61` ×20, also at CPU 4×; both whole files
at CPU 6× (one slow page load, not the drop) and ×12; the CI order up to the board (67 passed). The
drop target is the announced column; `codeFor` is not a cause. Do not repeat these.

**New leads** (confirm, do not assume; pick the ones the evidence points at):

0. **Part A's cause, first.** :88 is a keyboard drag of the same board block (`dragKey` waits for
   the announcement after each key, which may precede the sensor's listener). Does an arrow or
   `Space` key lost before the listener fit :88's records (which line, which message)? If part A's
   aid makes :88 fail too, that is :88's reproduction, and part A's repair (if in the product or a
   shared helper) is its repair, proven on :88's own proof.
1. **Earlier failure records** under `autobuild/archive/`: `T02A/reports/T02AS11.md` 98-101 (the
   server logged no `tx.*` line: the update never reached it); `T04/reports/T04S24.md` 50-60 and
   `T01C/reports/T01CS06.md` 44-49 ("is over Open." then "dropped on Closed": a fourth "No value"
   column scrolls the columns sideways; repaired by `scrollBehavior: 'instant'` in `board/dnd.ts`;
   is there a scroll path it misses, such as the focused card's `scrollIntoView` or the page
   scrolling?); `mvp/reports/S056a.md` 27 (after `blocks-actions.spec.ts`); `T10C/reports/T10CS07.md`
   55-60 (a local full run, nothing kept).
2. **CI logs.** `gh` is installed and the first attempt fetched `main`'s job log with `gh api`.
   List the repository's failed `ci` runs (`gh run list --status failure --limit 40 --json
   databaseId,headBranch,createdAt`) and search each e2e job's log for "the keyboard lifts a card"
   (`gh run view <id> --log-failed`). A hit gives the message, the line and the test before it.
   Spend at most about 15 minutes here; if `gh` is refused, say so and go on.
3. **Shared-tenant rows and the 200-card page** (`pageSize` 200, ordered by id; every spec's
   gallery items stay for the run; `workers: 1`; a fresh database per `pnpm test:e2e`). Count the
   items present when :88 runs in the full order; do `newId()` ids sort by time? Can a refetch after
   the drop (after `records.update`, or the 30 s refresh) return a page without the card?
4. **Refetch against the update.** Whether a list refetch that answers before the update commits
   puts the card back in Draft (the first attempt's lead, not tested at the browser level).
5. **The overlay at the drop.** `main`'s T01A change (0d4dbd3, `git fetch origin main` read only)
   polls the overlay position before the drop. Read it for its reasoning; adopt nothing unless a
   failure here shows that cause.

**Bounds** (both parts). At most about 25 runs under each condition, and at most about six
conditions for :88 and about four for crm :81 (a condition that serves both counts once). A
condition is a file order, a CPU throttle, a data state or a temporary aid (a `test.beforeEach`
with a CDP session, a `page.route` delay on one response, a seeding loop), each marked `TEMPORARY`
and removed before you finish. Use the proof script so each count is recorded:
`node autobuild/steps/tfx1-proof.mjs proof b88-b-<condition> --runs 1 --load --assert playwright -- pnpm test:e2e <files> -g "<titles>" --repeat-each <n>`
(for crm :81, `crm81-b-<condition>`). Keep a whole-file `--repeat-each` of the board file at 20 or
below (the 200-card page).
A failure only under a condition no user can meet (for example, the page load itself timing out
under 6× throttling) is not the reported failure: record it and go on.

**If reproduced:** repair by the cause (the test waits for the event it raced against; a product
bug is repaired in the product with a unit test in `packages/blocks/test/board/` or the server's),
rerun the reproducing condition on the repaired code at least as many runs as it took to fail, and
prove 20 in a row under load (below). Allowed and forbidden waits: `autobuild/steps/TFX1S01a.md`
("How"); every case and assertion is kept.

**Either way, `docs/DECISIONS.md`:** at the very end, two or three lines starting `- TFX1S01b:`.
One names `e2e/crm.spec.ts:81` with its cause and repair (or, only if not reproduced, that). One
names `e2e/blocks-board.spec.ts:88` and records that its requirement "made to fail on the old code"
was corrected by the replan (it was impossible as written for a test that does not fail locally;
about 61 runs of TFX1S01 plus yours did not show it), with the outcome: not reproduced, test
unchanged, not verified; or reproduced, with the cause. The plan's check requires the words
`blocks-board.spec.ts:88`, `old code` and `crm.spec.ts:81` in your added `- TFX1S01b:` lines.

Rule 14 of `autobuild/RULES.md`: only Playwright's and Node's own API; no dependency.

## Read

- `autobuild/reports/TFX1S01.md` (the :88 part, the per-test section and the notes)
- `e2e/crm.spec.ts` (all), `e2e/blocks-board.spec.ts` (all), `e2e/helpers.ts`, `e2e/README.md`
- `packages/blocks/src/blocks/board/Component.tsx` and `dnd.ts` (the sensors and announcements);
  dnd-kit's `KeyboardSensor` in `node_modules/@dnd-kit/core/dist/core.esm.js`
- `autobuild/steps/tfx1-proof.mjs` lines 1 to 22
- The archive lines named under lead 1
- Only as the cause needs: `packages/blocks/src/blocks/board/model.ts`, `packages/blocks/src/hooks.ts`

## Owns

- `e2e/crm.spec.ts` (the :81 test, and temporary aids you remove)
- `e2e/blocks-board.spec.ts` (the keyboard test, and temporary aids you remove), `e2e/helpers.ts`
  (a wait helper both specs use)
- For a real product bug only: `packages/blocks/src/blocks/board/**`, `packages/blocks/src/hooks.ts`,
  `packages/blocks/test/board/**`, `packages/server/{src,test}/**`, `packages/records/{src,test}/**`
- `docs/DECISIONS.md`: lines `- TFX1S01b: …` at the very end

`node autobuild/steps/tfx1-proof.mjs owned TFX1S01b` refuses a changed file outside these.

## Do not change

- Config and environment files (`playwright.config.ts`, `vitest.config.ts`, `package.json`,
  `.env.*`), `tools/**`, `autobuild/steps/tfx1-proof.mjs`: a retry, a longer limit or an exception
  would loosen the suite.
- `e2e/builder-page.spec.ts`, `packages/builder/**` (TFX1S01c's, which runs after this step) and
  the :68 test (TFX1S01a's, reviewed).
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) and migrations.

## Interfaces

- Consumes: TFX1S01a's committed repairs; the seeded gallery tenant (`e2e/README.md`).
- Provides: for TFX1S07 and TFX1S08, in your report, per test: a line that is exactly
  `Reproduced crm81: yes` or `Reproduced crm81: no`, and one that is exactly `Reproduced 88: yes`
  or `Reproduced 88: no`; a table `| Test | Condition | Command | Runs | Failures | Message |` with
  every condition you ran (and a line pointing at TFX1S01's ~61 runs of :88); per test one sentence
  on the cause and the repair, or, for a test not reproduced, one line that names it
  (`e2e/crm.spec.ts:81` or `e2e/blocks-board.spec.ts:88`) with the words
  `not reproduced, not verified` and the leads that remain; and one line that is exactly
  `Generalises: yes` or `Generalises: no` (yes when a cause found is of a kind other browser tests
  can meet, such as a key sent before the drag listens; no when neither was reproduced).

## Done when

The browser runs take a while: start each in the background with its output in a file under
`.tmp/`, and wait for it. Before them: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0.
- The report has the table of conditions, within the bounds above, each with its proof summary line.
- 20 in a row under load, crm :81 first, in every ending:
  `node autobuild/steps/tfx1-proof.mjs proof crm81-b --runs 1 --load --assert playwright -- pnpm test:e2e e2e/crm.spec.ts -g "the deal moves on the board" --repeat-each 20`,
  then `node autobuild/steps/tfx1-proof.mjs proof b88-b --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "the keyboard lifts a card" --repeat-each 20`.
- A test not reproduced: its spec file unchanged against this step's base (every aid removed); both
  not reproduced: nothing changed or added under `e2e/`, `packages/`, `apps/` (the plan's checks).
  Reproduced: the reproducing condition passes on the repaired code, and a product repair has its
  unit test.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S01b && node autobuild/steps/tfx1-proof.mjs loosen TFX1S01b && node autobuild/steps/tfx1-proof.mjs kept TFX1S01b` exits 0.
- The `- TFX1S01b:` line(s) at the end of `docs/DECISIONS.md`, as above. The gate also runs the
  crm :81 proof, the :88 proof and the whole board file (`--repeat-each 20`) under load, and
  compares the tree with this step's base (the parent of the first commit `TFX1S01b: …`).

## For the reviewer

Per test. Check that the conditions tried follow the leads and the bounds and are not repeats of
TFX1S01's; for crm :81, that "not reproduced" (if claimed) really followed a bounded attempt.
Not reproduced: confirm nothing outside the report and the decision line changed, and run one of
the report's conditions yourself (at most 25 runs). Reproduced: put the old version back
(`git show HEAD:<file> > <file>`, after copying the repaired files to `.tmp/`), run the reproducing
condition and confirm it fails as the report says, restore, run that test's proof under a new name,
and judge the wait: a real event that comes after the sensor listens, or a delay in disguise?

## Out of scope

- The :68 test and `e2e/builder-page.spec.ts` (TFX1S01a); `e2e/blocks-actions.spec.ts:61` (track
  TK4's, even if it leaves the "No value" column); the vitest tests (TFX1S02 to TFX1S05).
- The other test of `e2e/crm.spec.ts` (the viewer's) beyond keeping it as it is.
- Any other browser test, even one that fails: name it in the report for the chain session.
