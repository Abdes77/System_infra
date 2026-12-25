# Review of TAB4S05a

One problem found and repaired. No frozen contract file and no path the builder was barred from was changed, by the step or by this review.

## Problem

1. **Serious, correctness: a kind whose first subject stays broken lost its turn for good** (`packages/server-admin/src/experiments/propose/choose.ts`, `chooseSubjects`). A subject with nothing in use, or whose `current` or `facts` failed, gave its place to the next *kind*. It leaves no row, so it stayed "never asked" and came first in its kind again the next time, and the turn was given away again. With one place (a tenant's question of the week, TAB4S05b) and two kinds, the kind with the broken subject was never asked although its other subjects were fine; with five places the same happens once five other kinds have something to ask.
   - Shown on the builder's code: four weeks with `most` 1 chose `b1, b2, b3, b4`; now `a2, b1, a3, b2`.
   - Changed: the next subject of the same kind takes the place (`nextOf`, line 165); only a kind with none left gives up its turn.
   - Test: `choose.test.ts`, "keeps the turn of a kind whose first subject is never able to be asked about". Red before, green after.
   - The expected order in "passes by what throws, is silent or has nothing in use, and takes the next" changed from `d1, c2, d2, c3, d3` to `c2, d1, c3, d2, d3`: it had written the fault down. It still asks for the same five subjects and the same reports.
   - `docs/DECISIONS.md` has one line for it, because the brief's "the next takes its place" can be read both ways. The sentence under "Settled details" of the builder's report ("a subject passed by leaves its place to the next entry of that list") no longer holds.

## The questions of the brief

- **Is a border off by one? No.** `within` (`choose.ts:50`) is `now - at < ms`, so at exactly 24 hours, 7 × 24 and 30 × 24 it may. The tests stand one minute before, at and one minute after each border.
- **Can a subject be asked that rests? No.** `mayAsk` (`choose.ts:68`) looks at the test that went back and at every question of the subject, whatever its state. Rows with `amount_used` or `not_asked` count for nothing, `unavailable` for 24 hours only.
- **Can a proposal never be entered because of itself? No.** `mayEnter` (`choose.ts:85`) leaves its own id out of `unanswered` and looks at no rest after a question or after `too_few`.

## Also checked

- `chooseToday`: no query without a kind that has `propose`; the slot is claimed before anything is read; `due` rows count towards the five; two calls at one moment choose once.
- Kinds of the other home and of family `automation` are left out. Names are counted in characters as the database counts them.
- Reports hold the kind and a code only: `reportFailure` passes neither the message of an error nor a subject on.
- `factsOf` hands the tenant of `home.read` to `experiment_off`, null for the platform.
- The new export `unstorableText` has its line in the index and in the exact list. No second copy of existing code, no stub.

## Left as it is, for later steps

- TAB4S05b, TAB4S05d: each subject whose `current` or `facts` is silent costs 5 s, and there is no limit over all of them. A kind whose source is down holds up the choice by 5 s for each of its subjects, now before the other kinds get their turn. The time limit of a pass has to be kept by the runner.
- A kind's last question is read from the subjects it lists now, as the brief says. A kind whose `subjects` leaves out what was asked lately would always look "never asked" and come first.

## Commands run after the repair

- `node autobuild/steps/tab4-checks.mjs tests --count '12:packages/server-admin/test/experiments/propose/choose.test.ts' packages/server-admin/test/experiments packages/server/test/experiments/kinds.test.ts`: 438 tests passed, with every story, attack and count asked for.
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '30 days of rest after a proposal that was too few'`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `tab4-checks.mjs verified TAB4S05a` names the two changed code files as "changed by the review, covered by the next full run"; `report TAB4S05a`: 4 report lines found.
- Not run: the full `pnpm verify`, as `TAB4-common.md` ("For every reviewer") says. The builder's full run was before this repair.
