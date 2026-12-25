#!/usr/bin/env python3
"""Files only one side changed equal that side in the result. usage: proof2.py <ours> <theirs> <result tree-ish> (in the worktree)"""
import subprocess, sys
g=lambda *a: subprocess.run(['git',*a],capture_output=True,text=True,check=True).stdout
o,t,r=sys.argv[1:4]; b=g('merge-base',o,t).strip()
tree=lambda x:{l.split('\t')[1]:l.split('\t')[0].split()[2] for l in g('ls-tree','-r',x).split('\n') if l}
B,O,T,R=map(tree,(b,o,t,r)); n=[0,0,0]; bad=[]
for f in sorted(set(B)|set(O)|set(T)|set(R)):
    x,y,z,w=(d.get(f) for d in (B,O,T,R))
    if y==z: want=y; n[0]+=1
    elif x==y: want=z; n[1]+=1
    elif x==z: want=y; n[2]+=1
    else: continue
    if w!=want: bad.append(f)
print('same on both',n[0],'| only theirs',n[1],'| only ours',n[2],'| differ:',len(bad)); print('\n'.join(bad))
