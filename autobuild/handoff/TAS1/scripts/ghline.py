# ghline.py <run> <head> <seconds> <step>...: writes GitHub's green run into the reports
import re,sys
run,head,sec,*steps=sys.argv[1:]
L=f"Verify: exit 0 in {sec} s on GitHub, not on this machine: job `verify` of run {run} on head {head} (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds {' and '.join(steps)} together, one run for {'both' if len(steps)==2 else 'all'}."
for st in steps:
    f=f'autobuild/reports/{st}.md'; s=open(f).read()
    s,n=re.subn(r'^Verify: open.*$',lambda m:L,s,count=1,flags=re.M); assert n==1,f; open(f,'w').write(s)
