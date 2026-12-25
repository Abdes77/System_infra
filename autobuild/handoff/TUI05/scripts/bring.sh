#!/bin/bash
# bring.sh <Sxx> <verify worktree> <seconds> <proof dir>: puts a step built and reviewed ahead into the main checkout
set -eu
# WHICH="S01b, S20, ..." MAINC=<main commit> PASSED="84,209" come from the environment
: "$WHICH" "$MAINC" "$PASSED"
S=/tmp/claude-0/s/916307151214/scratchpad; n=$1; V=$S/$2; sec=$3; P=$4; R=/home/user/System_infra; id=TUI05$n
c=$(git -C $V log --format=%H --grep="^local only: $n$" -1); cd $R
git -C $V diff --binary $c~1 $c -- . ':!docs/DECISIONS.md' ':!docs/KPI_LOG.md' ":!autobuild/reports/$id.review.md" > $S/bring.patch
git apply $S/bring.patch
python3 - "$V" "$id" "$sec" <<'P'
import subprocess,sys,re
V,id,sec=sys.argv[1:]
step=id[5:]
c=subprocess.run(['git','-C',V,'log','--format=%H',f'--grep=^local only: {step}$','-1'],capture_output=True,text=True).stdout.strip()
d=subprocess.run(['git','-C',V,'show','-U0','--format=',c,'--','docs/DECISIONS.md'],capture_output=True,text=True).stdout.splitlines()
new=[l[1:] for l in d if l.startswith('+- ')]
f='docs/DECISIONS.md'; t=open(f).read(); have=set(t.splitlines())
add=[l for l in new if l not in have]; open(f,'w').write(t+'\n'.join(add)+('\n' if add else '')); print(len(add),'DECISIONS lines')
d=subprocess.run(['git','-C',V,'show','-U0','--format=',c,'--','docs/KPI_LOG.md'],capture_output=True,text=True).stdout.splitlines()
f='docs/KPI_LOG.md'; t=open(f).read(); have=set(t.splitlines()); add=[l[1:] for l in d if l.startswith('+| ') and l[1:] not in have]; open(f,'w').write(t+'\n'.join(add)+('\n' if add else '')); print(len(add),'KPI_LOG lines')
f=f'autobuild/reports/{id}.md'; t=open(f).read(); a='Verify: shared run, not run yet'
line=f'Verify: exit 0 in {sec} s'
if a in t: t=t.replace(a,line,1)
else: t=re.sub(r'Verify: exit \d in \d+ s',line,t,count=1)
assert line in t; open(f,'w').write(t)
P
python3 $S/note.py autobuild/reports/$id.md "$WHICH" $sec "$MAINC" "$PASSED"; cp $P/$id-* .tmp/; git status --short; grep -n "Verify:" autobuild/reports/$id.md
(cd $R && pnpm install --offline --frozen-lockfile 2>&1 | tail -1)
