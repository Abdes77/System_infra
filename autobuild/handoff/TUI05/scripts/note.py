import sys
f,which,sec,mainc,passed=sys.argv[1:]; t=open(f).read(); l=f'Verify: exit 0 in {sec} s'
n=f'\n\n*Orchestrator:* this is the shared full verify of {which} (board order 159), on the reviewed step and main {mainc}: {passed} tests passed. Every other run named in this report is the builder\'s own, before the review and that merge.'
if '*Orchestrator:* this is the shared' not in t: t=t.replace(l,l+n,1)
open(f,'w').write(t)
