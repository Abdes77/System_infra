// `design.*` (QDSN.3, QDSN.6; track TDSNS): the platform's default design pack, the pack every
// workspace shows unless it has a choice of its own and the feature `design.packs`. The admin role
// reads and writes the one row of `platform.design_settings`; `platformSet` writes it in one
// transaction with its `platform.staff_audit` row (the platform has no `commitChange` and no
// outbox: that row is the audit of the change). A stored key the registry does not know is
// answered as `default`; a new one is refused.
import type { PlatformDesign } from '@erp/api-contract-admin';
import { DEFAULT_DESIGN_PACK_KEY, designPackList, isDesignPackKey } from '@erp/config/design';
import { authDb, type SqlRunner } from '@erp/db';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The audit target of every change of the platform default. */
const TARGET = 'design:platform';

/** The stored default as the admin role reads it; `default` without a row or for an unknown key. */
export async function storedPlatformPack(conn: SqlRunner = authDb('admin')): Promise<string> {
  const [row] = await conn.query<{ pack: string }>(
    'select pack from platform.design_settings where id',
  );
  return isDesignPackKey(row?.pack) ? row.pack : DEFAULT_DESIGN_PACK_KEY;
}

const answer = (pack: string): PlatformDesign => ({ pack, packs: designPackList() });

export const designPlatformGet = impl.design.platformGet.handler(async () =>
  answer(await storedPlatformPack()),
);

export const designPlatformSet = impl.design.platformSet.handler(
  async ({ input, context, errors }) => {
    if (!isDesignPackKey(input.pack)) {
      throw (errors as Raise).VALIDATION?.({
        data: { issues: [{ path: 'pack', code: 'unknown_pack' }] },
      });
    }
    await authDb('admin').transaction(async (tx) => {
      const previous = await storedPlatformPack(tx);
      await tx.query(
        `insert into platform.design_settings (id, pack, updated_at, updated_by)
         values (true, $1, now(), $2::uuid)
         on conflict (id) do update
           set pack = excluded.pack, updated_at = excluded.updated_at,
               updated_by = excluded.updated_by`,
        [input.pack, context.staff.staffId],
      );
      await context.audit.record(tx, { target: TARGET, detail: { previous } });
    });
    return answer(input.pack);
  },
);
