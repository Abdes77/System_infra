import subprocess,sys,os,collections
main,base,ours=sys.argv[1:4]
def g(*a): return subprocess.run(['git',*a],capture_output=True,text=True).stdout
def show(r,f): return g('show',f'{r}:{f}').split('\n')
fs=set(g('diff','--name-only',base,main).split())&set(g('diff','--name-only',base,ours).split())
C=collections.Counter
for f in sorted(fs):
    if not os.path.exists(f):
        print('GONE',f); continue
    try: r=C(open(f).read().split('\n'))
    except UnicodeDecodeError: continue
    b=C(show(base,f))
    for n,s in(('main',main),('ours',ours)):
        x=C(show(s,f)); miss=[l for l in x if x[l]>b[l] and r[l]<x[l] and l.strip(' {}();,)*/]')]
        if miss and not (n=='ours' and f.startswith(('autobuild/','docs/plan'))): print(f'{f}: {n} lost {len(miss)}'); [print('    ',l.strip()[:170]) for l in miss[:12]]
