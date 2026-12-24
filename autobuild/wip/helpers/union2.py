import re,sys,subprocess
T='origin/claude/final-build-t15d'
for f in sys.argv[1:]:
    s=open(f).read()
    show=lambda r:subprocess.run(['git','show',f'{r}:{f}'],capture_output=True,text=True,check=True).stdout
    th=show(T); ou=show('HEAD'); drop=[0]
    tl=set(th.split('\n'))
    def units(t): return re.split(r'(\n\s*\n)',t)
    def r(m):
        a,b=m.group(1),m.group(2)
        # drop from ours what theirs holds anywhere: whole runs of >=1 long line, else whole paragraphs
        out=[]
        for para in re.split(r'(?<=\n)\n',a):
            ls=para.split('\n')
            real=[l for l in ls if l.strip()]
            if real and all(l in tl for l in real): drop[0]+=len(real); continue
            keep=[l for l in ls if not (len(l)>80 and re.match(r'[-|] ?',l) and l in tl)]
            drop[0]+=len(ls)-len(keep); out.append('\n'.join(keep))
        a='\n'.join(out)
        if a and not a.endswith('\n'): a+='\n'
        return a+('\n' if a and b.startswith('#') and not a.endswith('\n\n') else '')+b
    s=re.sub(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',r,s,flags=re.S)
    open(f,'w').write(s)
    long=lambda t:{}
    from collections import Counter
    c,ct,co=(Counter(l for l in t.split('\n') if len(l)>60) for t in (s,th,ou))
    dbl=[l for l in c if c[l]>max(ct[l],co[l])]
    miss=[l for l in set(ct)|set(co) if l not in c]
    print(f,'dropped',drop[0],'doubled',len(dbl),'missing',len(miss))
    for l in dbl[:4]: print('  D',l[:110])
    for l in miss[:12]: print('  M','ours' if l in co else 'theirs',l[:130])
