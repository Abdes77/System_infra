# Install 1: TAS5S11m only

When: S11r's agent has ended and its gate has put S11r into phase `rescue`. A BLOCKED report does that at once; else after the fourth failed attempt. Check with `node autobuild/ab.mjs status`. Never edit `state.json`.
If S11r passed its gate instead, skip this folder and go to install 2.

```bash
cd /home/user/System_infra
D=/tmp/claude-0/s/103447646581/scratchpad/plan-draft-2
bash $D/guard.sh $D/install-1                      # must say "safe to copy"
node $D/install-1/move-decisions.mjs               # must end with "docs/DECISIONS.md is as in HEAD"
cp -r $D/install-1/files/. .
node autobuild/ab.mjs validate                     # "result": "valid", 26 steps
git add autobuild/plan.json autobuild/steps/TAS5S11m.md autobuild/steps/TAS5S11r.md autobuild/failed/TAS5S11r.decisions.txt
git commit -m "TAS5: S11m completes the register of owner columns before S11r" -- autobuild/plan.json autobuild/steps/TAS5S11m.md autobuild/steps/TAS5S11r.md autobuild/failed/TAS5S11r.decisions.txt
                                                   # with the session's two attribution lines at the end of the message
node autobuild/ab.mjs replan                       # "partial_work": "autobuild/failed/TAS5S11r.patch", "new_steps": ["TAS5S11m"]; its "next" is S11m, issued already
node tools/checks/frozen.mjs && git status --short # frozen passes, only autobuild/state.json is changed (S11m issued)
```

- `git commit ... -- <paths>` takes these four files only; S11r's work stays in the tree until `replan` parks it.
- S11m counts as a part of S11r's rescue: a rescue child has its attempts, but no rescue of its own, and S11r has used up its one rescue. That cannot be avoided; it is why S26 and S27 are not in this install.
