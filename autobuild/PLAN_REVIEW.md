# Notes on the plan of track TIMPVW (30 December 2026)

Three critics read the first plan (architecture, steps, cost). Their findings are worked in; what was decided otherwise stands at the end.
Round 2, the last, brought ten more: the rows counted before a page is written, `confirm` at the end of a run, notices that keep their name, a new sign-in with and without an account id, the count of lists, a commit whose answer is lost, and test numbers a little under the sum of the titles asked for.

## Duties of the track session

`G` is `node autobuild/steps/timpvw-gate.mjs`.

1. **A step** is built, reviewed and committed by `ab.mjs`, with `static` and its own tests as gate. No builder and no reviewer starts `pnpm verify`.
2. **A group** of reviewed steps has **one** whole run, on the last commit, with nothing of the product uncommitted: `setsid nohup G whole <group> > /dev/null 2>&1 &`, then wait for the
   last line `exit <n>` of `/tmp/timpvw-<group>-verify.log` (52 to 70 minutes here). **Start no step of the next group before `G green <group>` ends well.** Its first gate check asks for the same
   log: there, not empty, `exit 0`, and of exactly the product code that stood before the step (everything but `docs/` and `autobuild/`).
   Steps share a run only when no code file is changed by two of them (the chain session, 30 December 2026: order 159 read strictly). S05c changes `connected.ts`, which S05 made, so S05c goes with S04.
   Before D and before G look at the files of their steps, and split the group when two overlap.
3. **A red run**: a fresh builder (opus) gets the failing part, the briefs concerned and their reports; its repair is reviewed (opus, high) and committed as `TIMPVW repair: …`, never with a step's id in front
   (the gate finds the first commit of a step by its subject); then the whole run again.

   | Group | Steps | Asked for by |
   | --- | --- | --- |
   | A | S01 (its run stands: de801fec1, exit 0) | - |
   | B | S02, S03, S05 and the merge of main 44b7b2e62c | S05c |
   | C | S05c, S04, S04a | S05a |
   | D | S05a, S05b, S05d (a connected address book brings no less than the file) | S07 |
   | F | S07 | you, by `G green F`, before the pause |
   | M | the merge of `main` after the pause | S06 |
   | G | S06, S06a, S06b, S06c | S08 (documents only, so the same run stands at the end; `G green G` once more after its commit) |
4. **Side by side**, only when it saves time: S02, S03 and S05 after S01 (S05c when S05 is reviewed); S04a and S05a after S04. Each in a worktree of its own from the same commit; all tests go through the
   gate's lock, so two never overlap. Bring them in one after another in the order of the plan: `next`, the step's patch with `git apply --3way` (they share `docs/DECISIONS.md` alone), its gate, its review, then the next one.
   `connected/state.ts` is frozen for all of them: a missing member comes back as BLOCKED, is added by you with a review, and the others are brought up to it. One after another in the order of the plan always works too.
5. **S05b**: read `Plan changes needed:` in its report before `next`.
6. **S07's review** is started by the chain session with an agent that has not seen the work (opus, high).
7. **The pause** after S07: `G green F`, then `node autobuild/ab.mjs pause "S06 needs TIMPS, the screens TIMPSC, in main"`. When both are in `main`: merge `main` by the SPEC's table "Shared with other tracks",
   compare S06 with TIMPS's contract of preview, load and report (stable at f8d3c62224 of claude/final-build-timps: tables by key; `load.start` refuses with CONFLICT and three lists under `missing`),
   compare the briefs S06a to S06c with TIMPSC's merged code (names in the code win), `G whole M`, `G green M`, `resume`.
8. **After S07** every change of product code, the merge included, gets an independent review that covers the difference since S07's last commit. S06 to S06c have it as their own review; tell the reviewer that commit.
   Before S08 write the row `| TIMPVW | <last step that changed code> | second look at what changed after S07 (review done on Opus) | <S07's commit>..<last commit> |` into `autobuild/FABLE_OWED.md`. S08's gate
   (`reviewed`) looks for a row that reaches what stands then. `guard.ts`, `claim.ts`, `projects.ts` and `reader.ts` are not S06's to change: a defect there opens S07 again.
9. No agent of this track runs on Fable, retries included; `plan.json` has no such model to climb to. A sonnet step (S05c, S05a) that fails once is built again on opus.

## Decided otherwise than a finding asked

- **C4** wanted Pipedrive's profile in S05 as the example, **C3** no list and profile by the same agent. Both hold only when S05 writes the four lists and no profile: all four profiles are S05c's, on sonnet at high, not medium. The lists say what the example would have shown.
- **B4b, C12, C13** speak of a run shared before the reviews and of `Whole run:` lines; with one run after the reviews both are gone.

- **Round 2, a new sign-in without an account id**: not only the object under way starts again but the whole run, and no marks are kept for such an account: objects finished before could be another person's.

## Answers to the warnings of `ab.mjs validate`

- Ten steps protect files that do not exist now (`connected/*.ts`, `test/intake/connected/{expected,expected.ts,expected.test.ts,wired.test.ts,kit.ts}`, `template-profiles.ts`): steps before them make them, and they are right there.

## Taken over by chain E (31 December 2026)

- **`green B` is no longer a check of S05c.** Group B's log lay in `/tmp` of chain D's container and is gone with it. The check did its work there: S05c's build gate ran it first and passed it
  (its first attempt failed on a later check, the report), and the hand-over names the run: 787bf7dead, exit 0, 172,488 passed. Only the review gate would have asked for the file again. Nothing was
  written in its place; S05c itself is in group C's whole run, which stays the start condition of S04a.
- **Left out, order 984 point 1** (live connections to eight platforms paused by the owner): the step "names in the place of ids" (only Pipedrive has pipelines) and the halves of S05d for Pipedrive and Jobber.
  Their briefs are kept: `autobuild/steps/PAUSED-names-for-ids.md`, `autobuild/steps/PAUSED-further-addresses-pipedrive-jobber.md`; S08 names both in `docs/HUMAN_TODO.md` as work before the pause ends.
  The other steps are the general path: Pipedrive and the rest stand in them as stand-ins that show what a source can do (lists, users, files, restarts), every key off.
- **Whole runs after every third step** (the owner, board order 1263; 1214 b: steps of one track that stand on each other may share a run, each with its own review and checks). It replaces the rule in
  duty 2 that two steps of a group change no common code file, and the old groups C, D and E. Every group still has its green whole run before the next group begins, and a red in it belongs to all its steps.
- **The first whole run of C**, on 08b0633ad7 (S05c, S04, the merge of main 2efc83bb8f), 1 January 2027: **exit 1**, 175,970 passed, 1 failed: `packages/server/test/billing/webhooks.test.ts`, "a read at
  Stripe that fails". Not of this track; finding TIMPVW-F1 has its cause. The log is kept as `/tmp/timpvw-C-verify.red1.log`. C stays open until a whole run on S04a's reviewed commit ends with exit 0.
