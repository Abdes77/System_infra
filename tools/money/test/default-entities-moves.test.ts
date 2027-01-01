// The repair command of the default legal entity beside a move of its tenant to another database
// (TS6DS14): in the window both copies must stay equal, and the migrator, as which it writes, is not
// stopped there. The databases are this file's own, as in tools/config/test/storage-moves.test.ts.
import { afterAll, describe, expect, it, onTestFinished } from 'vitest';
import { platformRunner, toolLockKey } from '../../../packages/db/src/move-guard.ts';
import { endTenantPools } from '../../../packages/db/src/tenant-db.ts';
import { pollUntil } from '../../../packages/db/src/testing.ts';
import { addMove, plantMove, scratchMulti } from '../../../packages/db/test/copy/kit.ts';
import { runRepair } from '../default-entities.ts';

const multi = scratchMulti('moneyentity');
afterAll(endTenantPools);

const repair = async (tenantId: string, lockMs?: number) => {
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);
  const code = await runRepair({ tenantId, target: undefined }, log, multi.env, { lockMs });
  return { code, lines };
};
/** How many entities, and rows of the log, each database holds of the tenant. */
const writtenOf = (tenantId: string) =>
  [multi.main, multi.b].map((db) =>
    db.psql(
      `select (select count(*) from tenant.legal_entities where tenant_id = '${tenantId}'),
              (select count(*) from tenant.audit_log where tenant_id = '${tenantId}')
                + (select count(*) from tenant.audit_log_v2 where tenant_id = '${tenantId}')`,
    ),
  );
const NOTHING = ['0|0', '0|0'];

describe('tools/money/default-entities.ts and a move', () => {
  it.each(['read_only', 'verifying', 'switching'] as const)(
    'refuses a tenant in the window (%s), and writes nothing',
    async (state) => {
      const { moveId, tenantId } = await plantMove(multi.env, state);
      expect(await repair(tenantId)).toEqual({
        code: 1,
        lines: [
          `${tenantId}: refused: its move ${moveId} is in state ${state}; run this again when the move has ended`,
        ],
      });
      expect(writtenOf(tenantId)).toEqual(NOTHING);
    },
  );

  it.each(['scheduled', 'copying', 'ready', 'switched'] as const)(
    'repairs one whose move is %s',
    async (state) => {
      const { tenantId } = await plantMove(multi.env, state);
      const { code, lines } = await repair(tenantId);
      expect(code, lines.join()).toBe(0);
      expect(writtenOf(tenantId)[0]).toMatch(/^1\|[1-9]/);
    },
  );

  it('waits for a move that is beginning, then writes where the tenant lives', async () => {
    const { tenantId } = await plantMove(multi.env);
    const move = platformRunner(multi.platform.connect());
    const key = toolLockKey('$1::text');
    await move.query(`select pg_advisory_lock(${key})`, [tenantId]);
    expect(await repair(tenantId, 200)).toEqual({
      code: 1,
      lines: [
        `${tenantId}: refused: a move of it is beginning; run this again when the move has ended`,
      ],
    });
    expect(writtenOf(tenantId)).toEqual(NOTHING);

    const livesIn = (id: string) =>
      multi.platform.psql(
        `update platform.tenants set database_id = '${id}' where id = '${tenantId}'`,
      );
    onTestFinished(() => void livesIn('main'));
    const running = repair(tenantId, 30_000);
    await pollUntil(
      async () =>
        multi.platform.psql(
          `select count(*) from pg_stat_activity where datname = current_database()
            and query like '%pg_try_advisory_lock_shared%' and pid <> pg_backend_pid()`,
        ) !== '0',
    );
    livesIn('b');
    await move.query(`select pg_advisory_unlock(${key})`, [tenantId]);
    const { code, lines } = await running;
    expect(code, lines.join()).toBe(0);
    expect(writtenOf(tenantId)[0]).toBe('0|0');
    expect(writtenOf(tenantId)[1]).toMatch(/^1\|[1-9]/);
  });

  it('a tenant without a move, as before', async () => {
    const { tenantId } = await plantMove(multi.env, 'done');
    expect(await repair(tenantId)).toMatchObject({ code: 0 });
    await addMove(multi.env, tenantId, 'scheduled');
    expect((await repair(tenantId)).lines).toEqual([expect.stringContaining('already there')]);
  });
});
