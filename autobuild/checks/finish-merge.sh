#!/bin/bash
# After `git merge --no-commit --no-ff origin/main`: settles the two lists, keeps ours, checks, commits, pushes, prepares the databases.
set -eu
cd /home/user/System_infra
python3 - <<'E'
import re
R=r"<<<<<<< HEAD\n(.*?)=======\n(.*?)>>>>>>> origin/main\n"
for p,sep in (('autobuild/FINDINGS.md',''),('docs/DECISIONS.md','\n')):
    s=open(p).read()
    s,n=re.subn(R,lambda m:m[2].rstrip('\n')+'\n'+sep+m[1],s,flags=re.S)
    assert '<<<<<<<' not in s and '>>>>>>>' not in s,p
    open(p,'w').write(s)
E
[ -z "$(git diff --name-only --diff-filter=U | grep -vE '^(autobuild/FINDINGS|docs/DECISIONS).md$')" ]
OURS="autobuild/plan.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/HANDOVER.md autobuild/checks autobuild/state.json"
git checkout HEAD -- $OURS $(git ls-tree -r --name-only HEAD autobuild/steps autobuild/reports | grep TAS12)
git checkout origin/main -- autobuild/archive
git add -A autobuild docs
echo "against main, not ours (only the two lists may stand here):"
git diff --cached --name-status origin/main | grep -vE "packages/intake-files|assistant/files|assistant-files|TAS12|autobuild/(checks/|plan|state|SPEC|PLAN_REVIEW|HANDOVER)" || true
echo "lines of main lost in the lists:"; git diff --cached origin/main -- autobuild/FINDINGS.md docs/DECISIONS.md | grep -c '^-[^-]' || true
echo "our lines:"; git grep --cached -c "^- TAS12" -- docs/DECISIONS.md autobuild/FINDINGS.md
git commit -qm "Merge main ($(git rev-parse --short=10 origin/main)) into TAS12 [skip ci]

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Mqro98c7eiTciyfvSs1cYu"
git push -q origin claude/final-build-tas12
pnpm install --frozen-lockfile 2>&1 | tail -1
(pnpm db:setup; pnpm db:migrate; pnpm db:migrate --target test) 2>&1 | grep -E "ok|fail|applied (tenant|platform)/"
git status -sb
