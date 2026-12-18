// The no-crm-code check: the vendor API files of TINTS04 (the adapters folder and three connector
// types) may name the vendors' objects; the same text anywhere else, including look-alike paths,
// still fails it with the path and the line.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'no-crm-code.mjs');
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'no-crm-code');
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

const run = (at = root) => spawnSync('node', [script, at], { encoding: 'utf8' });
/** The error lines of a failed run, without their indent. */
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());

// Vendor vocabulary as both strings and identifiers, as a HubSpot or GoHighLevel adapter writes it.
const vendorText =
  "export const objects = ['contact', 'company', 'deal', 'companies'];\n" +
  'export function contact(deal: { company: string }) {\n  return deal.company;\n}\n';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'no-crm-code-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('no-crm-code check', () => {
  it('passes the vendor words in the excepted adapters folder and the three connector types', () => {
    const allowed = [
      'packages/server/src/integrations/adapters/hubspot.ts',
      'packages/server/src/integrations/adapters/nested/gohighlevel.ts',
      'packages/server/src/connectors/types/hubspot.ts',
      'packages/server/src/connectors/types/gohighlevel.ts',
      'packages/server/src/connectors/types/housecall-pro.ts',
    ];
    for (const rel of allowed) put(rel, vendorText);
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^no-crm-code ok: \d+ files/);
    expect(r.status).toBe(0);
  });

  it('fails the same text one folder up, in look-alike names and in tests', () => {
    put('packages/server/src/integrations/adapters/hubspot.ts', vendorText);
    const nearMisses = [
      'packages/server/src/integrations/plan.ts',
      'packages/server/src/integrations/adapters-x/a.ts',
      'packages/server/src/integrations/adapters.ts',
      'packages/server/src/integrations/adapters/hubspot.test.ts',
      'packages/server/src/integrations/adapters/__tests__/a.ts',
      'packages/server/src/connectors/types/hubspot2.ts',
      'packages/server/src/connectors/types/hubspot.tsx',
      'packages/server/src/connectors/types/http.ts',
      'packages/server/src/connectors/types/x/hubspot.ts',
      'packages/server/src/connectors/hubspot.ts',
      'packages/other/src/integrations/adapters/hubspot.ts',
      'packages/other/src/connectors/types/hubspot.ts',
      'apps/client/src/connectors/types/gohighlevel.ts',
    ];
    for (const rel of nearMisses) put(rel, vendorText);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('no-crm-code check failed');
    const hit = errorLines(r.stderr);
    expect([...new Set(hit.map((l) => l.split(':')[0]))].sort()).toEqual([...nearMisses].sort());
    expect(hit).toContain(
      'packages/server/src/integrations/adapters-x/a.ts:1: the word "contact" in a string',
    );
    expect(hit).toContain(
      'packages/server/src/connectors/types/hubspot2.ts:2: the identifier "deal"',
    );
  });

  // Each fixture of the self-test fails with its own hit and nothing else: the self-test only
  // checks that the report contains the fixture's `expect.txt`.
  it('fails each fixture for its expected hit only', () => {
    const cases = readdirSync(fixtures, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(cases.map((c) => c.name)).toEqual(
      expect.arrayContaining(['integrations-elsewhere', 'connector-other']),
    );
    for (const c of cases) {
      const r = run(join(fixtures, c.name));
      expect(r.status, c.name).toBe(1);
      const expected = readFileSync(join(fixtures, c.name, 'expect.txt'), 'utf8').trim();
      expect(
        errorLines(r.stderr).map((l) => l.replace(/^[^:]+:\d+: /, '')),
        c.name,
      ).toEqual([expected]);
    }
  });
});
