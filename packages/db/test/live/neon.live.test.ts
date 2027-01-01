// The host `neon` at the real Neon (TS6BS05). It makes a project, so a key alone does not run it:
// `pnpm test:live neon` with NEON_API_KEY of the organization (that command sets ERP_LIVE=1).
// The project `erp-live<hex>` is deleted at the end; a run that was killed leaves it at Neon.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import { hostFor, type ProviderRef } from '../../src/hosts/index.ts';

const live = Boolean(process.env.NEON_API_KEY?.trim()) && process.env.ERP_LIVE === '1';

describe.skipIf(!live)('live Neon: a project of its own', () => {
  it('is made in eu, answers select 1 over the owner URL, and is deleted', async () => {
    // Six hours: the longest history of the free plan the account is on (docs/ACCOUNTS.md).
    const host = hostFor('neon', { historySeconds: 21_600 });
    const id = `live${randomBytes(4).toString('hex')}`;
    let providerRef: ProviderRef = {};
    try {
      const made = await host.create({
        id,
        kind: 'dedicated',
        region: 'eu',
        providerRef,
        saveRef: async (ref) => {
          providerRef = ref;
        },
      });
      expect(made.poolerHost).toMatch(/-pooler\..*\.neon\.tech$/);
      const sql = postgres(made.ownerUrl, { max: 1, connect_timeout: 30 });
      try {
        const [row] = await sql`
          select 1 as one, current_database()::text as database, current_user::text as role,
                 current_setting('server_version_num')::integer / 10000 as version`;
        expect(row).toEqual({ one: 1, database: 'erp', role: 'erp_owner', version: 16 });
      } finally {
        await sql.end({ timeout: 5 });
      }
    } finally {
      // With an empty reference it is looked up by its name.
      await host.remove({ id, providerRef });
    }
    await host.remove({ id, providerRef });
  }, 300_000);
});
