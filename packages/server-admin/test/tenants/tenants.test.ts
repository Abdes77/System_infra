// `tenants.*` of the staff API (step S071): list with search and paging, the detail of a tenant,
// creation (the owner user found or made, then the same `provision` as a paid signup), and close.
// `support` reads but may not create or close.
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

useOwnDatabase();

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

const app = staffApp();

interface Summary {
  id: string;
  name: string;
  subdomain: string;
  status: string;
  planKey: string;
}
interface Detail extends Summary {
  planName: string;
  hostnames: { hostname: string; kind: string; status: string; url: string }[];
  billing: { locked: boolean; graceDays: number; pastDueSince: string | null };
  members: { userId: string; email: string }[];
  config: { version: number; pins: { key: string; version: number }[] } | null;
}

/** The standard plan and the newest CRM template, as provisioning needs them. */
async function prepare(): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  const actor = { userId: null, staffId: null, requestId: 'tenants-tests' };
  await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
}

const usersWith = async (email: string): Promise<number> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from auth."user" where email = $1', [email]),
    )
  ).length;

describe('tenants', () => {
  let owner: StaffTestSession;
  let support: StaffTestSession;

  beforeAll(async () => {
    await prepare();
    owner = await signInStaff('owner');
    support = await signInStaff('support');
  });

  const create = (session: StaffTestSession, input: Record<string, unknown>) =>
    app.call('tenants.create', input, session.cookie);
  const input = (extra: Record<string, unknown> = {}) => {
    const subdomain = unique('t');
    return {
      name: `Company ${subdomain}`,
      subdomain,
      ownerEmail: `${unique('owner')}@example.test`,
      planKey: 'standard',
      ...extra,
    };
  };
  const get = async (session: StaffTestSession, tenantId: string) =>
    (await app.call('tenants.get', { tenantId }, session.cookie)).data as Detail;

  it('creates a tenant for an owner no user exists for yet, who is its only member', async () => {
    const given = input();
    expect(await usersWith(given.ownerEmail)).toBe(0);
    const res = await create(owner, given);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const made = res.data as Summary;
    expect(made).toMatchObject({
      name: given.name,
      subdomain: given.subdomain,
      status: 'active',
      planKey: 'standard',
    });
    expect(await usersWith(given.ownerEmail)).toBe(1);

    const detail = await get(owner, made.id);
    expect(detail.members.map((m) => m.email)).toEqual([given.ownerEmail]);
    expect(detail.planName).toEqual(expect.any(String));
    expect(detail.planName).not.toBe('');
    expect(detail.hostnames[0]).toMatchObject({
      hostname: `${given.subdomain}.erp.test`,
      kind: 'subdomain',
      status: 'active',
    });
    expect(detail.hostnames[0]?.url).toBe(`https://${given.subdomain}.erp.test`);
    expect(detail.billing).toMatchObject({ locked: false, graceDays: 14, pastDueSince: null });
    expect(detail.config).toMatchObject({ version: 1, pins: [{ key: 'crm' }] });
    const crm = await platformApi().latest_template('crm');
    expect(detail.config?.pins[0]?.version).toBe(crm?.version);
  });

  it('reuses the user of an address that exists, and makes no second one', async () => {
    const given = input();
    const first = (await create(owner, given)).data as Summary;
    const second = await create(owner, input({ ownerEmail: given.ownerEmail.toUpperCase() }));
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    const a = await get(owner, first.id);
    const b = await get(owner, (second.data as Summary).id);
    expect(a.members).toHaveLength(1);
    expect(b.members).toHaveLength(1);
    expect(b.members[0]?.userId).toBe(a.members[0]?.userId);
    expect(await usersWith(given.ownerEmail)).toBe(1);
  });

  it('audits the creation with the subdomain as target', async () => {
    const given = input();
    expect((await create(owner, given)).status).toBe(200);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        'select action, target from platform.staff_audit where staff_id = $1 and target = $2',
        [owner.staffId, `subdomain:${given.subdomain}`],
      ),
    );
    expect(rows).toEqual([{ action: 'tenants.create', target: `subdomain:${given.subdomain}` }]);
  });

  it('refuses a bad name, address, subdomain or plan with 422 and makes no user', async () => {
    const taken = input();
    expect((await create(owner, taken)).status).toBe(200);
    const cases: [Record<string, unknown>, string][] = [
      [{ name: '  ' }, 'name'],
      [{ ownerEmail: 'not an address' }, 'ownerEmail'],
      [{ subdomain: 'a' }, 'subdomain'],
      [{ subdomain: 'Bad_Name' }, 'subdomain'],
      [{ subdomain: 'admin' }, 'subdomain'],
      [{ subdomain: taken.subdomain }, 'subdomain'],
      [{ planKey: 'no-such-plan' }, 'planKey'],
    ];
    for (const [extra, path] of cases) {
      const given = input(extra);
      const res = await create(owner, given);
      expect(res.status, JSON.stringify(extra)).toBe(422);
      expect(JSON.stringify(res.data)).toContain(`"${path}"`);
      expect(await usersWith(given.ownerEmail)).toBe(0);
    }
  });

  it('refuses the name of a deleted workspace as that of a living one, and makes no user', async () => {
    const living = input();
    expect((await create(owner, living)).status).toBe(200);
    const gone = unique('t');
    const id = crypto.randomUUID();
    const certificate = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    await certificate(
      `insert into platform.deletion_certificates
         (tenant_id, operation_id, name, subdomain, deleted_at, rows, files_removed, retained)
       values ($1::uuid, $1::uuid, 'Gone', $2, now(), '{}', 0, '[]')`,
      [id, gone],
    );
    try {
      const answers = [];
      for (const subdomain of [living.subdomain, gone]) {
        const given = input({ subdomain });
        const { status, data } = await create(owner, given);
        answers.push({ status, data });
        expect(await usersWith(given.ownerEmail)).toBe(0);
      }
      expect(answers[1]).toEqual(answers[0]);
      expect(answers[0]?.status).toBe(422);
      // Given free by staff: the workspace is made.
      await certificate(
        'update platform.deletion_certificates set name_freed_at = now() where tenant_id = $1::uuid',
        [id],
      );
      expect((await create(owner, input({ subdomain: gone }))).status).toBe(200);
    } finally {
      await certificate('delete from platform.deletion_certificates where tenant_id = $1::uuid', [
        id,
      ]);
    }
  });

  it('lists tenants with search and paging', async () => {
    // Paging is read over this test's own two tenants: other test files create tenants at the
    // same time, and a tenant created between the two page reads would shift the whole list.
    const tag = unique('page');
    const a = input({ name: `Findable ${tag} ${unique('x')}` });
    const b = input({ name: `Findable ${tag} ${unique('y')}` });
    await create(owner, a);
    await create(owner, b);
    const hit = await app.call('tenants.list', { search: a.subdomain }, owner.cookie);
    expect(hit.data).toMatchObject({ total: 1, tenants: [{ subdomain: a.subdomain }] });
    const byName = (await app.call('tenants.list', { search: 'findable' }, owner.cookie)).data as {
      total: number;
    };
    expect(byName.total).toBeGreaterThanOrEqual(2);
    const nothing = await app.call('tenants.list', { search: '%' }, owner.cookie);
    expect(nothing.data).toMatchObject({ total: 0, tenants: [] });
    const page = async (offset: number) =>
      (await app.call('tenants.list', { search: tag, limit: 1, offset }, owner.cookie)).data as {
        tenants: Summary[];
        total: number;
      };
    const [page1, page2] = [await page(0), await page(1)];
    expect(page1.tenants).toHaveLength(1);
    expect(page2.tenants).toHaveLength(1);
    expect(page1.tenants[0]?.id).not.toBe(page2.tenants[0]?.id);
    expect(page1.total).toBe(2);
  });

  it('lists the plans', async () => {
    const res = await app.call('tenants.plans', undefined, support.cookie);
    expect(res.status).toBe(200);
    const { plans } = res.data as { plans: { key: string; name: string }[] };
    expect(plans.map((p) => p.key)).toContain('standard');
  });

  it('puts no new tenant on a retired plan, and marks such a plan in the list', async () => {
    const key = unique('old');
    await withConn('migrator', 'platform', (c) =>
      c.query(`insert into platform.plans (key, name, status) values ($1, 'Old', 'retired')`, [
        key,
      ]),
    );
    try {
      const { data } = await app.call('tenants.plans', undefined, support.cookie);
      const { plans } = data as { plans: { key: string; retired?: true }[] };
      expect(plans.find((p) => p.key === key)?.retired).toBe(true);
      expect(plans.find((p) => p.key === 'standard')).not.toHaveProperty('retired');
      const subdomain = unique('re');
      const input = { name: 'X', subdomain, ownerEmail: `${subdomain}@example.test`, planKey: key };
      const res = await app.call('tenants.create', input, owner.cookie);
      expect(res.status).toBe(422);
      expect(res.data).toMatchObject({
        data: { issues: [{ path: 'planKey', code: 'plan_retired' }] },
      });
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.plans where key = $1', [key]),
      );
    }
  });

  it('answers 404 for an unknown tenant and 422 for an id that is none', async () => {
    expect(
      (await app.call('tenants.get', { tenantId: crypto.randomUUID() }, owner.cookie)).status,
    ).toBe(404);
    expect((await app.call('tenants.get', { tenantId: 'x' }, owner.cookie)).status).toBe(422);
  });

  it('closes a tenant, audited, and the host then resolves as closed', async () => {
    const made = (await create(owner, input())).data as Summary;
    const res = await app.call('tenants.close', { tenantId: made.id }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ id: made.id, status: 'closed' });
    expect((await get(owner, made.id)).status).toBe('closed');
    const ref = await platformApi().resolve_host(`${made.subdomain}.erp.test`);
    expect(ref?.status).toBe('closed');
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select action from platform.staff_audit where staff_id = $1 and target = $2', [
        owner.staffId,
        `tenant:${made.id}`,
      ]),
    );
    expect(rows).toEqual([{ action: 'tenants.close' }]);
    const unknown = await app.call(
      'tenants.close',
      { tenantId: crypto.randomUUID() },
      owner.cookie,
    );
    expect(unknown.status).toBe(404);
  });

  it('sets closed_at when the tenant becomes closed and keeps it when it already is (T11FS06)', async () => {
    const made = (await create(owner, input())).data as Summary;
    const closedAt = async (): Promise<string | null> =>
      (
        await withConn('migrator', 'platform', (c) =>
          c.query<{ closed_at: string | null }>(
            'select closed_at::text as closed_at from platform.tenants where id = $1',
            [made.id],
          ),
        )
      )[0]?.closed_at ?? null;
    expect(await closedAt()).toBeNull();
    expect((await app.call('tenants.close', { tenantId: made.id }, owner.cookie)).status).toBe(200);
    const first = await closedAt();
    expect(first).not.toBeNull();
    expect((await app.call('tenants.close', { tenantId: made.id }, owner.cookie)).status).toBe(200);
    expect(await closedAt()).toBe(first);
    // Reopened (planted: there is no reopen procedure) with its old time, then closed again.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenants set status = 'active', closed_at = now() - interval '40 days'
          where id = $1`,
        [made.id],
      ),
    );
    expect((await app.call('tenants.close', { tenantId: made.id }, owner.cookie)).status).toBe(200);
    const again = await closedAt();
    expect(Date.parse(again as string)).toBeGreaterThanOrEqual(Date.parse(first as string));
  });

  it('lets support read but not create or close', async () => {
    const made = (await create(owner, input())).data as Summary;
    expect((await app.call('tenants.list', {}, support.cookie)).status).toBe(200);
    expect((await get(support, made.id)).id).toBe(made.id);
    const given = input();
    expect((await create(support, given)).status).toBe(403);
    expect(await usersWith(given.ownerEmail)).toBe(0);
    expect((await app.call('tenants.close', { tenantId: made.id }, support.cookie)).status).toBe(
      403,
    );
    expect((await get(owner, made.id)).status).toBe('active');
  });
});
