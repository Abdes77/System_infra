import sys,subprocess,tempfile,os
def show(s,f): return subprocess.run(['git','show',f':{s}:{f}'],capture_output=True,text=True,check=True).stdout
for f in sys.argv[1:]:
    d=tempfile.mkdtemp(); P=[]
    for s in (2,1,3):
        t=show(s,f).replace('\n','\n\x01\n').replace(' ','\n')
        p=os.path.join(d,str(s)); open(p,'w').write(t); P.append(p)
    r=subprocess.run(['git','merge-file','-p','--diff3',*P],capture_output=True,text=True)
    print(f,'conflicts',r.returncode)
    out=r.stdout
    if r.returncode>0:
        i=out.find('<<<<<<<')
        while i>=0:
            j=out.find('>>>>>>>',i); print(out[i:j+40].replace('\n',' ')[:1500]); print('--'); i=out.find('<<<<<<<',j)
        open(os.path.join(d,'out'),'w').write(out); print(d); continue
    # undo
    out=out.replace('\n\x01\n','\x02').replace('\n',' ').replace('\x02','\n')
    open(f,'w').write(out)
