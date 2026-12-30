# TUP3, hand-over (own pages, part 47)

Written 30 December 2026, 20:20 UTC, for whoever goes on from a copy of `claude/final-build-tup3`. Chain C's account rests until Tuesday 5 January 21:00 UTC; board order 1206 releases the track to chains E and F. This session pushes nothing after 20:50 UTC.

Read: `autobuild/SPEC.md`, `autobuild/PLAN_REVIEW.md` (the rulings behind the plan), the brief of the open step. `autobuild/state.json` says which steps are closed.

## Where it stands: 2 of 8 steps closed, the third is written but not proved
| Step | State | What proves it |
| --- | --- | --- |
| S01 placing, menu lines of `RuntimeShell.tsx` | closed | gate green, review without changes; inside S02's whole run |
| S02 table 4730, part `pages`, removal, export default | closed | whole `pnpm verify` exit 0 in 5,456 s on the tree of commit fba1fe86dd (covers S01 and S02) |
| S02's review | closed | gate green (named tests, typecheck, lint, check). It changed `packages/server-admin/src/lifecycle/export.ts` AFTER that whole run: no whole run has read this change yet, S03's must |
| S03 create, update, remove, list, the assistant's card | OPEN | code and tests are in `autobuild/handoff/TUP3/open-step.patch`; no gate, no review, no finished whole run |
| S04 to S08 | not begun | |

No draft pull request exists. `main` has not been merged since 44b7b2e62c.

## Step S03: what is known to be red
The whole run begun at 19:52 UTC was still going when this was written. One test was red in it: `packages/server/test/api-keys/access.test.ts`, "no private handler of scope tenant answers a key's context".
- What the test does: it calls every private tenant procedure with the context of an API key and expects one exact refusal message, with a short list of named exceptions (`changes.since` is one, "its own check").
- Probable cause, read from the code and NOT proved: the four `personal.pages.*` handlers begin with `personalCaller`, which refuses a key by itself with `FORBIDDEN`, so the message is another one. The key gets no answer either way.
- Way out: run that one file and read the difference. If it is only the message, add the four names with their exact refusal and the reason, as `changes.since` has, and nothing broader; the file joins S03's "Owns" and the reviewer judges it. If a key is ANSWERED, it is a hole: repair the handler, never the test. S04's `personal.pages.get` needs the same line.

`S03-report-draft.md` beside this file, when it is there, is the builder's own account (deviations, planted faults, still to do). It is no report of the step.

## The exact next commands
1. Claim on the board, then make the copy: `git fetch origin`, `git checkout -b claude/final-build-tup3-<chain> origin/claude/final-build-tup3`, `git fetch --unshallow origin main`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`.
2. Set `"branch"` in `autobuild/plan.json` to the copy's name, commit, push.
3. `node autobuild/ab.mjs takeover --lean`, `node autobuild/ab.mjs start`: it prints the build of TUP3S03. **Only now** `git apply autobuild/handoff/TUP3/open-step.patch` and delete the patch file. In the other order `takeover` commits the unfinished work as if it were closed.
4. Start S03's builder with the printed prompt. Its first look goes to this file and to the draft: finish, not begin again. Then `autobuild/ORCHESTRATOR.md`, "The loop".
5. Make your own hourly check-in and record it with `ab.mjs watchdog <id>`. The check-in of this session is switched off.

## What the orchestrator owes
- Before S05: look whether TUP1 is in `main`. If so correct S05's brief: `applyPersonalNav` draws the menu, `withOwnPages` is not called for it, own entries go to `/my/<id>`, a hidden page stays hidden.
- S05 must hand each own page over once: `withOwnPages` does not drop doubles (S01's review).
- Before S06's last gate: `ab.mjs pause "<reason>"`, then the gate, merge `origin/main`, add to S08's brief "bring the archive paragraphs of `docs/ARCHITECTURE.md` up to date" (S02's review), `replan`, `resume`. Order 1199: merge `main` only between two steps, unless `ab.mjs` is the repaired one (order 1207 names the commit).
- A sonnet step that fails once goes to opus, high (`plan.json`, `replan`).
- Whole runs: S03 its own, S06 for S04 to S06, S08 for S07 and S08. S08's may be GitHub's run on ONE draft pull request opened on S07's reviewed head ("draft, not for the lane").

## Owed and unproven
- **The final permissions review** (`docs/REQUIREMENTS.md` section 12): S07's review, an agent that has not seen the work, over the whole range from 44b7b2e62c. Before it starts, one message to your chain session. Fable at high where the account has room, else Opus at high with its line in `autobuild/FABLE_OWED.md`. Without it nothing merges.
- Not run at all: `pnpm test:e2e`, K1, K2, KUP10, K4, K6, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`.

## The question that waits for the owner (board order 1200, C47-7 in `docs/OPEN_QUESTIONS.md`)
Are the pages people made for themselves in a company's full download? Default built: no; the archive names the table among what it leaves out. Nothing waits for the answer. A yes takes back the named entry in the export and its test.

## Deploy, so far
One additive tenant migration, `4730_personal_pages.sql`. No variable, no start-up check. The feature key `personal.pages` starts off.

## The run of 19:52 UTC, read by a script at 20:43 UTC

Not ended: stopped here because nothing may be pushed after 20:50. It proves nothing as a whole; these tests were red in it so far:

```
     × is answered by the parser of a listing, 1,000 from 19000 919ms
     × no private handler of scope tenant answers a key’s context 41ms
```
