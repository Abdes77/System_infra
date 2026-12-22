// Which design pack a host shows (TDSNS07, QDSN.3): the platform default (`platform.design_settings`
// through `platform_api.design_default()`), a workspace's own choice (`tenant.design_settings`)
// only while it has the feature `design.packs` (granted here through `platform.tenant_overrides`),
// an unknown key never answered, one tenant's choice never another's. The platform row is shared
// by every test file of a run, so each case runs inside `withPlatformDesignPack`, and the helper's
// own cases prove it restores the row it found.
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DESIGN_PACKS_FEATURE,
  designChoiceOf,
  designOf,
  platformDesignPack,
  tenantDesignPack,
} from '../../src/design.ts';
import type { TenantInfo } from '../../src/middleware/context.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { withPlatformDesignPack } from '../../src/testing.ts';

const PACK = 'compact-dark-topbar';
/** A key of the right shape that names no pack of the registry. */
const UNKNOWN = 'no-such-pack';

/** A tenant as the host stage finds it; `designOf` reads only its id. */
async function tenant(): Promise<TenantInfo> {
  const t = await createTestTenant();
  return {
    id: t.tenantId,
    name: `Test ${t.subdomain}`,
    subdomain: t.subdomain,
    host: t.host,
    databaseId: 'main',
    region: 'eu',
    branding: {},
  };
}

/** Grants `design.packs` to the tenant by an override, as other tests grant features. */
async function grant(tenantId: string): Promise<void> {
  const patch = JSON.stringify({ [DESIGN_PACKS_FEATURE]: true });
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      DESIGN_PACKS_FEATURE,
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, patch],
    );
  });
}

/** Stores the tenant's own choice (`null` is a reset), inside the tenant's context. */
async function choose(tenantId: string, pack: string | null): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.design_settings (tenant_id, pack, updated_by) values ($1, $2, $3)
       on conflict (tenant_id) do update set pack = excluded.pack, updated_at = now()`,
      [tenantId, pack, newId()],
    );
    await c.query('commit');
  });
}

/** The platform row as the migrator sees it. */
const platformRow = () =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ pack: string; updated_at: Date }>(
      'select pack, updated_at from platform.design_settings where id',
    ),
  );

/** `designOf` with a fresh reader, so a feature granted a moment ago is seen (no 30 s cache). */
const resolve = (t: TenantInfo) => designOf(t, runtimeReader());

let plain: TenantInfo;
let a: TenantInfo;
let b: TenantInfo;
beforeAll(async () => {
  [plain, a, b] = await Promise.all([tenant(), tenant(), tenant()]);
  await Promise.all([grant(a.id), grant(b.id)]);
}, 60_000);

describe('designOf', () => {
  it('answers default with no platform row and no tenant row', async () => {
    await withPlatformDesignPack(null, async () => {
      expect(await platformDesignPack()).toBe('default');
      expect(await tenantDesignPack(plain.id)).toBeNull();
      expect(await resolve(plain)).toBe('default');
      expect(await resolve(b)).toBe('default');
    });
  });

  it('answers the platform row for every tenant', async () => {
    await withPlatformDesignPack(PACK, async () => {
      expect(await platformDesignPack()).toBe(PACK);
      expect(await resolve(plain)).toBe(PACK);
      expect(await resolve(b)).toBe(PACK);
    });
  });

  it('ignores the tenant row of a tenant without the feature', async () => {
    const other = await tenant();
    await choose(other.id, PACK);
    await withPlatformDesignPack(null, async () => {
      expect(await tenantDesignPack(other.id)).toBe(PACK);
      expect(await resolve(other)).toBe('default');
    });
  });

  it('answers the tenant row of a tenant with the feature, over the platform row', async () => {
    const own = await tenant();
    await grant(own.id);
    await choose(own.id, PACK);
    await withPlatformDesignPack(null, async () => {
      expect(await resolve(own)).toBe(PACK);
    });
    await choose(own.id, 'default');
    await withPlatformDesignPack(PACK, async () => {
      expect(await resolve(own)).toBe('default');
    });
  });

  it('falls back on an unknown key in either row, and on a reset', async () => {
    const own = await tenant();
    await grant(own.id);
    await withPlatformDesignPack(UNKNOWN, async () => {
      expect(await platformDesignPack()).toBe('default');
      expect(await resolve(plain)).toBe('default');
    });
    await choose(own.id, UNKNOWN);
    await withPlatformDesignPack(PACK, async () => {
      expect(await tenantDesignPack(own.id)).toBeNull();
      expect(await resolve(own)).toBe(PACK);
    });
    await choose(own.id, null);
    await withPlatformDesignPack(PACK, async () => {
      expect(await tenantDesignPack(own.id)).toBeNull();
      expect(await resolve(own)).toBe(PACK);
    });
  });

  it("never lets tenant A's row change tenant B's answer", async () => {
    await choose(a.id, PACK);
    await withPlatformDesignPack(null, async () => {
      expect(await resolve(a)).toBe(PACK);
      expect(await tenantDesignPack(b.id)).toBeNull();
      expect(await resolve(b)).toBe('default');
    });
    await choose(b.id, 'default');
    await withPlatformDesignPack(PACK, async () => {
      expect(await resolve(b)).toBe('default');
      expect(await resolve(a)).toBe(PACK);
    });
  });
});

/** Stores the tenant's fixed mode, inside the tenant's context (the row must exist). */
async function fixMode(tenantId: string, mode: 'light' | 'dark' | null): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query('update tenant.design_settings set mode = $2 where tenant_id = $1', [
      tenantId,
      mode,
    ]);
    await c.query('commit');
  });
}

describe('designChoiceOf (the pack and the mode the host shows)', () => {
  it('answers the mode of a tenant with the feature, also while it follows the platform', async () => {
    const own = await tenant();
    await grant(own.id);
    await choose(own.id, PACK);
    await fixMode(own.id, 'light');
    await withPlatformDesignPack(null, async () => {
      expect(await designChoiceOf(own, runtimeReader())).toEqual({
        design: PACK,
        mode: 'light',
      });
    });
    await choose(own.id, null);
    await withPlatformDesignPack('vanyre', async () => {
      expect(await designChoiceOf(own, runtimeReader())).toEqual({
        design: 'vanyre',
        mode: 'light',
      });
    });
  });

  it('answers no mode for a tenant without the feature, whatever it stored', async () => {
    const other = await tenant();
    await choose(other.id, PACK);
    await fixMode(other.id, 'dark');
    await withPlatformDesignPack(null, async () => {
      expect(await designChoiceOf(other, runtimeReader())).toEqual({
        design: 'default',
        mode: null,
      });
    });
  });

  it('answers no mode without a row, and the same design as designOf', async () => {
    const own = await tenant();
    await grant(own.id);
    await withPlatformDesignPack(PACK, async () => {
      const reader = runtimeReader();
      expect(await designChoiceOf(own, reader)).toEqual({ design: PACK, mode: null });
      expect(await designOf(own, reader)).toBe(PACK);
    });
  });
});

describe('withPlatformDesignPack', () => {
  it('restores the row it found, and deletes it again when it found none', async () => {
    await withPlatformDesignPack(PACK, async () => {
      const [before] = await platformRow();
      expect(before?.pack).toBe(PACK);
      const answer = await withPlatformDesignPack(UNKNOWN, async () => {
        expect((await platformRow())[0]?.pack).toBe(UNKNOWN);
        return 'ran';
      });
      expect(answer).toBe('ran');
      expect(await platformRow()).toEqual([before]);
      await withPlatformDesignPack(null, async () => {
        expect(await platformRow()).toEqual([]);
      });
      expect(await platformRow()).toEqual([before]);
    });
    await withPlatformDesignPack(null, async () => {
      await withPlatformDesignPack(PACK, async () => {
        expect((await platformRow())[0]?.pack).toBe(PACK);
      });
      expect(await platformRow()).toEqual([]);
    });
  });

  it('restores the row it found when fn throws', async () => {
    await withPlatformDesignPack(PACK, async () => {
      const [before] = await platformRow();
      await expect(
        withPlatformDesignPack(null, async () => {
          expect(await platformRow()).toEqual([]);
          throw new Error('fn failed');
        }),
      ).rejects.toThrow('fn failed');
      expect(await platformRow()).toEqual([before]);
      expect(await platformDesignPack()).toBe(PACK);
    });
    await withPlatformDesignPack(null, async () => {
      await expect(
        withPlatformDesignPack(PACK, async () => {
          throw new Error('fn failed');
        }),
      ).rejects.toThrow('fn failed');
      expect(await platformRow()).toEqual([]);
    });
  });

  it('holds the lock until it restored the row: a second caller waits', async () => {
    const order: string[] = [];
    let entered: () => void = () => {};
    const inFirst = new Promise<void>((r) => {
      entered = r;
    });
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const first = withPlatformDesignPack(PACK, async () => {
      order.push('first in');
      entered();
      await gate;
      order.push('first out');
    });
    await inFirst;
    // Started outside the first call's context, as another test file would start it.
    const second = withPlatformDesignPack(null, async () => {
      order.push('second in');
      expect(await platformRow()).toEqual([]);
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(order).toEqual(['first in']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first in', 'first out', 'second in']);
  });
});
