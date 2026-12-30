# both.py <file> <first: ours|theirs>: keeps both sides of every conflict
import re,sys
f,first=sys.argv[1:]; s=open(f).read()
def fn(m):
    a,b=m[1],m[2]; x,y=(a,b) if first=='ours' else (b,a)
    if y.lstrip('\n').startswith('## '): return x.rstrip('\n')+'\n\n'+y.lstrip('\n')
    return x+y
s,n=re.subn(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',fn,s,flags=re.S); assert n and '<<<<<<<' not in s,f; open(f,'w').write(s); print(f,n)
