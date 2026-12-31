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
('a missing file is given up without a word',C,"    } else if (accepted) {\n      lost += 1;\n      note('missing', { expected: stored, reason: accepted.reason });","    } else if (accepted || true) {\n      lost += 1;\n      note('missing', { expected: stored, reason: accepted?.reason });",doc),
('an altered file is given up without a word',C,"      else if (accepted) {\n        lost += 1;","      else if (accepted || true) {\n        lost += 1;",doc),
('the bytes of an altered file are left out',C,"        lost += 1;\n        add(r.entry, data);","        lost += 1;",lost),
('no note beside an altered file',C,"        note('altered', { expected: stored, found, reason: accepted.reason });","",lost),
('the note does not say what was found',C,"{ expected: stored, found, reason","{ expected: stored, reason",lost),
('the note of a missing file has no reason',C,"note('missing', { expected: stored, reason: accepted.reason });","note('missing', { expected: stored });",lost),
('an altered file counts twice in the pass',C,"adds = { files: taken.length, lost,","adds = { files: entries.length, lost,",lost),
('the progress counts lost files as kept',C,"documentFilesKept: c.files - lost,","documentFilesKept: c.files,",lost),
('the certificate does not count them',D,"...(lost > 0 ? { lost } : {}) });","});",lost),
('the audit row of the deletion does not count them',D,"filesLost: c.documents?.lost,","filesLost: undefined,",lost),
# it covers nothing else
('a storage that is away reads as a missing file',S,"  nameOf(e) !== 'NoSuchBucket' &&\n","",fs),
('the word covers no file storage at all',C,"      refuse(NO_FILE_STORE, r.id);\n      continue;","      if (!accepted) refuse(NO_FILE_STORE, r.id);\n      else note('missing', { expected: stored, reason: accepted.reason });\n      continue;",lost),
('the word covers a storage that does not answer',C,"await objects.read({ tenantId, fileId: r.file_id });","await objects.read({ tenantId, fileId: r.file_id }).catch((e) => {\n      if (accepted) return null;\n      throw e;\n    });",lost),
('the word covers documents that keep changing',D,"if (pass >= DOCUMENT_PASSES) {","if (pass >= DOCUMENT_PASSES && !c.acceptLostFiles) {",lost),
# this request only
('a taken-over deletion keeps the word of the request before',PD,"cursor = (cursor - 'acceptLostFiles') || $4::text::jsonb","cursor = cursor || $4::text::jsonb",lost),
('what was given up for another word stays given up',C,"  await underNewWord(input);\n","",lost),
('another person with the same words is the same word',C," && accepted?.by === c.accepted?.by))","))",lost),
('the word does not reach the runner',D,"    ...(c.acceptLostFiles ? { acceptLostFiles: c.acceptLostFiles } : {}),\n","",lost),
('a new deletion forgets the word',O,"      ...(input.acceptLostFiles ? { acceptLostFiles: input.acceptLostFiles } : {}),\n","",lost),
('a second deletion does not say what the first gave up',C,"        ...(before.lost > 0 ? { lost: before.lost } : {}),\n","",lost),
# on record
('no audit row before it runs',PD,"      if (!accepted) return;","      if (accepted || !accepted) return;",lost),
('the audit row has no reason',PD,"          acceptLostFiles: { reason: accepted.reason },\n","",lost),
('a reason may be short',K,"z.string().trim().min(10).max(500) }).optional()","z.string().trim().max(500) }).optional()",lost),
('spaces count as a reason',K,"z.string().trim().min(10).max(500) }).optional()","z.string().min(10).max(500) }).optional()",lost),
('a reason may be long',K,"z.string().trim().min(10).max(500) }).optional()","z.string().trim().min(10) }).optional()",lost),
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
