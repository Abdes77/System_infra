// The workspace `fjord` of the browser suite: exactly its three keys by override (`ai.chat` comes
// with its plan), the button workflow "Close the task", made once, and a role `viewer` that changes
// nothing and does not see the amount of a deal.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigStack,
  FEATURES,
  parseConfigDoc,
  stackIssues,
} from '../../packages/config/src/index.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { createTestTenant, purgeTenant, withConn } from '../../packages/db/src/testing.ts';
import { connectSeed } from './connect.mjs';
import { FJORD_FEATURES, fjordOps, switchOnFjordFeatures } from './index.mjs';
import { STANDARD_PLAN } from './platform.mjs';
import { readTemplate, templatesDir } from './templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const doc = parseConfigDoc(crm.doc);
const objectOf = (kind: string, key: string, typeId?: string) => {
  const found = doc.objects.find(
    (o) =>
      o.kind === kind &&
      o.key === key &&
      (typeId === undefined || (o as { body: { typeId?: string } }).body.typeId === typeId),
  ) as { id: string; body: Record<string, unknown> } | undefined;
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found;
};

const overridesOf = (tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('select features from platform.tenant_overrides where tenant_id = $1::uuid', [
      tenantId,
    ]),
  );

describe('seed fjord: the features', () => {
  it('has exactly these keys by override, each known to the platform; a second call changes nothing', async () => {
    const wanted = { 'ai.history': true, 'ai.actions': true, 'workflows.core': true };
    const known = new Set(FEATURES.map((f) => f.key));
    expect(FJORD_FEATURES.filter((key: string) => !known.has(key))).toEqual([]);

    const tenant = await createTestTenant();
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      expect(await switchOnFjordFeatures(sql, tenant.tenantId)).toBe(true);
      expect(await overridesOf(tenant.tenantId)).toEqual([{ features: wanted }]);
      expect(await switchOnFjordFeatures(sql, tenant.tenantId)).toBe(false);
      expect(await overridesOf(tenant.tenantId)).toEqual([{ features: wanted }]);
    } finally {
      await sql.end({ timeout: 5 });
      await purgeTenant(tenant.tenantId);
    }
  });

  it('gets ai.chat from the plan standard, which has none of the three', () => {
    expect(STANDARD_PLAN.features).toContain('ai.chat');
    expect(STANDARD_PLAN.features.filter((key) => FJORD_FEATURES.includes(key))).toEqual([]);
  });
});

describe('seed fjord: the workflow "Close the task"', () => {
  const run = (existing: unknown[] = []) => fjordOps({ existing, template: doc.objects, newId });

  it('is an enabled button on task for every role that sets done as the person who starts it', () => {
    const [op, ...more] = run();
    expect(more).toEqual([]);
    const task = objectOf('record_type', 'task').id;
    const done = objectOf('field', 'done', task).id;
    const { start } = (op as unknown as { object: { body: { start: string } } }).object.body;
    expect(op).toEqual({
      op: 'add',
      object: {
        id: expect.any(String),
        kind: 'workflow',
        key: 'x_close_task',
        body: {
          name: { en: 'Close the task' },
          enabled: true,
          trigger: { kind: 'button', typeId: task }, // no `roles`: every role
          runAs: { kind: 'trigger' },
          start,
          steps: [
            {
              id: start,
              type: 'updateRecord',
              target: { kind: 'trigger' },
              values: { [done]: { formula: 'TRUE' } },
            },
          ],
        },
      },
    });
    const layers = [{ templateId: crm.id, version: 1, doc }];
    const own = { schemaVersion: doc.schemaVersion, objects: [{ rev: 1, ...op?.object }] };
    expect(stackIssues({ layers, doc: own } as unknown as ConfigStack)).toEqual([]);
  });

  it('is not made again when the key exists', () => {
    const made = run().map((o) => ({ rev: 1, ...o.object }));
    expect(run(made)).toEqual([]);
  });
});

describe('seed fjord: the role viewer', () => {
  it('may change nothing and does not see the amount of a deal', () => {
    const { body } = objectOf('role', 'viewer') as unknown as {
      body: { rules: Record<string, { fields?: Record<string, string> }> };
    };
    for (const rule of Object.values(body.rules)) {
      expect(Object.keys(rule).filter((k) => k !== 'read' && k !== 'fields')).toEqual([]);
    }
    const deal = objectOf('record_type', 'deal').id;
    const amount = objectOf('field', 'amount', deal).id;
    expect(body.rules[deal]?.fields?.[amount]).toBe('hidden');
  });
});
