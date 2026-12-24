#!/usr/bin/env python3
"""Proof, apart from resolve.py. usage: proof.py <ours> <theirs> [<result commit>]; without a result: the working tree.
For every file both sides changed: a line one side added stands in the result; a line both kept stands in it; a line of
the shared documents does not stand more often than in the side that has it most. Prints what does not hold."""
import subprocess, sys
from collections import Counter
g = lambda *a: subprocess.run(['git', *a], capture_output=True, text=True, errors='replace').stdout
ours, theirs = sys.argv[1:3]; res = sys.argv[3] if len(sys.argv) > 3 else None
base = g('merge-base', ours, theirs).strip()
both = set(g('diff', '--no-renames', '--name-only', base, ours).split('\n')) & set(g('diff', '--no-renames', '--name-only', base, theirs).split('\n')) - {''}
SHARED = ('DECISIONS.md', 'FINDINGS.md', 'KPI_LOG.md', 'OPEN_QUESTIONS.md', 'THREAT_MODEL.md')
bad = 0; checked = 0
for f in sorted(both):
    get = lambda r: Counter(l.strip() for l in g('show', f'{r}:{f}').split('\n') if l.strip())
    b, o, t = get(base), get(ours), get(theirs)
    try: r = get(res) if res else Counter(l.strip() for l in open(f).read().split('\n') if l.strip())
    except FileNotFoundError: r = Counter()
    out = []
    for name, side, other in (('ours', o, t), ('theirs', t, o)):
        out += [f'added by {name}, missing: {l[:170]}' for l in side if l not in b and l not in r]
    out += [f'kept by both, missing: {l[:170]}' for l in b if l in o and l in t and l not in r]
    if f.endswith(SHARED):
        out += [f'{r[l]} times (ours {o[l]}, theirs {t[l]}): {l[:150]}' for l in r if len(l) > 40 and r[l] > max(o[l], t[l], 1)]
        print(f'{f}: {len([l for l in o if l not in b])} lines of ours, {len([l for l in t if l not in b])} of theirs')
    checked += 1
    if out: print('\n'.join([f'== {f}: {len(out)}'] + ['   ' + x for x in out[:12]])); bad += len(out)
print(f'{checked} files both sides changed; {bad} lines to explain')
