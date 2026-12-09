// pnpm email:orphans (T09CS11): against the test platform database, rows planted in
// `platform.email_domains` and a fake provider that holds more domains; the listing names exactly
// the domains no row holds, `--remove` removes exactly those, and a second run finds none.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import { fakeEmailProvider } from '../../../packages/server/src/adapters/email-provider.ts';
import { seedTenant } from '../../../packages/server/src/testing.ts';
import { runOrphans } from '../orphans.mjs';

const RUN = newId().replaceAll('-', '').slice(-10);
const name = (label: string) => `${label}-${RUN}.example.test`;
let tenantId = '';

beforeAll(async () => {
  const t = await seedTenant({
    subdomain: `orph${RUN}`,
    plan: 'email-ops-test',
    users: [`owner-orph${RUN}@example.test`],
  });
  tenantId = t.tenantId;
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.email_domains (domain, tenant_id, provider)
       select unnest($1::text[]), $2::uuid, 'fake'`,
      [[name('held-one'), name('held-two')], tenantId],
    ),
  );
}, 60_000);

afterAll(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.email_domains where tenant_id = $1::uuid', [tenantId]),
  );
  await purgeTenant(tenantId);
});

describe('email:orphans', () => {
  // Domains of other tests' tenants may be held in the same database: the provider here holds
  // only the planted rows' domains and the orphans, so the listing is exact.
  it('lists exactly the domains no row holds, removes exactly those, and finds none after', async () => {
    const orphans = [name('orphan-a'), name('orphan-b'), name('Orphan-C').toUpperCase()];
    const provider = fakeEmailProvider({
      domains: [
        name('held-one'),
        orphans[0] as string,
        name('held-two'),
        orphans[1] as string,
        orphans[2] as string,
      ],
    });

    const listed: string[] = [];
    const first = await runOrphans({ provider, argv: [], log: (l) => listed.push(l) });
    expect(first.orphans).toEqual(orphans);
    expect(listed).toEqual([...orphans, 'orphans: 3']);
    // Listing alone removes nothing.
    expect((await provider.listDomains()).length).toBe(5);

    const removing: string[] = [];
    const second = await runOrphans({ provider, argv: ['--remove'], log: (l) => removing.push(l) });
    expect(second).toEqual({ orphans, removed: 3, failed: 0 });
    expect(removing).toEqual([
      ...orphans,
      'orphans: 3',
      ...orphans.map((o) => `removed ${o}`),
      'removed: 3',
    ]);
    expect((await provider.listDomains()).map((d) => d.domain)).toEqual([
      name('held-one'),
      name('held-two'),
    ]);

    const again: string[] = [];
    const third = await runOrphans({ provider, argv: ['--remove'], log: (l) => again.push(l) });
    expect(third).toEqual({ orphans: [], removed: 0, failed: 0 });
    expect(again).toEqual(['orphans: 0', 'removed: 0']);
  });

  it('counts a failed removal and goes on', async () => {
    const base = fakeEmailProvider({ domains: [name('bad-one'), name('bad-two')] });
    const provider = {
      ...base,
      removeDomain: async (id: string) => {
        if (id.includes('bad-one')) throw new Error('email: Resend answered 500');
        return base.removeDomain(id);
      },
    };
    const lines: string[] = [];
    const result = await runOrphans({ provider, argv: ['--remove'], log: (l) => lines.push(l) });
    expect(result).toMatchObject({ removed: 1, failed: 1 });
    expect(lines).toContain(`failed ${name('bad-one')}: email: Resend answered 500`);
    expect(lines).toContain(`removed ${name('bad-two')}`);
  });

  it('refuses an unknown argument', async () => {
    await expect(
      runOrphans({ provider: fakeEmailProvider(), argv: ['--all'], log: () => {} }),
    ).rejects.toThrow(/unknown argument/);
  });

  it('prints a count of 0 with the default fake provider', async () => {
    const saved = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    try {
      const lines: string[] = [];
      const result = await runOrphans({ argv: [], log: (l) => lines.push(l) });
      expect(result).toEqual({ orphans: [], removed: 0, failed: 0 });
      expect(lines).toEqual(['orphans: 0']);
    } finally {
      if (saved !== undefined) process.env.RESEND_API_KEY = saved;
    }
  });
});
