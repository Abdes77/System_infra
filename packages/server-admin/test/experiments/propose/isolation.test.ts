// Two tenants beside each other in the loop that asks (TAB4S05b): what one of them says is in no
// request and no row of the other, and in nothing of the platform. Every word of a tenant carries a
// mark of its own. Other files share the money, so this one works in 2007.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { modelHooks } from '@erp/server/adapters';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { asTenantOwner } from '../../../../server/test/experiments/planted-tests.ts';
import { heard } from '../../../../server/test/experiments/propose/support.ts';
import { runProposalTick } from '../../../src/experiments/index.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import {
  answering,
  fits,
  misfit,
  newTenant,
  proposalsOf,
  removeKinds,
  removeTenants,
  TESTS,
  tenantKind,
} from './tenant-support.ts';

const RUN = newId().replaceAll('-', '').slice(-12);
const prefix = `tab4-isolation-${RUN}`;
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdAiSettings();
}, 600_000);
afterAll(async () => {
  await removeTenants();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${prefix}%`]),
  );
  await release?.();
});
afterEach(() => {
  modelHooks.languageModel = null;
  removeKinds();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What each place of a tenant's question holds: the mark of the tenant and the name of the place. */
const PLACES = ['subject', 'inuse', 'facts', 'words', 'reason'] as const;
type Place = (typeof PLACES)[number];
const markOf = (tenant: TestTenant) => `mark${tenant.tenantId.replaceAll('-', '').slice(-12)}`;
const says = (tenant: TestTenant, place: Place) => `${markOf(tenant)}-${place}`;

/** Answers `wait`: resolves when `n` callers have come; then it begins anew. */
function barrier(n: number): () => Promise<void> {
  let open!: () => void;
  let here = 0;
  let round!: Promise<void>;
  const begin = () => {
    here = 0;
    round = new Promise((resolve) => {
      open = resolve;
    });
  };
  begin();
  return async () => {
    const mine = round;
    here += 1;
    if (here === n) {
      open();
      begin();
    }
    await mine;
  };
}

/** A kind whose words are those of the tenant that reads. */
function markedKind(tenants: readonly TestTenant[], held: () => Promise<void> = async () => {}) {
  const of = (tenantId: string, place: Place) => {
    const tenant = tenants.find((t) => t.tenantId === tenantId);
    if (!tenant) throw new Error('another tenant');
    return says(tenant, place);
  };
  return tenantKind({
    subjects: async (read) => [of(read.tenantId, 'subject')],
    current: async (read) => ({ ref: 'now', content: { words: of(read.tenantId, 'inuse') } }),
    facts: async (read) => {
      const facts = { note: of(read.tenantId, 'facts') };
      await held();
      return facts;
    },
  });
}

describe('two tenants', () => {
  it('TAB4 attack 1: their turns interleaved in one process keep their words apart', async () => {
    const tenants = [await newTenant(TESTS), await newTenant(TESTS)] as const;
    const [read, answer] = [barrier(2), barrier(2)];
    let reads = 0;
    markedKind(tenants, async () => {
      reads += 1;
      await read();
    });
    const ofRequest = (request: string) =>
      tenants.filter((tenant) => request.includes(markOf(tenant)));
    const requests: string[] = [];
    answering(async (request) => {
      requests.push(request);
      await answer();
      const [tenant] = ofRequest(request);
      return fits(says(tenant as TestTenant, 'words'), says(tenant as TestTenant, 'reason'));
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const now = new Date(Date.UTC(2007, 0, 3, 12));
    const passes = await Promise.all(
      tenants.map(({ tenantId }, i) =>
        runProposalTick({
          clock: async () => now,
          cursorPrefix: `${prefix}-1-${i}`,
          tenantIds: [tenantId],
        }),
      ),
    );
    for (const result of passes) expect(result).toMatchObject({ asked: { state: 'written' } });
    // Both stood in `facts` at the same time, in the choice and in the question.
    expect(reads).toBe(4);
    expect(requests).toHaveLength(2);
    expect(requests.map((r) => ofRequest(r).length)).toEqual([1, 1]);
    for (const tenant of tenants) {
      const other = tenants.find((t) => t !== tenant) as TestTenant;
      const own = requests.filter((r) => r.includes(markOf(tenant)));
      expect(own).toHaveLength(1);
      for (const place of ['inuse', 'facts'] as const)
        expect(own[0]).toContain(says(tenant, place));
      const rows = await proposalsOf(tenant);
      expect(rows).toMatchObject([
        {
          subject: says(tenant, 'subject'),
          reason: says(tenant, 'reason'),
          versions: [
            { key: 'a', content: { words: says(tenant, 'inuse') } },
            { key: 'b', content: { words: says(tenant, 'words') } },
          ],
        },
      ]);
      expect(own[0] + JSON.stringify(rows)).not.toContain(markOf(other));
    }
  });

  /** The tables of the schema that hold `mark` in any column; all of them are looked at. */
  async function holding(mark: string, schema: 'platform' | 'tenant', tenant: TestTenant) {
    const target = schema === 'platform' ? 'platform' : tenant.target;
    const tables = await withConn('migrator', target, (c) =>
      c.query<{ name: string }>(
        `select format('%I.%I', n.nspname, c.relname) as name
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and not c.relispartition and n.nspname = $1
          order by 1`,
        [schema],
      ),
    );
    expect(tables.length).toBeGreaterThan(20);
    const found: string[] = [];
    for (const { name } of tables) {
      const search = `select 1 from ${name} x where strpos(x::text, $1) > 0`;
      const rows =
        schema === 'platform'
          ? await withConn('migrator', target, (c) => c.query(`${search} limit 1`, [mark]))
          : await asTenantOwner(tenant, `${search} and x.tenant_id = $2::uuid limit 1`, [
              mark,
              tenant.tenantId,
            ]);
      if (rows.length > 0) found.push(name);
    }
    return found;
  }

  it('TAB4 attack 2: after a refused and a written proposal no word of a tenant is anywhere else', async () => {
    const tenants = [await newTenant(TESTS), await newTenant(TESTS)] as const;
    const [mine, other] = tenants;
    const mark = markOf(mine);
    markedKind(tenants);
    const model = answering((request) => {
      const tenant = request.includes(mark) ? mine : other;
      return tenant === mine && model.doGenerateCalls.length <= 2
        ? misfit(says(mine, 'words'))
        : fits(says(tenant, 'words'), says(tenant, 'reason'));
    });
    const day = (n: number) => new Date(Date.UTC(2007, 1, 1 + n, 12));
    const { said } = await heard(async () => {
      for (const [n, tenant] of [
        [0, mine],
        [8, mine],
        [9, other],
      ] as const) {
        await runProposalTick({
          clock: async () => day(n),
          cursorPrefix: `${prefix}-2-${n}`,
          tenantIds: [tenant.tenantId],
          // An error of code that holds the tenant's words is reported by a code.
          afterWritten: async () => {
            throw new Error(says(tenant, 'words'));
          },
        });
      }
    });
    expect((await proposalsOf(mine)).map((r) => [r.state, r.codes])).toEqual([
      ['refused', ['shape']],
      ['written', []],
    ]);
    expect((await proposalsOf(other)).map((r) => r.state)).toEqual(['written']);
    expect(said).toContain('asked=tenant refused codes=shape requests=2');
    expect(said).toContain('enter failed for the proposal');
    expect(said).not.toContain(mark);

    // The search finds it where it belongs, and in no audit row or event of the tenant itself.
    expect(await holding(mark, 'tenant', mine)).toEqual(['tenant.experiment_proposals']);
    expect(await holding(mark, 'tenant', other)).toEqual([]);
    expect(await holding(mark, 'platform', mine)).toEqual([]);
  }, 60_000);
});
