# Install 2: everything else

When: S11r is done and reviewed, `current` is null (`node autobuild/ab.mjs status`), before S12r is issued. `pause` right after S11r's review is applied.

Which form (run in the repository):

```bash
grep -cE "^  'packages/(db/migrations/tenant/4640_shared_screens.sql|server/src/share/store.ts)',$" packages/records/test/owner/callers.test.ts
```

| Install 1 was done | The line prints | Form |
| --- | --- | --- |
| yes | 2 | `F=with-S11m`, guard with install-1 |
| no | 2 (S11r's reviewer entered them) | `F=without-S11m`, guard without install-1 |
| no | 0 (S11r passed its own checks, the register is still red) | `F=with-S11m`, guard without install-1: S11m then runs next, before S12r. In `RUN.md` say that S11m is open |

```bash
cd /home/user/System_infra
D=/tmp/claude-0/s/103447646581/scratchpad/plan-draft-2
F=with-S11m                                        # or without-S11m
node autobuild/ab.mjs pause "TAS5: second part of the plan change"
git status --short                                 # must be empty but for autobuild/state.json
bash $D/guard.sh $D/install-2/$F $D/install-1      # leave the last word out when install 1 was not done
cp -r $D/install-2/$F/files/. .
node autobuild/ab.mjs validate                     # valid: 28 steps with S11m, 27 without
git add autobuild/plan.json autobuild/SPEC.md autobuild/RUN.md autobuild/PLAN_REVIEW.md autobuild/FINDINGS.md autobuild/steps
git commit -m "TAS5: S26 and S27, briefs corrected after races, paper and isolation were read"
node autobuild/ab.mjs replan                       # new_steps: TAS5S26, TAS5S27 (and TAS5S11m in the third row)
node autobuild/ab.mjs resume
node autobuild/ab.mjs next                         # when resume did not name a step already: S12r (third row: S11m)
```

When the guard names a file, do not copy that one:
- `FINDINGS.md`, `PLAN_REVIEW.md`: `cat $D/add/FINDINGS.add.md >> autobuild/FINDINGS.md` (the same for the other), after a look whether F-TAS5-7 to F-TAS5-11 are still free. If not, renumber them there and in the briefs S14r, S16r, S17r, S21, S27 and the spec.
- `RUN.md`: write the four changed lines by hand. A brief, `plan.json` or `SPEC.md`: `diff` it with the draft and carry the newer change over.
