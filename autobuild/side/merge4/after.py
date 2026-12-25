#!/usr/bin/env python3
"""Merge 4: repairs outside the conflicts. Run in the worktree by repeat.sh after resolve.py; each text must stand once.

The import package of main lists every field type of a template; our `invoice.legal_entity` is the
first `legalEntity` field in templates/crm, and the loader left it out
(tools/seed/template-intake.test.ts). It joins the list as `orgUnit` did: a target no column fills."""
import subprocess
DONE = []
def put(path, old, new):
    s = open(path, encoding='utf8').read()
    if new in s and (old in new or old not in s): return
    assert s.count(old) == 1, f'{path}: {s.count(old)} times: {old!r}'
    open(path, 'w', encoding='utf8').write(s.replace(old, new)); DONE.append(path)
put('packages/intake/src/types.ts', "    | 'orgUnit';\n", "    | 'orgUnit'\n    | 'legalEntity';\n")
put('packages/intake/src/plan.ts', "  'orgUnit',\n]);\n", "  'orgUnit',\n  'legalEntity',\n]);\n")
put('packages/intake/src/headers.ts', "  orgUnit: [],\n", "  orgUnit: [],\n  legalEntity: [],\n")
put('tools/seed/template-intake.ts', "  orgUnit: true,\n", "  orgUnit: true,\n  legalEntity: true,\n")
put('docs/design/part-40.md', "    | 'multiReference' | 'attachment' | 'orgUnit';\n", "    | 'multiReference' | 'attachment' | 'orgUnit' | 'legalEntity';\n")
put('docs/design/part-40.md', "`multiReference`, `attachment` or `orgUnit` in version 1; files have a part of their own in the plan,\n",
    "`multiReference`, `attachment`, `orgUnit` or `legalEntity` in version 1; files have a part of their own in the plan,\n")
# the two test tables with a row for every field type get this one: no column kind fits it, no transform fills it
put('packages/intake/test/headers.test.ts', "    orgUnit: [],\n", "    orgUnit: [],\n    legalEntity: [],\n")
put('packages/intake/test/plan.test.ts', "  orgUnit: 0,\n", "  orgUnit: 0,\n  legalEntity: 0,\n")
# From T15IS08 on: both sides moved the waiting jobs of A out of case 3 into `beforeAll`. Main's run also records what
# they did to B and C and case 3 checks that at least one ran; ours, before it, left none. Main's stays alone.
f = 'packages/server/test/isolation/reports.test.ts'
own = """  // The jobs of A's own setup (several for each record of the world) run here, so that case 3 runs
  // the report jobs alone. B's fingerprint is from before them: what they did to B is still seen.
  await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
"""
if own in open(f, encoding='utf8').read():
    assert 'const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });' in open(f, encoding='utf8').read()
    put(f, "  before = await fingerprint(w.b);\n" + own, "  before = await fingerprint(w.b);\n")
for f in dict.fromkeys(DONE): print('repaired', f)
if DONE: subprocess.run(['git', 'add', '--', *dict.fromkeys(DONE)], check=True)
