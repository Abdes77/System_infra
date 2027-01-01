// The alert `signin_rule_unmet` (J-3): staff are told how many workspaces have a saved sign-in rule
// that the client's deployment cannot meet. The staff deployment has not the client's
// `SIGNIN_METHODS`, so the rule asks the client itself; what it cannot ask or read opens and closes
// nothing.

import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { type AppDeps, createApp } from '@erp/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { askClientMethods } from '../../src/fleet/client-methods.ts';
import { readCursor } from '../../src/fleet/cursors.ts';
import {
  SIGNIN_RULE_UNMET_RULE,
  type SigninRuleSeams,
  signinRuleUnmetRule,
} from '../../src/fleet/signin-rules.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const CURSOR = `t_signin_rules_${SUFFIX}`;
const NOW = new Date();
const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
let cursors = 0;
const cursor = () => `${CURSOR}.${++cursors}`;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await sql('delete from platform.job_cursors where name like $1', [`${CURSOR}%`]);
  await sql('delete from platform.alerts where rule = $1', [`signin_rule_${SUFFIX}`]);
});

describe('askClientMethods', () => {
  const answer = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const good = {
    methods: ['email-code', 'password', 'passkey'],
    authenticator: true,
    platformDomain: 'app.erp.test',
    workspace: null,
  };

  it('reads what the client really answers, passkey and authenticator included', async () => {
    const app = createApp({} as AppDeps);
    const ask = (methods: string) => {
      vi.stubEnv('SIGNIN_METHODS', methods);
      return askClientMethods({ fetch: async (url, init) => app.fetch(new Request(url, init)) });
    };
    expect(await ask('')).toEqual([]);
    expect(await ask('password')).toEqual(['password']);
    expect(await ask('passkey,totp')).toEqual(['passkey', 'totp']);
    expect(await ask('totp')).toEqual(['totp']);
  });

  it('asks the platform address, by plain HTTP and with its port on a local run only', async () => {
    const urlFor = async (domain: string) => {
      vi.stubEnv('APP_DOMAIN', domain);
      const host = `app.${domain.replace(/:\d+$/, '')}`;
      const fetch = answer({ ...good, platformDomain: host });
      await askClientMethods({ fetch });
      return (fetch.mock.calls as unknown as [string, RequestInit][])[0];
    };
    const [url, init] = (await urlFor('erp.test')) ?? [];
    expect(url).toBe('https://app.erp.test/api/signin/options');
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect((await urlFor('localhost:3000'))?.[0]).toBe(
      'http://app.localhost:3000/api/signin/options',
    );
  });

  it('refuses every answer that is not the platform address speaking for itself', async () => {
    for (const [body, status] of [
      [good, 503],
      [{ ...good, workspace: { host: 'a' } }, 200],
      [{ ...good, platformDomain: 'app.other.test' }, 200],
      [{ ...good, methods: ['password'] }, 200],
      [{ ...good, methods: 'email-code' }, 200],
      [{ ...good, authenticator: undefined }, 200],
      [null, 200],
    ] as const) {
      await expect(askClientMethods({ fetch: answer(body, status) })).rejects.toThrow();
    }
    const page = async () => new Response('<html>Sign in to the host</html>');
    await expect(askClientMethods({ fetch: page })).rejects.toThrow();
    vi.stubEnv('APP_DOMAIN', '');
    const never = answer(good);
    await expect(askClientMethods({ fetch: never })).rejects.toThrow(/APP_DOMAIN/);
    expect(never).not.toHaveBeenCalled();
  });

  it('gives up after its time', async () => {
    const hangs = (_: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    await expect(askClientMethods({ fetch: hangs, timeoutMs: 20 })).rejects.toThrow();
  });
});

/** Two databases of `size` workspaces; `bad` hold an unmet rule, `broken` cannot be read. */
function fleet(size: number, over: Partial<SigninRuleSeams> = {}) {
  const asked: string[] = [];
  const state = {
    bad: new Set<string>(),
    broken: new Set<string>(),
    deployed: ['password'],
    client: true,
  };
  const seams: SigninRuleSeams = {
    deployed: async () => {
      if (!state.client) throw new Error('no answer');
      return state.deployed;
    },
    databases: async () => ['a', 'b'],
    tenants: async (id, after, limit) =>
      Array.from({ length: size }, (_, i) => `${id}${String(i).padStart(4, '0')}`)
        .filter((t) => after === null || t > after)
        .slice(0, limit),
    unmet: async (tenantId) => {
      asked.push(tenantId);
      if (state.broken.has(tenantId)) throw new Error('moving');
      return state.bad.has(tenantId);
    },
    cursor: cursor(),
    ...over,
  };
  return { rule: signinRuleUnmetRule(seams), seams, asked, state };
}
const found = (count: number) => [{ key: 'signin_rule_unmet', subjectId: null, params: { count } }];

describe('signin_rule_unmet', () => {
  it('is an hourly warning about the platform that carries a count and nothing else', () => {
    expect(SIGNIN_RULE_UNMET_RULE).toMatchObject({
      code: 'signin_rule_unmet',
      severity: 'warning',
      subjectKind: 'platform',
      everySeconds: 3600,
      params: { count: 'count' },
    });
  });

  it('counts the workspaces of every database, page by page', async () => {
    const { rule, asked, state } = fleet(250);
    expect(await rule.evaluate({ now: NOW })).toEqual([]);
    expect(new Set(asked).size).toBe(500);
    state.bad = new Set(['a0000', 'a0249', 'b0100']);
    expect(await rule.evaluate({ now: NOW })).toEqual(found(3));
    state.bad.clear();
    expect(await rule.evaluate({ now: NOW })).toEqual([]);
  });

  it('is bounded: a look that ran out of time goes on where it stopped, and says "none" only at the end', async () => {
    let clock = 0;
    const { rule, asked, seams } = fleet(20, { clock: () => clock, budgetMs: 100 });
    const unmet = seams.unmet;
    seams.unmet = async (id, deployed) => {
      clock += 10;
      return unmet?.(id, deployed) ?? false;
    };
    const slow = signinRuleUnmetRule(seams);
    void rule;
    await expect(slow.evaluate({ now: NOW })).rejects.toThrow(/not every workspace/);
    expect(asked.length).toBeLessThan(40);
    let looks = 1;
    for (; looks < 20; looks++) {
      const answer = await slow.evaluate({ now: NOW }).catch(() => null);
      if (answer !== null) break;
    }
    expect(looks).toBeLessThan(20);
    expect(asked).toHaveLength(40);
    expect(new Set(asked).size).toBe(40);
  });

  it('starts anew when the client offers other methods', async () => {
    let clock = 0;
    const { seams, asked, state } = fleet(20, { clock: () => clock, budgetMs: 1 });
    const unmet = seams.unmet;
    seams.unmet = async (id, deployed) => {
      clock += 10;
      return unmet?.(id, deployed) ?? false;
    };
    const slow = signinRuleUnmetRule(seams);
    await expect(slow.evaluate({ now: NOW })).rejects.toThrow();
    const first = [...asked];
    asked.length = 0;
    state.deployed = [];
    await expect(slow.evaluate({ now: NOW })).rejects.toThrow();
    expect(asked).toEqual(first);
  });

  it('one that cannot be read: what was found still counts, "none" is not said', async () => {
    const { rule, state } = fleet(5);
    state.broken.add('a0001');
    await expect(rule.evaluate({ now: NOW })).rejects.toThrow(/not every workspace/);
    state.bad.add('b0002');
    expect(await rule.evaluate({ now: NOW })).toEqual(found(1));
  });

  it('opens, and is neither opened nor closed while the client or a workspace is silent', async () => {
    const { rule: real, state } = fleet(3);
    const code = `signin_rule_${SUFFIX}`;
    const rule = {
      ...real,
      code,
      evaluate: async (ctx: { now: Date }) =>
        (await real.evaluate(ctx)).map((c) => ({ ...c, key: code })),
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = async () => {
      const { opened, updated, resolved } = await evaluateRules({
        rules: [rule],
        now: new Date(),
        deps: { env: {} },
      });
      return { opened, updated, resolved };
    };
    const nothing = { opened: 0, updated: 0, resolved: 0 };
    state.client = false;
    state.bad.add('a0001');
    expect(await run()).toEqual(nothing);
    state.client = true;
    expect(await run()).toEqual({ ...nothing, opened: 1 });
    state.client = false;
    expect(await run()).toEqual(nothing);
    state.client = true;
    state.bad.clear();
    state.broken.add('a0001');
    expect(await run()).toEqual(nothing);
    // Neither the log nor the kept position names a workspace that was found.
    expect(log.mock.calls.flat().join(' ')).not.toContain('a0001');
    state.broken.clear();
    expect(await run()).toEqual({ ...nothing, resolved: 1 });
  });

  it('keeps a look per database: one it is told to look at, "none" only when each was within two hours', async () => {
    const { rule, asked, state } = fleet(3);
    const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    const look = (databaseId: string, minutes: number) =>
      rule.evaluate({ now: later(minutes), databaseIds: [databaseId] });
    // `b` was never looked at.
    await expect(look('a', 0)).rejects.toThrow(/not every workspace/);
    expect(asked).toEqual(['a0000', 'a0001', 'a0002']);
    expect(await look('b', 1)).toEqual([]);
    // Two hours after the look at `b`, and a minute more.
    expect(await look('a', 121)).toEqual([]);
    await expect(look('a', 122)).rejects.toThrow(/not every workspace/);

    // The count is the sum, from the kept look of the one and the new look of the other.
    state.bad = new Set(['a0001', 'b0000', 'b0002']);
    expect(await look('a', 130)).toEqual(found(1));
    expect(await look('b', 131)).toEqual(found(3));
    state.bad = new Set(['b0002']);
    expect(await look('a', 190)).toEqual(found(2));
    expect(await look('b', 191)).toEqual(found(1));
    // What was found stays until somebody looks again, however long that takes.
    expect(await look('a', 900)).toEqual(found(1));
    // Another set of methods: nothing kept speaks for it.
    state.deployed = ['passkey'];
    state.bad.clear();
    await expect(look('a', 901)).rejects.toThrow(/not every workspace/);
  });

  it('a look that takes several evaluations: what it finds counts at once, what the last one found until its end', async () => {
    let clock = 0;
    const { seams, state } = fleet(20, {
      databases: async () => ['a'],
      clock: () => clock,
      budgetMs: 1,
    });
    const unmet = seams.unmet;
    seams.unmet = async (id, deployed) => {
      clock += 10;
      return unmet?.(id, deployed) ?? false;
    };
    const slow = signinRuleUnmetRule(seams);
    const next = () => slow.evaluate({ now: NOW, databaseIds: ['a'] }).catch(() => 'throws');
    state.bad = new Set(['a0001', 'a0019']);
    // Three groups of up to eight.
    expect([await next(), await next(), await next()]).toEqual([found(1), found(1), found(2)]);
    state.bad.clear();
    expect([await next(), await next(), await next()]).toEqual([found(2), found(2), []]);
  });

  it('reads a real workspace as the admin role: its own row and connection', async () => {
    const [strict, plain] = await Promise.all([createTestTenant(), createTestTenant()]);
    await withConn('migrator', strict.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [strict.tenantId]);
      await c.query(
        `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes,
           remember_idle_days, absolute_hours) values ($1::uuid, '{passkey}', 'optional', 60, 1, 48)`,
        [strict.tenantId],
      );
      await c.query('commit');
    });
    const name = cursor();
    const of = (deployed: string[]) =>
      signinRuleUnmetRule({
        deployed: async () => deployed,
        databases: async () => ['one'],
        tenants: async (_id, after) =>
          after === null ? [strict.tenantId, plain.tenantId].sort() : [],
        cursor: name,
      }).evaluate({ now: NOW });
    expect(await of(['password'])).toEqual(found(1));
    expect(await of(['passkey'])).toEqual([]);
    expect(await readCursor(`${name}:one`)).toMatchObject({
      look: null,
      ended: { found: 0, unread: false },
    });
  });

  it('a database in use without a credential is looked at: its workspace is unread, so "none" is not said', async () => {
    const away = `signin_away_${SUFFIX}`;
    const { tenantId } = await createTestTenant();
    await sql(
      `insert into platform.databases (id, region, kind, host, state, accepts_new)
       values ($1, 'eu', 'shared', 'local', 'active', false)`,
      [away],
    );
    try {
      await sql('update platform.tenants set database_id = $2 where id = $1::uuid', [
        tenantId,
        away,
      ]);
      const looked: string[] = [];
      const evaluate = signinRuleUnmetRule({
        deployed: async () => ['password'],
        // The rule's own list of databases; of its workspaces only the one of this case.
        tenants: async (id, after) => {
          looked.push(id);
          return id === away && after === null ? [tenantId] : [];
        },
        cursor: cursor(),
        budgetMs: 60_000,
      }).evaluate({ now: NOW });
      await expect(evaluate).rejects.toThrow(/not every workspace/);
      expect(looked).toContain(away);
    } finally {
      await sql(`update platform.tenants set database_id = 'main' where id = $1::uuid`, [tenantId]);
      await sql('delete from platform.databases where id = $1', [away]);
    }
  });
});
