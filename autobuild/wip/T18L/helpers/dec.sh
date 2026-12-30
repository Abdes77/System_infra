#!/bin/bash
git diff $1~1 $1 -- docs/DECISIONS.md | python3 -I -c '
import sys
s=open("docs/DECISIONS.md").read().rstrip("\n").split("\n")
for l in sys.stdin.read().split("\n"):
    if l.startswith("-- "):
        x=l[1:]
        s.remove(x) if x in s else print("missing:",x[:90])
    elif l.startswith("+- "):
        x=l[1:]
        if x not in s: s.append(x)
open("docs/DECISIONS.md","w").write("\n".join(s)+"\n")'
git diff $1~1 $1 -- tools/contract-frozen.json | python3 -I -c '
import sys
p="tools/contract-frozen.json";s=open(p).read();L=sys.stdin.read().split("\n")
a=[l[1:] for l in L if l.startswith("-  ")];b=[l[1:] for l in L if l.startswith("+  ")]
if len(a)!=len(b): print("frozen conflict: by hand")
for x,y in zip(a,b):
    if s.count(x)!=1: print("frozen conflict:",x[:80])
    s=s.replace(x,y)
open(p,"w").write(s)'
git add tools/contract-frozen.json
git add -A docs/DECISIONS.md
