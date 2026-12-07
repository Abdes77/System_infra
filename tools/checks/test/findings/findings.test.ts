// Tests of the findings tool (tools/checks/findings.mjs) on the sample root in ./samples/valid:
// it passes as it is, and each change below makes the mode that guards it fail.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkClosed,
  checkInventory,
  checkSchema,
  FINDINGS,
  INVENTORY,
  LOCK,
  parseArgs,
  THREAT_MODEL,
} from '../../findings.mjs';

const valid = join(import.meta.dirname, 'samples', 'valid');
const roots: string[] = [];

/** A copy of the valid sample root, changed by `change`. */
function sample(change: (root: string) => void = () => {}): string {
  const root = mkdtempSync(join(tmpdir(), 'findings-'));
  roots.push(root);
  cpSync(valid, root, { recursive: true });
  change(root);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Finding = Record<string, string | undefined>;
const editJson = (root: string, rel: string, fn: (items: Finding[]) => unknown) => {
  const file = join(root, rel);
  const next = fn(JSON.parse(readFileSync(file, 'utf8')) as Finding[]);
  writeFileSync(file, JSON.stringify(next, null, 2));
};
/** Changes one field of a finding in both the findings file and the lock. */
const editBoth = (root: string, id: string, key: string, value: string) => {
  for (const rel of [FINDINGS, LOCK]) {
    editJson(root, rel, (items) =>
      items.map((f) =>
        f.id === id && (rel === FINDINGS || key in f) ? { ...f, [key]: value } : f,
      ),
    );
  }
};
const editText = (root: string, rel: string, fn: (text: string) => string) => {
  const file = join(root, rel);
  writeFileSync(file, fn(readFileSync(file, 'utf8')));
};

describe('findings --schema', () => {
  it('passes on the valid sample', () => {
    expect(checkSchema(valid)).toEqual([]);
  });

  it.each([
    ['an id not like F-01', (r: string) => editBoth(r, 'F-02', 'id', 'F2')],
    ['an unknown severity', (r: string) => editBoth(r, 'F-02', 'severity', 'severe')],
    ['an unknown step', (r: string) => editBoth(r, 'F-02', 'step', 'S091')],
    ['a missing title', (r: string) => editBoth(r, 'F-02', 'title', '')],
    [
      'an accepted finding without a reason',
      (r: string) =>
        editJson(r, FINDINGS, (items) =>
          items.map((f) => (f.id === 'F-04' ? { ...f, reason: undefined } : f)),
        ),
    ],
    [
      'an accepted high finding with a reason the rule does not allow',
      (r: string) => editBoth(r, 'F-03', 'reason', 'we decided so'),
    ],
    [
      'a finding appearing twice',
      (r: string) => {
        editJson(r, FINDINGS, (items) => [...items, items[0]]);
      },
    ],
    [
      'an unknown field',
      (r: string) =>
        editJson(r, FINDINGS, (items) => items.map((f) => ({ ...f, owner: 'someone' }))),
    ],
  ])('fails on %s', (_what, change) => {
    expect(checkSchema(sample(change)).length).toBeGreaterThan(0);
  });

  it('accepts a high finding that needs an owner-approved contract change', () => {
    const root = sample((r) =>
      editBoth(r, 'F-03', 'reason', 'needs owner-approved contract change'),
    );
    expect(checkSchema(root)).toEqual([]);
  });

  it('fails when the lock differs from the findings', () => {
    const root = sample((r) =>
      editJson(r, LOCK, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, step: 'S089' } : f)),
      ),
    );
    expect(checkSchema(root)).toEqual([expect.stringContaining('F-02: step')]);
    const missing = sample((r) => editJson(r, LOCK, (items) => items.slice(1)));
    expect(checkSchema(missing)).toEqual([expect.stringContaining('F-01 is not locked')]);
  });

  it('fails on a proof of the threat model that is neither a test that exists nor a finding', () => {
    const noFile = sample((r) =>
      editText(r, THREAT_MODEL, (t) => t.replace('proofs/handoff.txt', 'proofs/gone.txt')),
    );
    expect(checkSchema(noFile)).toEqual([expect.stringContaining('proofs/gone.txt')]);
    const noFinding = sample((r) => editText(r, THREAT_MODEL, (t) => t.replace('F-02', 'F-09')));
    expect(checkSchema(noFinding)).toEqual([expect.stringContaining('F-09 is no finding')]);
    const noTable = sample((r) =>
      editText(r, THREAT_MODEL, (t) => t.replace('| Proof |', '| Test |')),
    );
    expect(checkSchema(noTable)).toEqual([expect.stringContaining('no table')]);
  });

  it('fails without the findings file', () => {
    const root = sample((r) => rmSync(join(r, FINDINGS)));
    expect(checkSchema(root)).toContain(`${FINDINGS} is missing`);
  });
});

describe('findings --closed', () => {
  it('passes when every finding of the step names a test that contains its id', () => {
    expect(checkClosed(valid, 'S089')).toEqual([]);
  });

  it('fails without closedBy, with a missing file, or with a file that does not name the id', () => {
    expect(checkClosed(valid, 'S090')).toEqual(['F-02: no closedBy']);
    const gone = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, closedBy: 'proofs/gone.txt' } : f)),
      ),
    );
    expect(checkClosed(gone, 'S090')).toEqual([expect.stringContaining('does not exist')]);
    const silent = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, closedBy: 'proofs/session.txt' } : f)),
      ),
    );
    expect(checkClosed(silent, 'S090')).toEqual([expect.stringContaining('does not name F-02')]);
  });

  it('fails when anything but closedBy differs from the lock', () => {
    const fixChanged = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-01' ? { ...f, fix: 'something easier' } : f)),
      ),
    );
    expect(checkClosed(fixChanged, 'S089')).toEqual([expect.stringContaining('F-01: fix')]);
    const severityChanged = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-01' ? { ...f, severity: 'low' } : f)),
      ),
    );
    expect(checkClosed(severityChanged, 'S089')).toEqual([
      expect.stringContaining('F-01: severity'),
    ]);
  });

  it('takes only S089 and S090', () => {
    expect(checkClosed(valid, 'accepted')).toEqual([expect.stringContaining('S089 or S090')]);
  });
});

describe('findings --inventory', () => {
  it('passes when every test path exists', () => {
    expect(checkInventory(valid)).toEqual([]);
  });

  it('fails on a test path that does not exist', () => {
    const root = sample((r) =>
      editText(r, INVENTORY, (t) => t.replace('proofs/session.txt', 'proofs/gone.txt')),
    );
    expect(checkInventory(root)).toEqual([
      expect.stringContaining('proofs/gone.txt does not exist'),
    ]);
  });

  it('fails on a row without a test, on a second table and on more than 80 lines', () => {
    const empty = sample((r) => editText(r, INVENTORY, (t) => t.replace('| no test |', '|  |')));
    expect(checkInventory(empty)).toEqual([expect.stringContaining('has no test')]);
    const two = sample((r) =>
      editText(r, INVENTORY, (t) => `${t}\n| a | b |\n| --- | --- |\n| c | d |\n`),
    );
    expect(checkInventory(two)).toContain(`${INVENTORY} must hold one table, it holds 2`);
    const long = sample((r) => editText(r, INVENTORY, (t) => `${t}${'\n'.repeat(80)}`));
    expect(checkInventory(long)).toEqual([expect.stringContaining('at most 80')]);
  });

  it('holds for the inventory of this repository', () => {
    expect(checkInventory()).toEqual([]);
  });
});

describe('the command line', () => {
  it('reads an optional root and one mode', () => {
    expect(parseArgs(['--closed', 'S089'])).toMatchObject({ mode: 'closed', step: 'S089' });
    expect(parseArgs(['/x', '--inventory'])).toMatchObject({ root: '/x', mode: 'inventory' });
  });

  it('exits 0 on the valid sample and 1 with its report on a failure', () => {
    const tool = join(import.meta.dirname, '..', '..', 'findings.mjs');
    const ok = spawnSync('node', [tool, valid, '--schema'], { encoding: 'utf8' });
    expect(ok.status, ok.stderr).toBe(0);
    const failed = spawnSync('node', [tool, valid, '--closed', 'S090'], { encoding: 'utf8' });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('findings check failed');
    const usage = spawnSync('node', [tool, valid], { encoding: 'utf8' });
    expect(usage.status).toBe(1);
  });
});
