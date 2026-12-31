// What an ordinary request of an EU workspace costs in the database (track TS7E, KRG11): the
// statements of records list, get, create and update and of `me.get`, on the platform pool and on
// the tenant pool, each after a first request of the same kind has filled the caches. The numbers
// were taken on 25 December 2026, before migration platform/3120 existed. No later step of track
// TS7E may raise one: a change that needs fewer lowers the number here, one that needs more is
// wrong. The clients of the driver are recorded (`recording.ts`), and the statements sent inside a
// transaction are written down beside them, so each one counts and not only the transaction.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recorded } from '../../../db/test/regions/recording.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

type Fn = (...args: unknown[]) => unknown;
/** The statements inside transactions: on a tenant pool or not, and the text. */
const inside = vi.hoisted(() => [] as { tenant: boolean; text: string }[]);

vi.mock('postgres', async (importOriginal) => {
  const actual = await importOriginal<{ default: unknown }>();
  const { recordPostgres } = await import('../../../db/test/regions/recording.ts');
  const real = actual.default as Fn;
  const listening = (...args: unknown[]): unknown => {
    const sql = real(...args) as { begin: Fn };
    // As `recording.ts` tells a tenant pool from a platform client.
    const options = args[1] as { idle_timeout?: number; max?: number } | undefined;
    const tenant = options?.idle_timeout !== undefined && options.max !== 4;
    const own = sql.begin;
    sql.begin = (...called: unknown[]) => {
      const run = called.at(-1) as Fn;
      const heard = (tx: { unsafe: Fn }) => {
        const send = tx.unsafe;
        tx.unsafe = (...asked: unknown[]) => {
          inside.push({ tenant, text: String(asked[0]) });
          return send(...asked);
        };
        return run(tx);
      };
      return own(...called.slice(0, -1), heard);
    };
    return sql;
  };
  return recordPostgres({ ...actual, default: Object.assign(listening, real) });
});

let regions: TwoRegions;
let ws: Workspace;
let call: (procedure: string, input: unknown) => Promise<unknown>;

beforeAll(async () => {
  regions = await twoRegions();
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu'))) {
    vi.stubEnv(name, value);
  }
  ws = await crmWorkspace();
  const client = testApp().as(ws.members.admin.session, ws.host);
  call = async (procedure, input) => {
    const res = await answer(client.call(procedure, input));
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  };
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

/** What a request sends after its answer (the usage counter) has been asked for by then. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

/** The statements of the second of two equal requests; a transaction's `begin` counts too. */
async function cost(
  request: () => Promise<unknown>,
): Promise<{ platform: number; tenant: number }> {
  await request();
  await settled();
  recorded.asked.length = 0;
  inside.length = 0;
  await request();
  await settled();
  const all = [...recorded.asked, ...inside];
  const tenant = all.filter((s) => s.tenant).length;
  return { platform: all.length - tenant, tenant };
}

describe('the statements of an ordinary request of an EU workspace', () => {
  it('are no more than before the regions were told anything', async () => {
    // The clock stands still, so no cache runs out between a request and the one after it.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    type Row = { id: string; version: number };
    const create = (name: string) =>
      call('records.create', { typeId: DEAL, values: { [NAME]: name, [STAGE]: 'lead' } });
    let row = (await create('Changed')) as Row;
    const update = async () => {
      row = (await call('records.update', {
        typeId: DEAL,
        id: row.id,
        expectedVersion: row.version,
        values: { [NAME]: `Changed ${row.version}` },
      })) as Row;
    };

    expect({
      list: await cost(() => call('records.list', { typeId: DEAL })),
      get: await cost(() => call('records.get', { typeId: DEAL, id: row.id })),
      create: await cost(() => create('Next')),
      update: await cost(update),
      me: await cost(() => call('me.get', {})),
    }).toEqual({
      list: { platform: 10, tenant: 13 },
      get: { platform: 10, tenant: 13 },
      create: { platform: 10, tenant: 21 },
      update: { platform: 10, tenant: 22 },
      me: { platform: 10, tenant: 8 },
    });
    // The recording hears both pools and the statements inside a transaction.
    expect(recorded.asked.some((s) => s.text.includes('auth_session_by_token'))).toBe(true);
    expect(inside.some((s) => s.tenant && s.text.includes('hosting.enter'))).toBe(true);
  });
});
