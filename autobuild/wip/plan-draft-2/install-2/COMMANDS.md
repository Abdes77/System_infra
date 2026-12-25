# Install 2: everything else

When: install 1 was done, S11r is done and reviewed after it, `current` is null (`node autobuild/ab.mjs status`), before S12r is issued. `pause` right after S11r's review is applied.
Without install 1 do not copy: the floors here count tests that only the new brief of S11r asks for, and the plan holds S11m.

```bash
cd /home/user/System_infra
D=/tmp/claude-0/s/103447646581/scratchpad/plan-draft-2    # or the pushed copy under autobuild/wip
node autobuild/ab.mjs pause "TAS5: second part of the plan change"
git status --short                                 # must be empty but for autobuild/state.json
bash $D/guard.sh $D/install-2 $D/install-1         # must say "safe to copy"
cp -r $D/install-2/files/. .
node autobuild/ab.mjs validate                     # valid: 29 steps
git add autobuild/plan.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/FINDINGS.md autobuild/steps
git commit -m "TAS5: S26, S27 and S28, briefs corrected after races, paper, isolation and the screens were read"
node autobuild/ab.mjs replan                       # new_steps: TAS5S26, TAS5S27, TAS5S28
node autobuild/ab.mjs resume
node autobuild/ab.mjs next                         # when resume did not name a step already: S12r
```

`autobuild/RUN.md` is not in the files, because the session writes it itself. Say there: 13 of 29 steps done (S11m and S11r with them); order S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S28, S20, S25, S14r, S16r, S17r; findings F-TAS5-1 to F-TAS5-13.

When the guard names a file, do not copy that one:
- `FINDINGS.md`, `PLAN_REVIEW.md`: `cat $D/add/FINDINGS.add.md >> autobuild/FINDINGS.md` (the same for the other), after a look whether F-TAS5-7 to F-TAS5-13 are still free. If not, renumber them there and in the briefs S14r, S16r, S17r, S18, S19, S21, S27, S28 and the spec.
- A brief, `plan.json` or `SPEC.md`: `diff` it with the draft and carry the newer change over.
