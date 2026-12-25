"""Planted faults of step S5a. `python3 s5afaults.py check` only proves that every pattern fits exactly once;
`python3 s5afaults.py [n ...]` plants each in turn, runs the named cases and puts the file back. RED is wanted.
Never at the same time as another test run in this worktree."""
import subprocess,sys,re
W='/tmp/claude-0/s/790670987859/scratchpad/wt-prep/'
L=W+'packages/server-admin/src/lifecycle/'
T='packages/server-admin/test/lifecycle/'
D,C,R,O,RT=L+'delete.ts',L+'documents.ts',L+'alert-rules.ts',L+'ops-store.ts',L+'retained.ts'
PD=W+'packages/server-admin/src/procedures/delete.ts'
PL=W+'packages/server-admin/src/procedures/lifecycle.ts'
E=W+'packages/server-admin/src/restore/engine.ts'
RP=W+'packages/server-admin/src/restore/replay.ts'
P=W+'packages/db/src/purge.ts'
V=W+'apps/admin/src/views/tenants/overview.tsx'
doc,line,al,st,pr,dl=[T+x+'.test.ts' for x in ('documents','line','alert-rules','store','procedures','deleted')]
ra='packages/server-admin/test/restore/request-audit.test.ts'
gp='packages/server-admin/test/restore/guard-prints.test.ts'
cw='packages/db/test/lifecycle/close-writes.test.ts'
ov='apps/admin/test/overview-refusals.test.tsx'
WHOLE='writes them whole|leaves out nothing'
F=[
# what is written
('a draft is written',C,"where d.tenant_id = $1::uuid and d.status <> 'draft'","where d.tenant_id = $1::uuid and d.status <> 'none'",doc,WHOLE),
('a reversed one is not written',C,"where d.tenant_id = $1::uuid and d.status <> 'draft'","where d.tenant_id = $1::uuid and d.status = 'posted'",doc,WHOLE),
('a removed line is written',C,"            and c.deleted_at is null)`;","            )`;",doc,WHOLE),
('the lines are not in their order',C,"""'c."position", c.id' : 'c.id'""","""'c.id' : 'c.id'""",doc,WHOLE),
('the times are not in UTC',C,"    // `to_jsonb` writes times in the session's zone: UTC, as every time is stored.\n    await tx.query(`select set_config('TimeZone', 'UTC', true)`);","    await tx.query(`select set_config('TimeZone', 'Asia/Tokyo', true)`);",doc,WHOLE),
('an archived company is left out',C,"from tenant.legal_entities e where e.tenant_id = $1::uuid`","from tenant.legal_entities e where e.tenant_id = $1::uuid and e.archived_at is null`",doc,WHOLE),
('the names of the fields are left out',C,'"types":${JSON.stringify(types ?? null)}','"types":${JSON.stringify(types ? null : null)}',doc,WHOLE),
('no line about the file',C,"{ readPage: readLines, head: () => headOf(tenantId, source) }","{ readPage: readLines }",doc,WHOLE),
('the archive has no end',C,"{ readPage: readFiles, tail: tarEnd }","{ readPage: readFiles, tail: () => Buffer.from('x') }",doc,WHOLE),
('a document is cut at the bytes of a page',C," && r.id !== rows[i - 1]?.id)\n        return true;",")\n        return true;",doc,WHOLE),
('the page is not cut at its bytes and says so',C,"const taken = end < 0 ? rows : rows.slice(0, end);","const taken = end < 0 ? rows : rows.slice(0, end - 1);",doc,WHOLE),
('two posted at the same time: one is skipped',C,"(d.posted_at, d.id) > ($4::timestamptz, $5::uuid))","(d.posted_at > $4::timestamptz and $5::uuid is not null))",doc,WHOLE),
('a part never ends',C,"maxBytes: options.fileBytes ?? DOCUMENT_FILE_BYTES","maxBytes: DOCUMENT_FILE_BYTES",doc,WHOLE),
('a next part begins at the start',C,"        after: c.after,\n      });","        after: null,\n      });",doc,WHOLE),
('what a page adds is counted before it is kept',C,"      adds = { files: 0, documents: 0, versions: 0 };\n      await input.save();","      await input.save();",doc,WHOLE),
('the end of the archive is written twice',RT,"      if (!file.ended) {\n        if (input.tail)","      if (!file.ended || input.tail) {\n        if (input.tail)",doc,WHOLE+'|slept past'),
# files
('the hash is not compared',C,"if (data.byteLength !== Number(r.bytes) || sha256 !== r.sha256) {","if (data.byteLength !== Number(r.bytes)) {",doc,'cannot be kept'),
('the size and hash are not compared',C,"if (data.byteLength !== Number(r.bytes) || sha256 !== r.sha256) {","if (sha256 === '') {",doc,'cannot be kept'),
('a missing file is passed by',C,"    } else refuse(DOCUMENT_FILE_MISSING, r.id);","    }",doc,'cannot be kept'),
('no file storage is passed by',C,"      refuse(NO_FILE_STORE, r.id);\n","",doc,'cannot be kept'),
('an unfinished file is left when it ends',D,"for (const file of [c.retain.file, c.documents?.file, c.purge?.tail.file]) {","for (const file of [c.retain.file, c.purge?.tail.file]) {",doc,'cannot be kept'),
# the earlier deletion
('any missing file is taken for kept',C,"if (before && Number(r.made) < before.at) {","if (before) {",doc,'after one that failed'),
('no missing file is taken for kept',C,"if (before && Number(r.made) < before.at) {","if (before && Number(r.made) < 0) {",doc,'after one that failed'),
('an earlier one without proof counts',C," and o.cursor->'documents'->>'step' = 'done'\n","\n",doc,'after one that failed'),
# the last look
('the last look compares nothing',D,"    if (!(await documentsUnchanged(tx, kept))) return true;\n","",doc,'before the writes of the tenant end'),
('the last look does not count the documents',C,"return Number(n) === own.documents && Number(versions) === own.versions;","return Number(versions) >= 0 && (Number(n) === own.documents || own.documents > 0);",doc,'before the writes of the tenant end'),
('the last look does not see a change',C,"return Number(n) === own.documents && Number(versions) === own.versions;","return Number(n) === own.documents;",doc,'before the writes of the tenant end'),
('the last look does not count the files',C,"if (what === '') return Number(n) === kept.files;","if (what === '') return true;",doc,'before the writes of the tenant end'),
('the documents are written without an end',D,"if (pass >= DOCUMENT_PASSES) {","if (pass >= DOCUMENT_PASSES + 1) {",doc,'something new at every line'),
('changed documents end it at once',D,"if (pass >= DOCUMENT_PASSES) {","if (pass >= 1) {",doc,'before the writes of the tenant end'),
('the mark stays when it goes back',D,"              // closed: without its mark the deletion never came to the line.\n              c.removalStartedAt = null;\n","              // closed: without its mark the deletion never came to the line.\n",doc,'before the writes of the tenant end'),
('an automatic one keeps a posted document and goes on',D,"if (automatic && (await anyPostedDocuments(tx))) {","if (automatic && !automatic) {",line,'posted between'),
('one of staff ends at a posted document',D,"if (automatic && (await anyPostedDocuments(tx))) {","if (await anyPostedDocuments(tx)) {",line,'posted'),
('a runner that lost its lease closes the tenant',D,"    await stillHeld();\n","",line,'slept past its lease'),
# earlier releases
('one of an earlier release goes over the line without documents',D,"if (c.filesRemoved === null && c.documents?.step !== 'done') {","if (c.filesRemoved === null && c.documents?.step === 'files') {",doc,'earlier release'),
('past the line in objects nobody looks',D,"            await endWrites(tenantId);\n            if (await postedUnkept(tenantId, c)) return { failed: DOCUMENTS_INCOMPLETE };\n","            await endWrites(tenantId);\n",doc,'earlier release'),
('past the line in purge nobody looks',D,"          // After it: nothing is posted between the look and the first row that goes.\n          if (await postedUnkept(tenantId, c)) return { failed: DOCUMENTS_INCOMPLETE };\n","",doc,'earlier release'),
# how long
('the years count from the posting',C,"new Date(Date.UTC(new Date(iso).getUTCFullYear() + 2, 0, 1)).toISOString()","new Date(Date.UTC(new Date(iso).getUTCFullYear() + 1, 0, 1)).toISOString()",doc,'how long'),
('years changed meanwhile count from the month',RT,"expiresAfter(file.countedFrom ?? file.periodTo, Number(row.years))","expiresAfter(file.periodTo, Number(row.years))",doc,'how long'),
('setRetention counts from the month',PL,"coalesce(counted_from, period_to)","period_to",pr,'moves expires_at'),
('a bundle takes the form of the other kinds',O,"(?!${BUNDLE_KIND}/)[a-z]+/","[a-z]+/",st,'keys'),
('the other kinds take the form of a bundle',O,"`^retained/${UUID}/(?:${BUNDLE_KIND}/","`^retained/${UUID}/(?:[a-z]+/",st,'keys'),
# the check
('no answer in the check is an error',D,"            await save();\n            return { wait: new Date(now.getTime() + NOTICE_WAIT_MS) };","            throw error;",line,'no answer'),
('every error in the check is a wait',D,"if (!(error instanceof LifecycleError) || error.code !== 'posted_unreadable')\n              throw error;","if (error === null) throw error;",line,'another failure|closing|holder|check'),
('documents does not look first',D,"          if (!pastLine(c)) {\n            const look","          if (c.phase === 'retain') {\n            const look",line,'between the two looks'),
# staff are asked
('staff are not asked',PD,"if (posted > 0 && input.confirmPostedDocuments !== posted) {","if (posted < 0) {",line,'asks staff'),
('any number confirms',PD,"if (posted > 0 && input.confirmPostedDocuments !== posted) {","if (posted > 0 && input.confirmPostedDocuments === undefined) {",line,'asks staff'),
('no answer is none',PD,"    throw errors.CONFLICT({ data: { reason: 'posted_unreadable' } });","    posted = 0;",line,'asks staff'),
('an answer that is no count is let through',C,"  if (!Number.isSafeInteger(n)) throw new Error('posted documents: no count');\n","",line,'asks staff'),
('the audit row has no number',PD,", postedDocuments: posted }"," }",line,'asks staff'),
('the dialog does not hold the button',V,"posted?.confirmed === false","posted?.count === -1",ov,'posted documents'),
('the dialog does not send the number',V,"...(posted?.confirmed ? { confirmPostedDocuments: posted.count } : {}),","",ov,'posted documents'),
('a new number is confirmed already',V,"setPosted({ count, confirmed: false });","setPosted({ count, confirmed: posted !== null });",ov,'posted documents'),
# the alert
('stuck: nothing that was not made is named',R,"and ((not ${blockedSql('$2')}","and ((false and not ${blockedSql('$2')}",al,'deletion_stuck'),
('stuck: a held one is named',R,"and ((not ${blockedSql('$2')}","and ((($2::timestamptz is not null)",al,'deletion_stuck'),
('stuck: a retention changed today is no reason',R,"                and coalesce(r.updated_at < $1::timestamptz, true)\n","",al,'deletion_stuck'),
('stuck: a switch of today is no reason',R,"                                   and sa.at >= $1::timestamptz))","                                   and sa.at >= $1::timestamptz + interval '9 years'))",al,'deletion_stuck'),
('stuck: one that ended just now is no reason',R,"coalesce(o.finished_at, o.created_at) >= $1::timestamptz - ${late})","coalesce(o.finished_at, o.created_at) >= $1::timestamptz + ${late})",al,'deletion_stuck'),
('stuck: one told and late is not named',R,"${lead}) <= $1::timestamptz","${lead}) <= $1::timestamptz - interval '9 years'",al,'deletion_stuck'),
('stuck: the notice alone counts',R,"greatest(${DELETE_AT_SQL}, o.notice_sent_at + ${lead})","(o.notice_sent_at + ${lead})",al,'deletion_stuck'),
('stuck: one that staff took over is named',R,"                             and o.requested_by is null and o.reason = '${AUTOMATIC_REASON}'\n                             and not ${switchedOffSql('o')}\n                             and greatest","                             and not ${switchedOffSql('o')}\n                             and greatest",al,'deletion_stuck'),
('stuck: one nobody can be told about is named',R,"and ${dueSql('$1')} and ${canBeToldSql('t.id')}","and ${dueSql('$1')}",al,'deletion_stuck'),
# findings
('R22c-1 the certificate names files of one before its line',D,"o.state = 'failed'\n        and ${removalBegunSql('o')}\n      order by o.created_at","o.state = 'failed'\n      order by o.created_at",dl,'names no file'),
('R22c-2 any failure is said to be a deletion',E,"caught instanceof TenantMovingError && (await","(await",ra,'keeps another failure'),
('R22c-3 the wait stays on the session',P,"set_config('lock_timeout', $2, true) is not null","set_config('lock_timeout', $2, false) is not null",cw,"leaves the session"),
('M4 the rows are not locked',RP,"order by t.${order} for update) l`","order by t.${order}) l`",gp,'lockedGuardPrints'),
('M4 the rows are locked in another order',RP,"includes('id') ? 'id' : 'ctid'","includes('id') ? 'ctid' : 'ctid'",gp,'lockedGuardPrints'),
('M4 the number of deleted rows is not compared',RP,"    if (deleted(table) !== Number(print.split(':', 1)[0])) return table;\n","",gp,'guardTableRewound'),
('M4 the rows are not compared',RP,"    if ((await fingerprint(query, table, tenantId, [])) !== print) return table;\n","",gp,'guardTableRewound'),
# repairs of the review (index 69 on)
('M1 no save before the finish of a file without a tail',RT,"      if (!file.ended) {\n        if (input.tail)","      if (input.tail ? !file.ended : !file.writer) {\n        if (input.tail)",doc,'slept past'),
('M1 no save before the finish, and the finished file is not compared',RT,"      if (!file.ended) {\n        if (input.tail)","      if (input.tail ? !file.ended : !file.writer) {\n        if (input.tail)",doc,'slept past'),
('M1 a file that is ended is read on',RT,"let whole = file.ended === true;","let whole = false;",doc,'slept past'),
('M1 a finished file is registered by one that is not the holder',RT,"    if (!file.ended) {\n      // Still","    if (file.ended && !file.ended) {\n      // Still",doc,'slept past'),
('M1 the size of the finished file is not compared',C,"  if (answer.done.bytes !== c.file?.writer?.bytes) throw notWhole();\n","",doc,'slept past'),
('Y1 the registry row is not compared',RT,"    throw new RetainedMismatchError();\n","",doc,'slept past'),
('Y1 a mismatch is tried again as any error',C,"throw error instanceof RetainedMismatchError ? notWhole() : error;","throw error;",doc,'slept past'),
('S1 the mark alone is proof',C," and o.cursor->>'filesRemoved' is not null","",doc,'between its line and its last look'),
('Y2 the look in purge comes before the end of the writes',D,"          await endWrites(tenantId);\n          // After it: nothing is posted between the look and the first row that goes.\n          if (await postedUnkept(tenantId, c)) return { failed: DOCUMENTS_INCOMPLETE };\n","          if (await postedUnkept(tenantId, c)) return { failed: DOCUMENTS_INCOMPLETE };\n          await endWrites(tenantId);\n",doc,'did not end the writes'),
('Y3 an unreadable configuration has types all the same',C,"JSON.stringify(types ?? null)","JSON.stringify(types ?? [])",doc,'readable configuration'),
('Y5 a document without a time is not named',C,"new DocumentsStop(DOCUMENTS_INCOMPLETE, [first.id])","new DocumentsStop(DOCUMENTS_INCOMPLETE, [])",doc,'without a time'),
('the tables passed before the tail are looked at again for ever',D,"                // As above: the tables passed on the way here, though the tail itself kept nothing yet.\n                await save();\n","",T+'delete.test.ts','no slice has room'),
]
CHECK=sys.argv[1:]==['check']
only=range(len(F)) if CHECK or not sys.argv[1:] else [int(x) for x in sys.argv[1:]]
bad=0
for i in only:
    what,f,a,b,t,k=F[i]
    s=open(f).read()
    if s.count(a)!=1:
        print('NO FIT',i,what,s.count(a)); bad+=1; continue
    n=s.replace(a,b)
    if what.startswith('M1 no save before the finish, and'):
        both=[(C,"  if (answer.done.bytes !== c.file?.writer?.bytes) throw notWhole();\n")]
    else: both=[]
    if n==s: print('NO CHANGE',i,what); bad+=1; continue
    if CHECK: continue
    kept2=[(g,open(g).read()) for g,_ in both]
    for (g,x),(_,t2) in zip(both,kept2): assert t2.count(x)==1; open(g,'w').write(t2.replace(x,''))
    open(f,'w').write(n)
    try:
        r=subprocess.run(['pnpm','test',t,'-t',k],cwd=W,capture_output=True,text=True,timeout=560)
        out=re.sub(r'\x1b\[[0-9;]*m','',r.stdout+r.stderr)
    except subprocess.TimeoutExpired: print(i,'TIMEOUT',what,flush=True); continue
    finally:
        open(f,'w').write(s)
        for g,t2 in kept2: open(g,'w').write(t2)
    fails=sorted(set(re.findall(r'FAIL\s+(?:\|node\|\s+)?(.*)',out)))
    tests=re.findall(r'Tests .*',out)
    print(i,'RED' if fails and tests else 'GREEN' if r.returncode==0 else 'ERROR?',what,'|',tests,flush=True)
    for x in fails[:4]: print('     ',x[-170:],flush=True)
    if not fails and r.returncode: print(out[-1500:])
if CHECK: print(len(F),'faults,',bad,'do not fit')
