import json,re
P='autobuild/plan.json'; raw=open(P).read(); d=json.loads(raw)
S=d['steps']; a=next(s for s in S if s['id']=='TADMS25a'); e=next(s for s in S if s['id']=='TADMS18e')
a['title']='[free since 25 December] TADMS18e: what a week and an account can cost; TADMS25a: invoices, what differs, and the alarm'
a['why']='Two small money steps of one package, built and reviewed one by one on Fable, closed as one with one full run (order 1031, point 2): the need of a week, and the one rule that finds money a platform charged and we did not count.'
a['covers']=e['covers']+a['covers']
a['checks'][0]['cmd']='node autobuild/steps/tadm-checks.mjs needs tadk tadh'
for c in a['checks']:
    if ' tests ' in c['cmd']: c['cmd']+=' packages/server/test/advertising/managed/deposit-need.test.ts'
S.remove(e)
for s in S: s['depends_on']=list(dict.fromkeys('TADMS25a' if x=='TADMS18e' else x for x in s['depends_on']))
ind=1 if raw.startswith('{\n "') else 2
out=json.dumps(d,indent=ind,ensure_ascii=False)
assert json.dumps(json.loads(raw),indent=ind,ensure_ascii=False).strip()==raw.strip(),'format'
open(P,'w').write(out+('\n' if raw.endswith('\n') else ''))
def sub(f,*prs):
    t=open(f).read()
    for o,n in prs:
        assert t.count(o)==1,(f,o,t.count(o)); t=t.replace(o,n)
    open(f,'w').write(t)
sub('autobuild/steps/TADMS25a.md',
('# TADMS25a · Invoices: what differs, and the alarm','# TADMS25a · Invoices: what differs, and the alarm; what a week and an account can cost (TADMS18e)'),
('It uses TADH, which is in `main`','It uses TADK and TADH, which are in `main`'),
('- Requirements: Q41.1262, Q41.1260, Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1262 Q41.1260\n  Q41.1202`.','''- **One step in two parts** (contract section 1), closed with one report, one full run and one gate. What the part TADMS18e is stands in its
  own brief, `autobuild/steps/TADMS18e.md`: outcome, reading, rules, "Done when" and review hold as written there, but the checks of the
  plan, `scope`, `save` and the report carry the id TADMS25a. The rest of this brief is the part TADMS25a.
- Requirements: Q41.1240, Q41.1262, Q41.1260, Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240 Q41.1262
  Q41.1260 Q41.1202`.'''),
('- `packages/server/test/advertising/managed/attacks/lying-platform.json` (added cases with this step\'s id)','- `packages/server/test/advertising/managed/attacks/lying-platform.json` (added cases with this step\'s id)\n- part TADMS18e: `packages/server/src/advertising/managed/deposit-need.ts`,\n  `packages/server/test/advertising/managed/deposit-need.test.ts`'),
('- **The tolerance is 1 % of media** (as `funds.compare` of TADY), rounded against us,','- **The tolerance is 1 % of the smaller of the two amounts compared** (as `funds.compare` of TADY; the review of 30 December), rounded against us; media is held\n  against the ledger too, not only each against `counted`,'),
('`knownTaxBp` is the rate of the account\'s last line that was `ok` or that staff accepted.','`knownTaxBp` is the rate of the account\'s last line that staff accepted.'),
('## Done when\n','## Done when\n\n- everything under "Done when" of the brief TADMS18e'),
('`node autobuild/steps/tadm-checks.mjs needs tadh`','`node autobuild/steps/tadm-checks.mjs needs tadk tadh`'),
('  packages/server-admin/test/lifecycle/alert-rules.test.ts`, `node','  packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server/test/advertising/managed/deposit-need.test.ts`, `node'),
)
sub('autobuild/steps/TADM-contract.md',('// deposit-need.ts (TADMS18e).','// deposit-need.ts (TADMS25a, part TADMS18e).'))
f='autobuild/steps/TADMS18e.md'; t=open(f).read(); i=t.index('- Mark:')
open(f,'w').write(t[:i]+'- **Built as a part of the step TADMS25a** (contract section 1): every command, `scope`, `save` and the report carry that id.\n'+t[i:])
f='autobuild/PLAN_REVIEW.md'; t=open(f).read().rstrip('\n')
open(f,'w').write(t+'\n\nLater the same day: TADMS18e and TADMS25a, both built and reviewed on their own, are one step, TADMS25a (order 1031, point 2): plan (76 steps), both briefs.\n'
 'The review of 25a made the tolerance 1 % of the smaller of two amounts and holds media against the ledger: its brief says so.\n')

f='autobuild/steps/TADMS18c.md'; t=open(f).read(); m='## Done when\n'; assert t.count(m)==1
open(f,'w').write(t.replace(m,"""- From the review of TADMS18e (its report, "What TADMS18c must know"): a running campaign without an end day in a managed account has a known
  `needOf` and a `costOf` of null: nothing is sent to it, tested. A start in flight carries the campaign's id as `items` has it, and a change
  counts only for the account its row names: both tested with TADS's builder. The balance is read not before the figures (`figuresReadAt`).
  `needOf` and `costOf` go through every account of the input: ask once for each tenant, never in a loop over many inside one transaction.

"""+m))
