// What visitors report of a website, in SQL (migration 4565; step TWS12S07a): who may write and read
// `platform.site_reports`, what a row takes, that one command is stored once, also when it comes many
// times at once, and that a report never stands at a tenant the site does not belong to.
// The function is called as erp_client; the table is read as erp_migrator, for this file's own
// tenants only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SiteReportInput, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/index.ts';
import { createTestTenant, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const asMigrator = (text: string, params: unknown[] = []): Promise<Row[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const api = platformApi('client');
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );

const report = (over: Partial<SiteReportInput> = {}): SiteReportInput => ({
  id: newId(),
  commandId: newId(),
  versionId: newId(),
  private: false,
  page: 'home',
  reason: 'fraud',
  text: 'A made-up report',
  email: null,
  suspect: false,
  newSender: true,
  ...over,
});
const rowsOf = (siteId: string): Promise<Row[]> =>
  asMigrator('select * from platform.site_reports where site_id = $1::uuid order by at, id', [
    siteId,
  ]);

/** A site of the tenant, for which it has a name. */
async function siteOf({ tenantId }: TestTenant): Promise<string> {
  const siteId = newId();
  await asMigrator(
    `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
     values ($1, $2::uuid, $3::uuid, 'custom', 'active', now())`,
    [`r${siteId.replaceAll('-', '')}.example.test`, tenantId, siteId],
  );
  return siteId;
}

let a: TestTenant;
let b: TestTenant;
let siteOfA: string;
let siteOfB: string;
beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
  [siteOfA, siteOfB] = await Promise.all([siteOf(a), siteOf(b)]);
});
afterAll(async () => {
  const own = [[a.tenantId, b.tenantId]];
  await asMigrator('delete from platform.site_reports where tenant_id = any($1::uuid[])', own);
  await asMigrator('delete from platform.site_domains where tenant_id = any($1::uuid[])', own);
});

describe('platform.site_reports', () => {
  it('erp_client holds no privilege on the table (42501)', async () => {
    for (const text of [
      'select 1 from platform.site_reports',
      'select text from platform.site_reports',
      `insert into platform.site_reports
         (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, suspect, new_sender)
       select g, g, g, g, g, false, 'home', 'fraud', 'x', false, false from gen_random_uuid() g`,
      `update platform.site_reports set state = 'open' where false`,
      'delete from platform.site_reports where false',
      'truncate platform.site_reports',
    ]) {
      const refused = await refusal(withConn('client', 'platform', (c) => c.query(text)));
      expect(refused, text).toMatch(/^42501:/);
    }
  });

  it('is done with a time and a person, both or neither, and a note only then', async () => {
    const one = report();
    await api.site_report_put(a.tenantId, siteOfA, one);
    const set = (to: string) =>
      refusal(asMigrator(`update platform.site_reports set ${to} where id = $1::uuid`, [one.id]));
    for (const to of [
      `state = 'done'`,
      `state = 'done', done_at = now()`,
      `done_at = now(), done_by = gen_random_uuid()`,
      `note = 'early'`,
      `state = 'gone'`,
    ]) {
      expect(await set(to), to).toMatch(/^23514:/);
    }
    expect(
      await set(`state = 'done', done_at = now(), done_by = gen_random_uuid(), note = 'read'`),
    ).toBe('ok');
  });
});

describe('site_report_put', () => {
  it('stores what it is given, open, at the clock of the database', async () => {
    const one = report({
      private: true,
      email: 'visitor@example.test',
      suspect: true,
      newSender: false,
    });
    const siteId = await siteOf(a);
    expect(await api.site_report_put(a.tenantId, siteId, one)).toBe(true);
    expect(await rowsOf(siteId)).toEqual([
      {
        id: one.id,
        command_id: one.commandId,
        tenant_id: a.tenantId,
        site_id: siteId,
        version_id: one.versionId,
        private: true,
        page: 'home',
        reason: 'fraud',
        text: one.text,
        email: 'visitor@example.test',
        suspect: true,
        new_sender: false,
        state: 'open',
        at: expect.any(Date),
        done_at: null,
        done_by: null,
        note: null,
      },
    ]);
  });

  it('stores one command once, whatever comes with it the second time, and eight at once', async () => {
    const siteId = await siteOf(a);
    const commandId = newId();
    expect(await api.site_report_put(a.tenantId, siteId, report({ commandId }))).toBe(true);
    const before = await rowsOf(siteId);
    const other = report({ commandId, text: 'Other words', reason: 'other' });
    expect(await api.site_report_put(a.tenantId, siteId, other)).toBe(false);
    expect(await api.site_report_put(b.tenantId, siteOfB, other)).toBe(false);
    expect(await rowsOf(siteId)).toEqual(before);

    const again = newId();
    const answers = await Promise.all(
      Array.from({ length: 8 }, () =>
        api.site_report_put(a.tenantId, siteId, report({ commandId: again })),
      ),
    );
    expect(answers.filter(Boolean)).toHaveLength(1);
    expect(await rowsOf(siteId)).toHaveLength(2);
  });

  it('refuses a pair of tenant and site without a name, and writes nothing', async () => {
    const before = [...(await rowsOf(siteOfA)), ...(await rowsOf(siteOfB))];
    const unnamed = newId();
    for (const [tenantId, siteId] of [
      [a.tenantId, siteOfB],
      [b.tenantId, siteOfA],
      [a.tenantId, unnamed],
      [newId(), siteOfA],
      [null as unknown as string, siteOfA],
      [a.tenantId, null as unknown as string],
    ] as const) {
      await expect(api.site_report_put(tenantId, siteId, report())).rejects.toMatchObject({
        code: 'SITE_NOT_FOUND',
      });
    }
    expect([...(await rowsOf(siteOfA)), ...(await rowsOf(siteOfB))]).toEqual(before);
    expect(await rowsOf(unnamed)).toEqual([]);
  });

  it('takes each reason, and 1 to 2,000 characters as people count them', async () => {
    const siteId = await siteOf(a);
    const reasons = [
      ...(['false_identity', 'asks_for_secrets', 'fraud', 'illegal', 'harmful'] as const),
      ...(['copied', 'other'] as const),
    ];
    for (const reason of reasons) {
      expect(await api.site_report_put(a.tenantId, siteId, report({ reason }))).toBe(true);
    }
    expect(await api.site_report_put(a.tenantId, siteId, report({ text: '😀'.repeat(2000) }))).toBe(
      true,
    );
    const wrong: Partial<SiteReportInput>[] = [
      { reason: 'dull' as 'other' },
      { text: '' },
      { text: 'x'.repeat(2001) },
      { email: '' },
      { email: `${'x'.repeat(251)}@a.b` },
      { page: 'https://shop.example.test/' },
      { page: '' },
      { text: null as unknown as string },
      { versionId: null as unknown as string },
      { newSender: null as unknown as boolean },
    ];
    for (const over of wrong) {
      const refused = await refusal(api.site_report_put(a.tenantId, siteId, report(over)));
      expect(refused, JSON.stringify(over).slice(0, 60)).toMatch(/^(23514|23502):/);
    }
    expect(await rowsOf(siteId)).toHaveLength(reasons.length + 1);
  });
});
