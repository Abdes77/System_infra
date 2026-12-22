// pnpm email:orphans (T09CS11): against the test platform database, rows planted in
// `platform.email_domains` and a fake provider that holds more domains; the listing names exactly
// the domains no row holds, `--remove` removes exactly those, and a second run finds none.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { purgeTenant, withConn } from '../../../packages/db/src/testing.ts';
import { fakeEmailProvider } from '../../../packages/server/src/adapters/email-provider.ts';
import { seedTenant } from '../../../packages/server/src/testing.ts';
import { adminPlatformUrl, isPlatformDomain, platformDomains, runOrphans } from '../orphans.mjs';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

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

  it("never lists or removes the platform's own sending domains", async () => {
    const env = {
      ...process.env,
      APP_DOMAIN: `app.${name('platform')}:3000`,
      FALLBACK_EMAIL_DOMAIN: name('Fallback'),
      EMAIL_FROM: `Platform <no-reply@send.${name('corp')}>`,
    };
    const own = [
      `app.${name('platform')}`, // APP_DOMAIN itself
      name('platform'), // the domain APP_DOMAIN lies under
      name('fallback'), // FALLBACK_EMAIL_DOMAIN
      `bounce.${name('fallback')}`, // a name under it, which no workspace may add
      `SEND.${name('corp')}`.toUpperCase(), // the domain of EMAIL_FROM, in the provider's spelling
    ];
    const orphan = name('really-orphan');
    const provider = fakeEmailProvider({ domains: [own[0], own[1], orphan, ...own.slice(2)] });
    const lines: string[] = [];
    const result = await runOrphans({
      provider,
      argv: ['--remove'],
      log: (l) => lines.push(l),
      env,
    });
    expect(result).toEqual({ orphans: [orphan], removed: 1, failed: 0 });
    expect(lines).toEqual([
      orphan,
      ...own.map((d) => `kept ${d} (the platform's own)`),
      'orphans: 1',
      `removed ${orphan}`,
      'removed: 1',
    ]);
    expect((await provider.listDomains()).map((d) => d.domain)).toEqual(own);
  });

  it("knows the platform's own names from the environment", () => {
    expect(
      platformDomains({
        APP_DOMAIN: ' App.Example.com:8443 ',
        FALLBACK_EMAIL_DOMAIN: 'mail.example.net.',
        EMAIL_FROM: '"Acme" <hello@Send.Example.org>',
      }),
    ).toEqual(['app.example.com', 'mail.example.net', 'send.example.org']);
    expect(platformDomains({ EMAIL_FROM: 'plain@example.org' })).toEqual(['example.org']);
    expect(platformDomains({})).toEqual([]);
    const names = ['app.example.com'];
    expect(isPlatformDomain('app.example.com', names)).toBe(true);
    expect(isPlatformDomain('x.app.example.com', names)).toBe(true);
    expect(isPlatformDomain('example.com', names)).toBe(true);
    expect(isPlatformDomain('notapp.example.com', names)).toBe(false);
    expect(isPlatformDomain('myapp.example.com.evil.test', names)).toBe(false);
    expect(isPlatformDomain('ple.com', names)).toBe(false);
    expect(isPlatformDomain('example.org', [])).toBe(false);
  });

  it('refuses --remove at a live provider while EMAIL_FROM is unset, and removes nothing', async () => {
    const base = fakeEmailProvider({ domains: [name('live-one')] });
    let removals = 0;
    const live = {
      ...base,
      name: 'resend' as const,
      removeDomain: async (id: string) => {
        removals += 1;
        return base.removeDomain(id);
      },
    };
    const env = { ...process.env, EMAIL_FROM: '  ' };
    await expect(
      runOrphans({ provider: live, argv: ['--remove'], log: () => {}, env }),
    ).rejects.toThrow(/EMAIL_FROM/);
    expect(removals).toBe(0);
    // Listing alone needs no EMAIL_FROM, and with it set the removal runs.
    const listed = await runOrphans({ provider: live, argv: [], log: () => {}, env });
    expect(listed.orphans).toEqual([name('live-one')]);
    const removed = await runOrphans({
      provider: live,
      argv: ['--remove'],
      log: () => {},
      env: { ...process.env, EMAIL_FROM: 'no-reply@platform.example.org' },
    });
    expect(removed).toEqual({ orphans: [name('live-one')], removed: 1, failed: 0 });
    expect(removals).toBe(1);
  });

  it('counts a domain whose row arrives while the provider is listed as held', async () => {
    // A workspace adds a domain while the tool runs: its row is written before the provider
    // registers it, so a listing that names it is followed by a read that finds its row.
    const racing = name('racing');
    const base = fakeEmailProvider({ domains: [racing, name('race-orphan')] });
    const provider = {
      ...base,
      listDomains: async () => {
        await withConn('migrator', 'platform', (c) =>
          c.query(
            `insert into platform.email_domains (domain, tenant_id, provider)
             values ($1, $2::uuid, 'fake') on conflict (domain) do nothing`,
            [racing, tenantId],
          ),
        );
        return base.listDomains();
      },
    };
    const result = await runOrphans({ provider, argv: ['--remove'], log: () => {} });
    expect(result).toEqual({ orphans: [name('race-orphan')], removed: 1, failed: 0 });
    expect((await base.listDomains()).map((d) => d.domain)).toEqual([racing]);
  });

  it("reads a live provider's rows only from the database the environment names", () => {
    const live = { ...fakeEmailProvider(), name: 'resend' as const };
    const urls = {
      ADMIN_PLATFORM_DATABASE_URL: 'postgres://admin@db.example.test/platform',
      ADMIN_TENANT_DATABASE_URL: 'postgres://admin@db.example.test/tenant',
    };
    expect(adminPlatformUrl(live, urls)).toBe(urls.ADMIN_PLATFORM_DATABASE_URL);
    // No URL: an error, never the local dev database (every domain would look orphaned).
    expect(() => adminPlatformUrl(live, {})).toThrow(/ADMIN_PLATFORM_DATABASE_URL/);
    // The fake holds no real domain: it keeps the local default of every command.
    expect(adminPlatformUrl(fakeEmailProvider(), {})).toContain('localhost:5432/erp_dev');
  });

  it('refuses an unknown argument', async () => {
    await expect(
      runOrphans({ provider: fakeEmailProvider(), argv: ['--all'], log: () => {} }),
    ).rejects.toThrow(/unknown argument/);
  });

  it('prints a count of 0 with the default fake provider', async () => {
    const saved = process.env.RESEND_API_KEY;
    vi.stubEnv('RESEND_API_KEY', undefined);
    try {
      const lines: string[] = [];
      const result = await runOrphans({ argv: [], log: (l) => lines.push(l) });
      expect(result).toEqual({ orphans: [], removed: 0, failed: 0 });
      expect(lines).toEqual(['orphans: 0']);
    } finally {
      if (saved !== undefined) vi.stubEnv('RESEND_API_KEY', saved);
    }
  });
});
