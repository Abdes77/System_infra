// tools/config/hidden-reads.ts: the published definitions that read a field hidden from some role.
// `hiddenReads` on a configuration of each kind, and the command on one tenant (`--tenant`; without
// it the command takes every active tenant of the target), which only reads.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hiddenReads } from '../../../packages/config/src/hidden-reads.ts';
import { effectiveConfig } from '../../../packages/config/src/index.ts';
import { commitVersion, listVersions } from '../../../packages/config/src/server/store.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import {
  createTestTenant,
  purgeTenant,
  type TestTenant,
} from '../../../packages/db/src/testing.ts';
import { parseArgs, runHiddenReads } from '../hidden-reads.ts';

const id = (n: number): string => `0190f820-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, NAME, SECRET, COPY, SHOWN, RULE] = [1, 2, 3, 4, 5, 6].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const [SEES, LESS, RICH] = [11, 12, 13].map(id) as [string, string, string];
const en = (text: string) => ({ en: text });
const field = (fieldId: string, key: string, more = {}) => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: TYPE, name: en(key), order: 1, type: 'text', ...more },
});
const role = (roleId: string, key: string, rule: object) => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(key), grants: {}, rules: { [TYPE]: rule } },
});
const hides = { fields: { [SECRET]: 'hidden' } };
const when = { v: 1, root: { op: 'eq', left: { field: SECRET }, right: { value: 'x' } } };
const DOC = {
  schemaVersion: 1,
  objects: [
    {
      id: TYPE,
      kind: 'record_type',
      key: 'x_thing',
      rev: 1,
      body: {
        name: en('Thing'),
        pluralName: en('Things'),
        storage: 'json',
        rules: [{ id: RULE, check: 'ISBLANK(x_secret)', message: en('No') }],
      },
    },
    field(NAME, 'x_name', { defaultValue: { formula: '"new"' } }),
    field(SECRET, 'x_secret'),
    field(COPY, 'x_copy', { defaultValue: { formula: 'x_secret' } }),
    field(SHOWN, 'x_shown', { showWhen: { formula: 'ISBLANK(x_secret)' } }),
    role(SEES, 'x_sees', { read: { allow: true } }),
    role(LESS, 'x_less', { read: { allow: true }, ...hides }),
    role(RICH, 'x_rich', { read: { allow: true, when }, ...hides }),
  ],
};
const FOUND = [
  { objectId: TYPE, kind: 'rule', path: `rules.${RULE}`, hiddenFrom: ['x_less', 'x_rich'] },
  { objectId: COPY, kind: 'default', path: 'defaultValue', hiddenFrom: ['x_less', 'x_rich'] },
  { objectId: SHOWN, kind: 'showWhen', path: 'showWhen', hiddenFrom: ['x_less', 'x_rich'] },
  { objectId: RICH, kind: 'condition', path: `rules.${TYPE}.read`, hiddenFrom: ['x_less'] },
];

describe('tools/config/hidden-reads.ts', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
    await commitVersion(
      getTenantDb(tenant.tenantId),
      { userId: null, staffId: null, requestId: 'hidden-reads' },
      { source: 'provision', expectedVersion: null, pins: [], doc: DOC },
    );
  });
  afterAll(() => purgeTenant(tenant.tenantId));

  it('lists each definition with the roles it reads past', () => {
    expect(hiddenReads(effectiveConfig({ layers: [], doc: DOC }))).toEqual(FOUND);
    const shown = { ...DOC, objects: DOC.objects.filter((o) => o.id !== LESS && o.id !== RICH) };
    expect(hiddenReads(effectiveConfig({ layers: [], doc: shown }))).toEqual([]);
  });

  it('reads its command line and refuses anything else', () => {
    expect(parseArgs([])).toEqual({ tenantId: null, target: undefined });
    expect(parseArgs(['--tenant', 'abc', '--target', 'dev'])).toEqual({
      tenantId: 'abc',
      target: 'dev',
    });
    for (const argv of [['--tenant'], ['--fix'], ['abc'], ['--tenant', '--target=dev']]) {
      expect(() => parseArgs(argv), argv.join(' ')).toThrow(/usage/);
    }
  });

  it('prints one line per definition of the tenant, without a formula or a label, and writes nothing', async () => {
    const db = getTenantDb(tenant.tenantId);
    const before = await listVersions(db);
    const lines: string[] = [];
    const command = { tenantId: tenant.tenantId, target: undefined };
    expect(await runHiddenReads(command, (line) => lines.push(line))).toBe(0);
    expect(lines).toEqual([
      ...FOUND.map(
        (f) =>
          `${tenant.tenantId}: ${f.kind} objects.${f.objectId} ${f.path}, hidden from ${f.hiddenFrom.join(' ')}`,
      ),
      'hidden reads: 4 definition(s) in 1 tenant(s) read a field hidden from some role (1 checked, 0 failed)',
    ]);
    expect(await listVersions(db)).toEqual(before);
  });
});
