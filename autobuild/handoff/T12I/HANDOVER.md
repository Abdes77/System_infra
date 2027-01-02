**Read autobuild/handoff/T12I/STANDSTILL.md first: M1 is done, the rest waits for T12H.**

# T12I: how the building starts

The plan is `autobuild/plan.json`, the design `docs/design/part-12-t12i.md`, what every step keeps to `COMMON.md`, what must be read again `CONDITIONS.md`, the tables `INVENTORY.md`, the questions for the owner `QUESTIONS.md`.

1. Merge main into this branch. `autobuild/plan.json`, `SPEC.md` and `PLAN_REVIEW.md`: keep this branch's. Delete `autobuild/state.json` once (it is another track's run, and `init` would go on with it), put your own session into `commit_trailer`, then `node autobuild/ab.mjs validate` and `init`.
2. If `autobuild/ab.mjs` of main has no short gate yet: `git cherry-pick 59ac544988`, between two steps.
3. M1 (S01, S02, S03, S03b) needs nothing of T12H and nothing of an open branch. Started on 1 January on the chain session's word. S03 and S03b were built and reviewed on a second machine (branch claude/final-build-t12i-f-2, from a970937464) and came in by a merge; T12IS03j looks at the joined tree, and its proof for the whole of M1 is GitHub's run on its closing commit (`github-check.sh --closed T12IS03j`, asked for by the gate of S04, orders 675, 1263, 1454). Between two steps the plan is changed like this: `pause` **before** the last gate of a step, so that nothing is issued; then merge, edit, `replan`, `resume`.
4. T12H in main: one reader goes through the first table of `CONDITIONS.md`, corrects the briefs and writes the line `Read after T12H landed: <date, commit>` at its end. S04, S05, S05b, S06, S07 and S12 ask for that line in their gate.
5. **The package tests are GitHub's** (board order 1574): a whole green run on exactly the commit that closes a step stands in their place. The local gate keeps the step's own checks, typecheck, lint, check and the test files that name what changed. After a step's review gate: push, let the draft pull request run, write `<run id> <commit>` into `github-<step>.txt`; the next step may be built meanwhile, and its gate asks for the run (`github-check.sh --closed <step before>`). Runs of the lane go first: if one waits for machines, cancel ours. A red is looked at; a known chance red: that job once more. After S14 the run on the head that lands is the proof. `verify-run.sh` stays for a day without GitHub.
6. Before the merge: one Fable review of the whole track (isolation and permissions), a row in `autobuild/FABLE_OWED.md` until then. The step reviews are Opus.
7. Numbers: platform 1240, tenant 1240 to 1243 from the track's range. Granted on 1 January: platform 6006 for S12, tenant 6006 for S07.

## One machine, two machines

Hours are working hours of the sessions, from what steps of T12H, TWS1, TWS8 and TPREP1 took (median 2.6 to 4.4 hours from issue to closed gate), without the whole runs, which GitHub makes beside the next step (orders 1263, 1574).

| Step | Hours | Two machines: where |
| --- | ---: | --- |
| S01 hashes | 2.5 | A |
| S02 list of places | 2.5 | B, beside S01 |
| S03 emptying a record | 4 | A, after both |
| S03b reading and finding around it | 2 | A |
| S04 the chain | 4 | A |
| S12 retention | 3 | B, beside S04 |
| S05 the list of redactions | 4.5 | A |
| S05b a restore brings nobody back | 5 | A |
| S06 two operations | 4.5 | A |
| S07 places | 4.5 | B, beside S06 |
| S08 erasing a record: the first change | 3.5 | A |
| S08b the rest of it | 3.5 | A |
| S09 copies | 3.5 | A |
| S10 a member | 4 | B, beside S09 |
| S11 the export | 3.5 | A, beside S10 |
| S13 attacked as a whole | 5 | A |
| S14 acceptance | 2.5 | A |
| Whole runs | 0 | GitHub, beside the next step |

One machine: about 62 hours, of which 12 before T12H (M1). Two machines: about 46 hours, of which 10 before T12H. A third brings nothing: S04, S05, S05b, S08, S08b and S13 stand one behind the other.

Side by side they write different files, but for lists to which each adds lines (TENANT_TABLES, PERSON_TABLES, export-columns.ts, DB/index.ts, DB/platform-api.ts, isolation-inputs/platform-api.ts, jobs/index.ts, catalogs, client-role.extras.json, tenancy.md section 3, DECISIONS.md). S09, S10 and S11 share three files, split like this: the contract and `S/procedures/privacy.ts` are added to by S10 and S11, each its own procedures at the end; `complete.test.ts` gets one block from each. The second machine works on `claude/final-build-t12i-f-b`, never touches `plan.json` or `state.json` here, and its reviewed head is merged before the step that needs it.
