"""Planted faults of step S5b. `python3 s5bfaults.py check` only proves that every pattern fits exactly once;
`python3 s5bfaults.py [n ...]` plants each in turn, runs its test file and puts the file back. RED is wanted.
Never at the same time as another test run in this worktree."""
import pathlib,re,subprocess,sys
W=str(pathlib.Path(__file__).resolve().parents[3])+'/'
L='packages/server-admin/src/lifecycle/'
T='packages/server-admin/test/lifecycle/'
D,C,O,R=L+'delete.ts',L+'documents.ts',L+'operations.ts',L+'retained.ts'
PD='packages/server-admin/src/procedures/delete.ts'
A=L+'alert-rules.ts'
V='apps/admin/src/views/tenants/overview.tsx'
PL='packages/server-admin/src/procedures/lifecycle.ts'
K='packages/api-contract-admin/src/contract.ts'
S='packages/server/src/adapters/object-store.ts'
lost,al,pr,doc=[T+x+'.test.ts' for x in ('lost-files','alert-rules','procedures','documents')]
iso='packages/server/test/isolation/lifecycle.test.ts'
ov='apps/admin/test/overview-refusals.test.tsx'
fs='packages/server/test/files/object-store.test.ts'
F=[
# without it nothing changes; with it, marked and counted
('a missing file is given up without a word',C,"if (!accepted || lost >= left) {","if (is !== 'missing' && (!accepted || lost >= left)) {",doc),
('an altered file is given up without a word',C,"if (!accepted || lost >= left) {","if (is !== 'altered' && (!accepted || lost >= left)) {",doc),
('the bytes of an altered file are left out',C,"    if (data) add(r.entry, data);","    if (data && is === 'whole') add(r.entry, data);",lost),
('no note beside an altered file',C,"      note(is, { expected","      if (is === 'missing') note(is, { expected",lost),
('the note does not say what was found',C,"{ expected: stored, ...(found ? { found } : {}), reason","{ expected: stored, reason",lost),
('the note has no reason',C,"...(found ? { found } : {}), reason: accepted.reason });","...(found ? { found } : {}) });",lost),
('an altered file counts twice in the pass',C,"adds = { files: taken.length, lost,","adds = { files: entries.length, lost,",lost),
('the progress counts lost files as kept',C,"documentFilesKept: c.files - lost,","documentFilesKept: c.files,",lost),
('the certificate does not count them',D,"...(lost > 0 ? { lost } : {}) });","});",lost),
('the audit row of the deletion does not count them',D,"filesLost: c.documents?.lost,","filesLost: undefined,",lost),
('what was lost is counted again with the next save',C,"      adds = { files: 0, lost: 0, documents: 0, versions: 0 };\n      await","      adds = { files: 0, lost: adds.lost, documents: 0, versions: 0 };\n      await",lost),
# how many
('no more than the number: not looked at',C,"if (!accepted || lost >= left) {","if (!accepted) {",lost),
('the number holds for each page',C,"(accepted?.files ?? 0) - (c.lost ?? 0);","(accepted?.files ?? 0);",lost),
('the deletion ends at the first faulty file',C,"  while (look.table < SOURCES.length) {","  while (look.table < SOURCES.length && look.inAll < 1) {",lost),
('the look leaves out the second page',C,"    if (last) look.after = { at: last.at, id: last.id };\n    else ","    ",lost),
('the look calls an altered file missing',C,"      if (is === 'missing') missing += 1;\n      else altered += 1;","      missing += 1;",lost),
('the look counts the faulty files only',C,"      inAll += 1;\n      if (is === 'whole') continue;","      if (is === 'whole') continue;\n      inAll += 1;",lost),
('the look begins anew in each slice',C,"    if (c.look) return await lookAtAll(","    if (c.look) Object.assign(c.look, { table: 0, after: null });\n    if (c.look) return await lookAtAll(",lost),
('the deletion goes round when the files are back',C,"  c.problem = { code, documents, files: { missing, altered, inAll } };","  if (missing + altered === 0) return keepDocuments(input) as Promise<'more'>;\n  c.problem = { code, documents, files: { missing, altered, inAll } };",lost),
('the look does not save its position',C,"    else Object.assign(look, { table: look.table + 1, after: null });\n    await input.save();\n","    else Object.assign(look, { table: look.table + 1, after: null });\n",lost),
('the look counts the files an earlier deletion has',C,"      if (is === 'earlier') continue;\n      inAll += 1;","      inAll += 1;\n      if (is === 'earlier') continue;",lost),
('all documents are named',C,"if (documents.size < NAMED_MAX) documents.add(r.id);","documents.add(r.id);",lost),
('the look goes on for a request with another word',C,"  c.look = null;\n  if (c.lost) {","  if (c.lost) {",lost),
('the progress has no numbers',C,"  const found = c.problem?.files;","  const found = undefined as FilesFound | undefined;",lost),
('the answer has no numbers',PD,"files.every((n) => n !== undefined)","files.some((n) => n === null)",lost),
('the audit row has no number',PD,"acceptLostFiles: { reason: accepted.reason, files: accepted.files },","acceptLostFiles: { reason: accepted.reason },",lost),
('no number is asked for',K,"files: z.number().int().min(1),","files: z.number().int().min(1).default(9),",lost),
('no file at all is a number',K,"files: z.number().int().min(1),","files: z.number().int(),",lost),
('the dialog does not say the numbers',V,"      {found ? ` ${t('delete.refused.files_found', found)}` : null}\n","",ov),
('the dialog does not say what all missing points to',V,"found.missing === found.files","found.missing > found.files",ov),
# it covers nothing else
('every 404 is a missing object',S,"nameOf(e) === 'NoSuchKey';","nameOf(e) === 'NoSuchKey' || statusOf(e) === 404;",fs),
('every 404 is a missing object, a whole deletion',S,"nameOf(e) === 'NoSuchKey';","nameOf(e) === 'NoSuchKey' || statusOf(e) === 404;",lost),
('only a missing bucket is no missing object',S,"nameOf(e) === 'NoSuchKey';","nameOf(e) !== 'NoSuchBucket' && statusOf(e) === 404;",fs),
('the word covers no file storage at all',C,"  if (!objects) throw new DocumentsStop(NO_FILE_STORE, [r.id]);\n  const stored = { bytes: Number(r.bytes), sha256: r.sha256 };","  const stored = { bytes: Number(r.bytes), sha256: r.sha256 };\n  if (!objects) return { is: 'missing', data: null, stored };",lost),
('the word covers a storage that does not answer',C,"await objects.read({ tenantId, fileId: r.file_id });","await objects.read({ tenantId, fileId: r.file_id }).catch(() => null);",lost),
('the word covers documents that keep changing',D,"if (pass >= DOCUMENT_PASSES) {","if (pass >= DOCUMENT_PASSES && !c.acceptLostFiles) {",lost),
('the word goes before what an earlier deletion has kept',C,"    if (is === 'earlier') {","    if (is === 'earlier' && !accepted) {",lost),
('the last look allows as many files more as were lost',C,"return Number(n) === kept.files;","return Number(n) >= kept.files && Number(n) <= kept.files + (kept.lost ?? 0);",lost),
# this request only
('a taken-over deletion keeps the word of the request before',PD,"cursor = (cursor - 'acceptLostFiles') || $4::text::jsonb","cursor = cursor || $4::text::jsonb",lost),
('what was given up for another word stays given up',C,"  await underNewWord(input);\n","",lost),
('another person with the same words is the same word',C," &&\n    accepted?.by === under?.by\n","\n",lost),
('another number with the same words is the same word',C,"    accepted?.files === under?.files &&\n","",lost),
('the word does not reach the runner',D,"    ...(c.acceptLostFiles ? { acceptLostFiles: c.acceptLostFiles } : {}),\n","",lost),
('a new deletion forgets the word',O,"      ...(input.acceptLostFiles ? { acceptLostFiles: input.acceptLostFiles } : {}),\n","",lost),
('a later deletion does not say what the first gave up',C,"        ...(before?.lost ? { lost: before.lost } : {}),\n","",lost),
('a third deletion knows only the second',C,"(sum(coalesce((o.cursor->'documents'->>'lost')::int, 0)) over ())::int as lost","coalesce((o.cursor->'documents'->>'lost')::int, 0) as lost",lost),
# on record
('no audit row before it runs',PD,"      if (!accepted) return;","      if (accepted || !accepted) return;",lost),
('the audit row is written on another connection',PD,"await context.audit.record(tx, {","await context.audit.record(undefined, {",lost),
('the audit row has no reason',PD,"acceptLostFiles: { reason: accepted.reason, files: accepted.files },","acceptLostFiles: { files: accepted.files },",lost),
('a reason may be short',K,"z.string().trim().min(10).max(500),","z.string().trim().max(500),",lost),
('spaces count as a reason',K,"z.string().trim().min(10).max(500),","z.string().min(10).max(500),",lost),
('a reason may be long',K,"z.string().trim().min(10).max(500),","z.string().trim().min(10),",lost),
# the four codes in words
*[(f'the dialog has no words for {c}',V,f"  '{c}',\n","",ov) for c in ('document_file_missing','document_file_altered','no_file_store','documents_incomplete')],
*[(f'the alert calls {c} "other"',A,f"  '{c}',\n","",al) for c in ('document_file_missing','document_file_altered','no_file_store','documents_incomplete')],
# who may read them, and whose they are
('a deletion removes the kept files of others',L+'ops-store.ts',"      await rm(join(dir, exportsPrefix(tenantId)), { recursive: true, force: true });\n    },","      await rm(join(dir, exportsPrefix(tenantId)), { recursive: true, force: true });\n      await rm(join(dir, 'retained'), { recursive: true, force: true });\n    },",iso),
('the link asks for reading only',K,"archiveLink: adminProcedure('tenants.write')","archiveLink: adminProcedure('tenants.read')",pr),
('the list asks for no reading of the audit log',K,"archives: adminProcedure('audit.read')","archives: adminProcedure('tenants.read')",pr),
('the list has the audit log only',PL,"where a.tenant_id = $1::uuid and a.removed_at is null","where a.tenant_id = $1::uuid and a.kind = 'audit' and a.removed_at is null",pr),
('the link opens the audit log only',PL,"where id = $1::uuid and removed_at is null`","where id = $1::uuid and kind = 'audit' and removed_at is null`",pr),
]
def fits(f): return (pathlib.Path(W+f[1]).read_text()).count(f[2])
pick=[int(a) for a in sys.argv[1:] if a.isdigit()] or range(len(F))
if 'check' in sys.argv:
    for i in pick:
        if fits(F[i])!=1: print(i,F[i][0],'fits',fits(F[i]))
    sys.exit()
for i in pick:
    name,file,old,new,test=F[i]
    p=pathlib.Path(W+file); s=p.read_text()
    if s.count(old)!=1: print(i,name,'DOES NOT FIT'); continue
    try:
        p.write_text(s.replace(old,new))
        out=subprocess.run(['pnpm','-s','vitest','run',test],cwd=W,capture_output=True,text=True)
        t=re.sub(r'\x1b\[[0-9;]*m','',out.stdout+out.stderr)
        red=re.findall(r'^\s+× (.*?)(?: \d+ms)?$',t,re.M)
        tests=re.search(r'Tests  (.*)',t)
        print(i,'RED' if red else 'GREEN',name,'|',test.split('/')[-1],'|',tests and tests[1],'|','; '.join(red)[:400],flush=True)
    finally: p.write_text(s)
