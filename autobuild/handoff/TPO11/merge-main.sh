#!/bin/bash
# usage: merge2.sh <main commit>; in a clean tree that holds TPO9's merge. Leaves the merge staged, not committed.
set -euo pipefail
M=$1
git -c merge.directoryRenames=false merge --no-ff --no-commit "$M" >/dev/null 2>&1 || true
git rev-parse -q --verify MERGE_HEAD >/dev/null
left=$(git diff --name-only --diff-filter=U | grep -vxE 'docs/DECISIONS.md|pnpm-workspace.yaml|pnpm-lock.yaml' || true)
[ -z "$left" ] || { echo "more conflicts than known: $left"; exit 1; }
# four test files held from the keeper's repairs: main's side wins now
# chain F's repairs 15 are held too: when main holds 9655fb810, compare those files with main by hand
git checkout "$M" -- packages/server/test/inbox/ai/kpi.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/records/test/rollup/store-answer.test.ts packages/records/test/owner/stored-totals.test.ts
M=$M python3 - <<'P'
import re,subprocess,os,collections
M=os.environ['M']
show=lambda r,f: subprocess.check_output(['git','show',f'{r}:{f}'],text=True)
for f in ('docs/DECISIONS.md','pnpm-workspace.yaml'):
    s=open(f).read()
    # both sides of a conflict, main's first
    s=re.sub(r'<<<<<<< [^\n]*\n(.*?)(?:\|\|\|\|\|\|\| [^\n]*\n.*?)?=======\n(.*?)>>>>>>> [^\n]*\n',lambda m:m[2]+m[1],s,flags=re.S)
    open(f,'w').write(s)
    have=collections.Counter(l for l in s.split('\n') if l.strip())
    for r in ('HEAD',M):
        want=collections.Counter(l for l in show(r,f).split('\n') if l.strip())
        lost=[l for l in want if l not in have]
        print(f,r[:9],'lines not in the result:',len(lost)); [print('   ',l[:150]) for l in lost[:10]]
    dup=[l for l,n in have.items() if n>1 and n>max(collections.Counter(show('HEAD',f).split('\n'))[l],collections.Counter(show(M,f).split('\n'))[l]) and len(l)>30]
    print(f,'doubled:',len(dup)); [print('   ',l[:150]) for l in dup[:10]]
P
git add docs/DECISIONS.md pnpm-workspace.yaml
echo "unmerged:"; git diff --name-only --diff-filter=U
echo "differs from main outside autobuild and TPO9/TPO11:"; git diff --cached --stat "$M" -- . ':!autobuild' ':!packages/posts' ':!packages/posts-wire-linkedin' ':!packages/linkedin-restli' ':!docs/research' | cat
echo "deleted against main:"; git diff --cached --name-only --diff-filter=D "$M" -- . | cat
