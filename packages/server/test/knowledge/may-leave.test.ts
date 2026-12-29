// What may leave (step TWS5S04; Q45.505): the seven readers at the three settings, the row of
// `tenant.module_settings` as it can be found, one tenant's setting never another's, and the
// setting written through `settings.module.set`.
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UnknownKnowledgeReaderError } from '../../src/knowledge/errors.ts';
import { type MayLeave, mayLeave, mayLeaveAt, readAiSends } from '../../src/knowledge/may-leave.ts';
import * as readers from '../../src/knowledge/readers.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { asMigrator, freshTenant, storedRow } from '../settings-module/fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SENDS: readonly AiSends[] = ['off', 'public', 'all'];
/** Per reader what it may be given at `off`, `public`, `all`. */
const TABLE: [readers.KnowledgeReader, MayLeave, MayLeave, MayLeave][] = [
  [readers.websiteReader, 'nothing', 'public', 'public'],
  [readers.replyReader, 'nothing', 'public', 'public'],
  [readers.advertisingReader, 'nothing', 'public', 'public'],
  [readers.finderReader, 'nothing', 'public', 'public'],
  [readers.assistantReader, 'nothing', 'public', 'all'],
  [readers.searchReader, 'all', 'all', 'all'],
  [readers.extractReader, 'nothing', 'public', 'public'],
];

const given = (db: TenantDb) => Promise.all(TABLE.map(([reader]) => mayLeave(db, reader)));
const column = (sends: AiSends) => TABLE.map((row) => row[SENDS.indexOf(sends) + 1]);
/** A live row holding this value (a JSON null stays a JSON null, not an empty column). */
const put = (tenantId: string, value: unknown) =>
  asMigrator(
    tenantId,
    `insert into tenant.module_settings (tenant_id, module, key, value)
     values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)`,
    [tenantId, JSON.stringify(value)],
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mayLeaveAt', () => {
  it('has a row for every reader', () => {
    expect(TABLE.map(([reader]) => reader)).toEqual(readers.KNOWLEDGE_READERS);
  });

  it.each(SENDS)('at %s', (sends) => {
    expect(TABLE.map(([reader]) => mayLeaveAt(sends, reader))).toEqual(column(sends));
  });

  it('a public reader without a model gets the public facts at any setting', () => {
    const reader = { key: 'x', speaksTo: 'public', toModel: false } as const;
    expect(SENDS.map((sends) => mayLeaveAt(sends, reader))).toEqual(['public', 'public', 'public']);
  });
});

describe('mayLeave', () => {
  it.each(SENDS)('reads the stored setting %s', async (sends) => {
    const { db, tenantId } = await freshTenant();
    await put(tenantId, sends);
    expect(await db.read(readAiSends)).toBe(sends);
    expect(await given(db)).toEqual(column(sends));
  });

  it('is public without a row and after a reset', async () => {
    const { db, tenantId } = await freshTenant();
    expect(await db.read(readAiSends)).toBe('public');
    expect(await given(db)).toEqual(column('public'));
    await put(tenantId, 'off');
    await asMigrator(
      tenantId,
      `update tenant.module_settings set value = null, cleared_at = now(), version = version + 1
        where tenant_id = $1::uuid and module = 'knowledge' and key = 'ai.sends'`,
      [tenantId],
    );
    expect(await db.read(readAiSends)).toBe('public');
  });

  it.each([['everything'], ['ALL'], [true], [['all']], [{ value: 'all' }], [null]])(
    'is off for a live row holding %j, with a warning that has no value',
    async (value) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { db, tenantId } = await freshTenant();
      await put(tenantId, value);
      expect(await db.read(readAiSends)).toBe('off');
      expect(warn.mock.calls).toEqual([
        ['knowledge.ai_sends.invalid', { tenantId, module: 'knowledge', key: 'ai.sends' }],
      ]);
      expect(await mayLeave(db, readers.assistantReader)).toBe('nothing');
    },
  );

  it("never uses one tenant's setting for another", async () => {
    const [a, b] = [await freshTenant(), await freshTenant()];
    await put(a.tenantId, 'off');
    await put(b.tenantId, 'all');
    expect(await given(a.db)).toEqual(column('off'));
    expect(await given(b.db)).toEqual(column('all'));
    const c = await freshTenant();
    expect(await given(c.db)).toEqual(column('public'));
  });

  it('refuses a forged reader', async () => {
    const { db } = await freshTenant();
    for (const forged of [{ ...readers.searchReader }, 'search', undefined]) {
      await expect(mayLeave(db, forged as readers.KnowledgeReader)).rejects.toThrow(
        UnknownKnowledgeReaderError,
      );
    }
  });
});

describe('ai.sends through settings.module.set', () => {
  const app = testApp();
  let ws: Workspace;
  const set = (role: 'admin' | 'sales', value: unknown, expectedVersion: number | null) =>
    answer<{ version: number }>(
      app.as(ws.members[role].session, ws.host).call('settings.module.set', {
        module: 'knowledge',
        key: 'ai.sends',
        value,
        expectedVersion,
      }),
    );

  beforeAll(async () => {
    ws = await crmWorkspace();
    await grantFeatures(ws.tenantId, ['settings.module']);
  }, 180_000);

  it('is refused to a member, taken from an administrator, and in force', async () => {
    expect((await set('sales', 'all', null)).status).toBe(403);
    expect(await storedRow(ws.tenantId, 'knowledge', 'ai.sends')).toBeUndefined();

    expect((await set('admin', 'some', null)).status).toBe(422);
    const written = await set('admin', 'off', null);
    expect(written.status).toBe(200);
    expect(await mayLeave(ws.db, readers.replyReader)).toBe('nothing');

    expect((await set('sales', 'all', written.data.version)).status).toBe(403);
    expect(await ws.db.read(readAiSends)).toBe('off');
    expect((await set('admin', 'all', written.data.version)).status).toBe(200);
    expect(await mayLeave(ws.db, readers.assistantReader)).toBe('all');
  });
});
