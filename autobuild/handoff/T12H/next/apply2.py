import sys,json
root=sys.argv[1]
def edit(name,pairs):
    p=f'{root}/steps/{name}.md';t=open(p).read()
    for a,b in pairs:
        assert t.count(a)==1,(name,a[:70],t.count(a)); t=t.replace(a,b)
    open(p,'w').write(t)
edit('T12HS06',[
("2. **`platformApi().tenant_config_report`** in","""2. **`platform/1211_tenant_config_report_bounds.sql`** replaces `platform_api.tenant_config_report` (`create or replace`, same signature, owner and grants;
   `1202` stays as it is). Two gaps a second reading found: (a) it refuses with `INVALID_CONFIG_REPORT` also more than 64 pins, pins of more than 16,384 bytes as text, and a time that is not finite; (b) whether the reporter is staff is asked by a right only staff hold, once:
   `has_function_privilege(session_user, 'platform_api.staff_reach_seen(pg_catalog.text)', 'EXECUTE')`, not by the name `erp_client`: any other login counts as a client. Never by `pg_has_role`: the maker of a role stays its member with ADMIN alone.
   **`platformApi().tenant_config_report`** in"""),
("- The job test: publish,","- The function: each new bound refused one above and accepted at it; a login that is a member of `erp_client` replaces a lower version only; `erp_admin` always replaces; `erp_ops` as staff.\n- The job test: publish,"),
("Migrations; `restore/outside.ts`","Migrations other than `1211`; `restore/outside.ts`"),
("The job, the online step,","The migration `1211`; the job, the online step,"),
("## Out of scope\n\n","## Out of scope\n\nA closed tenant's stale row (the refresh reads active ones only): the next publish or upgrade writes it; name it in the report. "),
])
pl=json.load(open(f'{root}/plan.json'));s=[x for x in pl['steps'] if x['id']=='T12HS06'][0]
k=0
for i,c in enumerate(s['checks']):
    if isinstance(c,str) and 'unexpected migration changes' in c:
        n=c.replace('grep -v \\"^$\\");','grep -v \\"^$\\" | grep -vP \\"^[AM]\\tpackages/db/migrations/platform/1211_tenant_config_report_bounds\\.sql$\\");') if '\\"^$\\"' in c else c.replace('grep -v "^$");','grep -v "^$" | grep -vP "^[AM]\\tpackages/db/migrations/platform/1211_tenant_config_report_bounds\\.sql$");')
        assert n!=c; s['checks'][i]=n;k+=1
assert k==1
s['checks'].insert(3,'pnpm check:migrations && test -f packages/db/migrations/platform/1211_tenant_config_report_bounds.sql')
s['protect'].remove('packages/db/migrations')
rv=s.get('review');print('S06',s['model'],s['effort'],rv)
s['review']={'model':'fable','effort':'high'}
open(f'{root}/plan.json','w').write(json.dumps(pl,indent=2,ensure_ascii=False)+'\n')
