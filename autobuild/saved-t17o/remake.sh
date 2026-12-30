#!/bin/bash
# Remakes the stack on the clone's gap commit; the outdated half sentence in T17OS14's line goes with it.
set -e; cd /home/user/t17o-s03; [ -z "$(git status --porcelain)" ]; git checkout -q t17o-stack
OLD=$(git rev-parse HEAD); git branch -f t17o-stack-2 $OLD; git fetch -q /home/user/t17o-gate claude/final-build-t17o; B=$(git rev-parse FETCH_HEAD)
cat > .tmp-edit.py <<'P'
import subprocess
if subprocess.run(['git','log','-1','--format=%s'],capture_output=True,text=True).stdout.startswith('T17OS14: '):
    p='docs/DECISIONS.md'; s=open(p).read(); o='and `runJobsUntilIdle` would run them all and come near its limit of passes.'
    assert s.count(o)==1; open(p,'w').write(s.replace(o,'and `runJobsUntilIdle` would run them all.'))
    subprocess.run(['git','commit','-q','--amend','--no-edit','--',p],check=True)
P
mv .tmp-edit.py /tmp/claude-0/s/043233748032/scratchpad/edit14.py
git rebase -q --onto $B 5448e51f49 t17o-stack --exec "python3 /tmp/claude-0/s/043233748032/scratchpad/edit14.py"
echo "old tip against new, without autobuild:"; git diff --stat $OLD HEAD -- . ':(exclude)autobuild' | cat
git range-diff --no-color -s 5448e51f49..$OLD $B..HEAD | cut -c1-120; git log --format='%H %s' $B..HEAD | cat
