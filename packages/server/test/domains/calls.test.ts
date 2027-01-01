// Calls to the hosting about one name, and who has the name meanwhile (keeper's repairs 65): a name goes
// from one workspace to another only when no call for the first one is under way. For the three kinds of
// names. The hosting is the mock, and a case can hold one of its answers. Workspaces and names of this
// file only.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type HostingProject,
  mockHostedDomains,
  removeDomain,
  setMockDomains,
} from '../../src/adapters/hosting.ts';
import { type DomainJobHosting, domainRecheckJob } from '../../src/custom-domains.ts';
import { ASK_WITHIN_MS, hostingCall, notAsked } from '../../src/domain-calls.ts';
import { proofRecord, setMockTxtRecords } from '../../src/domain-proof.ts';
import { siteDomainRules } from '../../src/sites/domains.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { emptySite } from '../sites/store-support.ts';
import { setFeatures } from '../sites/support.ts';

/** What stands before the mock's own answer, per call. */
const before = vi.hoisted(() => ({
  add: null as null | ((hostname: string) => Promise<void>),
  remove: null as null | ((hostname: string) => Promise<void>),
  /** Once the first note of a call stands, before the hosting is asked. */
  noted: null as null | ((hostname: string) => Promise<void>),
  /** Instead of the platform's answer to a note. */
  note: null as null | (() => Promise<boolean>),
  /** What the clocks of the calls say, in milliseconds; null: the real ones. */
  now: null as null | number,
}));
/** A clock of its own for each start, as the real one. */
const clock = vi.hoisted(() => () => {
  const from = before.now ?? 0;
  return () => (before.now ?? 0) - from;
});
vi.mock('../../src/domain-calls.ts', async (original) => {
  const real = await original<typeof import('../../src/domain-calls.ts')>();
  return {
    ...real,
    hostingCall: async (...[tenantId, hostname]: Parameters<typeof real.hostingCall>) => {
      const one = await real.hostingCall(
        tenantId,
        hostname,
        before.now === null ? undefined : clock,
      );
      await before.noted?.(hostname);
      return one;
    },
  };
});
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      const hosting_call_begin: typeof api.hosting_call_begin = (...given) =>
        before.note ? before.note() : api.hosting_call_begin(...given);
      return { ...api, hosting_call_begin };
    },
  };
});
vi.mock('../../src/adapters/hosting.ts', async (original) => {
  const real = await original<typeof import('../../src/adapters/hosting.ts')>();
  return {
    ...real,
    addDomain: async (...args: Parameters<typeof real.addDomain>) => {
      await before.add?.(args[0]);
      return real.addDomain(...args);
    },
    removeDomain: async (...args: Parameters<typeof real.removeDomain>) => {
      await before.remove?.(args[0]);
      return real.removeDomain(...args);
    },
  };
});

const KINDS = {
  domains: { project: 'client', table: 'tenant_domains' },
  portalDomains: { project: 'portal', table: 'portal_domains' },
  siteDomains: { project: 'site', table: 'site_domains' },
} as const satisfies Record<string, { project: HostingProject; table: string }>;
type Kind = keyof typeof KINDS;
const kinds = Object.keys(KINDS) as Kind[];

const app = testApp();
let a: Workspace;
let b: Workspace;
const siteOf = new Map<Workspace, string>();

const call = (w: Workspace, procedure: string, hostname: string, kind: Kind) =>
  answer<{ status?: string; code?: string }>(
    app.as(w.members.admin.session, w.host).call(`${kind}.${procedure}`, {
      hostname,
      ...(kind === 'siteDomains' ? { siteId: siteOf.get(w) } : {}),
    }),
  );
const sql = <T extends object>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (conn) => conn.query(text, params)) as Promise<T[]>;
const ownerOf = async (hostname: string, kind: Kind) =>
  (
    await sql<{ tenant_id: string }>(
      `select tenant_id from platform.${KINDS[kind].table} where hostname = $1`,
      [hostname],
    )
  )[0]?.tenant_id;
const hosted = (kind: Kind) => mockHostedDomains(KINDS[kind].project);

/** A name whose DNS points at the hosting and which B has proved, so that only the calls matter. */
const newName = () => {
  const name = `${unique('call')}.example.test`;
  setMockDomains({ [name]: { verified: true } });
  const { name: at, value } = proofRecord(b.tenantId, name);
  setMockTxtRecords({ [at]: [value] });
  return name;
};
const ask = async (w: Workspace, name: string, kind: Kind) =>
  expect((await call(w, 'request', name, kind)).status).toBe(200);
const connect = async (w: Workspace, name: string, kind: Kind) => {
  await ask(w, name, kind);
  expect((await call(w, 'verify', name, kind)).data.status).toBe('active');
};
/** One run of the job for A, as a process of its own would do it. */
const job = (kind: Kind, remove: DomainJobHosting['remove']) => {
  const hosting = { check: async () => ({ verified: false }), remove };
  const idle = { check: async () => ({ verified: false }), remove: async () => {} };
  return domainRecheckJob({
    hosting: kind === 'domains' ? hosting : idle,
    portalHosting: kind === 'portalDomains' ? hosting : idle,
    more: siteDomainRules({ hosting: kind === 'siteDomains' ? hosting : idle }),
  }).run(a.tenantId, { remainingMs: () => 1000, expired: () => false });
};
const signal = () => {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
};
/** B asks for the name while a call for A is under way, in vain, and again after its answer (`rest`). */
const handOver = async (name: string, kind: Kind, rest: () => Promise<unknown>) => {
  const meanwhile = await call(b, 'request', name, kind);
  await rest();
  // (Checked after the answer: what is lost is shown by the hosting below when B got the name.)
  if (meanwhile.status !== 200) await ask(b, name, kind);
  expect(await ownerOf(name, kind)).toBe(b.tenantId);
  expect(hosted(kind)).toEqual([name]);
  expect(meanwhile.status).toBe(409);
};

beforeAll(async () => {
  [a, b] = [await crmWorkspace(), await crmWorkspace()];
  for (const w of [a, b]) {
    await setFeatures(w.tenantId, {
      'sites.core': true,
      'sites.domains': true,
      'domains.custom': true,
      'portal.domains': true,
    });
    siteOf.set(w, await emptySite({ tenantId: w.tenantId, target: 'tenant' }));
  }
}, 180_000);
const clear = async () => {
  before.add = null;
  before.remove = null;
  before.noted = null;
  before.note = null;
  before.now = null;
  setMockDomains({});
  setMockTxtRecords({});
  await sql('delete from platform.hosting_calls where tenant_id = any($1::uuid[])', [
    [a.tenantId, b.tenantId],
  ]);
  for (const { table } of Object.values(KINDS)) {
    await sql(
      `delete from platform.${table}
        where tenant_id = any($1::uuid[]) and hostname like '%.example.test'`,
      [[a.tenantId, b.tenantId]],
    );
  }
};
beforeEach(clear);
afterAll(clear);

describe.each(kinds)('a name that changes hands while the hosting is asked (%s)', (kind) => {
  it.each(['expire', 'deactivate'] as const)('two runs of the job at once: %s', async (end) => {
    const name = newName();
    await (end === 'expire' ? ask : connect)(a, name, kind);
    await sql(
      end === 'expire'
        ? `update platform.${KINDS[kind].table} set requested_at = now() - interval '8 days' where hostname = $1`
        : `update platform.${KINDS[kind].table} set failing_since = now() - interval '3 days', checked_at = now() - interval '2 hours' where hostname = $1`,
      [name],
    );
    const [standing, gate] = [signal(), signal()];
    const take = (hostname: string) => removeDomain(hostname, KINDS[kind].project);
    const first = job(kind, async (hostname) => {
      standing.give();
      await gate.given;
      await take(hostname);
    });
    await standing.given;
    await job(kind, take);
    expect(await ownerOf(name, kind)).toBeUndefined();
    await handOver(name, kind, async () => {
      gate.give();
      await first;
    });
  });

  it.each(['active', 'pending'] as const)('a person removes it: %s', async (status) => {
    const name = newName();
    await (status === 'active' ? connect : ask)(a, name, kind);
    const [standing, gate] = [signal(), signal()];
    // The call that comes after the row is gone: a pending name has one before it too.
    let left = status === 'active' ? 1 : 2;
    before.remove = async () => {
      left -= 1;
      if (left > 0) return;
      before.remove = null;
      // The hosting holds it no more when B asks; only the answer is missing.
      await removeDomain(name, KINDS[kind].project);
      standing.give();
      await gate.given;
    };
    const removal = call(a, 'remove', name, kind);
    await standing.given;
    expect(await ownerOf(name, kind)).toBeUndefined();
    await handOver(name, kind, async () => {
      gate.give();
      expect((await removal).status).toBe(200);
    });
  });

  it('a request whose name was removed meanwhile, and whose answer is lost', async () => {
    const name = newName();
    const [standing, gate] = [signal(), signal()];
    before.add = async () => {
      before.add = null;
      standing.give();
      await gate.given;
      throw new Error('hosting: the provider did not answer in time');
    };
    const request = call(a, 'request', name, kind);
    await standing.given;
    expect((await call(a, 'remove', name, kind)).status).toBe(200);
    await handOver(name, kind, async () => {
      gate.give();
      expect((await request).status).not.toBe(200);
    });
  });

  it.each(['is somebody else’s by then', 'cannot be noted again'])(
    'a request that stands still before it asks the hosting: the name %s',
    async (how) => {
      const name = newName();
      const taken = how.startsWith('is');
      const removed: string[] = [];
      before.now = 0;
      before.noted = async () => {
        before.noted = null;
        before.now = ASK_WITHIN_MS + 1;
        if (taken) {
          // Longer than the note stands. A gives the name up meanwhile, B connects it.
          await later(name, 300);
          await sql(`delete from platform.${KINDS[kind].table} where hostname = $1`, [name]);
          await connect(b, name, kind);
        } else {
          before.note = async () => {
            throw new Error('the database is away');
          };
        }
        before.remove = async (hostname) => {
          removed.push(hostname);
        };
      };
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect((await call(a, 'request', name, kind)).status).not.toBe(200);
      log.mockRestore();
      expect([before.noted, before.now]).toEqual([null, ASK_WITHIN_MS + 1]);
      // The hosting was not asked for the name, so there is nothing to take off it.
      expect(removed).toEqual([]);
      expect(hosted(kind)).toEqual(taken ? [name] : []);
      expect(await ownerOf(name, kind)).toBe(taken ? b.tenantId : undefined);
      expect(await notes(name)).toBe(0);
    },
  );

  it('a note that cannot be made again keeps a connected name for the next run of the job', async () => {
    const name = newName();
    await connect(a, name, kind);
    await sql(
      `update platform.${KINDS[kind].table} set failing_since = now() - interval '3 days', checked_at = now() - interval '2 hours' where hostname = $1`,
      [name],
    );
    before.now = 0;
    before.noted = async () => {
      before.noted = null;
      before.now = ASK_WITHIN_MS + 1;
      before.note = async () => {
        throw new Error('the database is away');
      };
    };
    const removed = vi.fn(async () => {});
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await job(kind, removed).catch(() => {});
    log.mockRestore();
    expect([before.noted, before.now]).toEqual([null, ASK_WITHIN_MS + 1]);
    expect(removed).not.toHaveBeenCalled();
    expect(await ownerOf(name, kind)).toBe(a.tenantId);
  });

  it('an adding whose answer is lost after the name went to somebody else takes nothing off', async () => {
    const name = newName();
    const removed: string[] = [];
    before.now = 0;
    before.add = async () => {
      before.add = null;
      before.now = ASK_WITHIN_MS + 1;
      await later(name, 300);
      await sql(`delete from platform.${KINDS[kind].table} where hostname = $1`, [name]);
      await connect(b, name, kind);
      before.remove = async (hostname) => {
        removed.push(hostname);
      };
      throw new Error('hosting: the provider did not answer in time');
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call(a, 'request', name, kind)).status).not.toBe(200);
    log.mockRestore();
    expect(before.add).toBeNull();
    expect(removed).toEqual([]);
    expect([await ownerOf(name, kind), hosted(kind)]).toEqual([b.tenantId, [name]]);
  });

  it('an answer that never came: free for others when its time is over, for the same workspace at once', async () => {
    const name = newName();
    await connect(a, name, kind);
    before.remove = async () => {
      throw new Error('hosting: the provider did not answer in time');
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call(a, 'remove', name, kind)).status).toBe(200);
    log.mockRestore();
    before.remove = null;
    await removeDomain(name, KINDS[kind].project);

    await later(name, 240);
    expect(await call(b, 'request', name, kind)).toMatchObject({ status: 409 });
    await ask(a, name, kind);
    expect((await call(a, 'remove', name, kind)).status).toBe(200);
    // A's later removal was answered; the first one still has its seconds.
    expect((await call(b, 'request', name, kind)).status).toBe(409);
    await later(name, 60);
    await ask(b, name, kind);
    expect([await ownerOf(name, kind), hosted(kind)]).toEqual([b.tenantId, [name]]);
  });
});

/** The notes of the name as they are `seconds` later. */
const later = (name: string, seconds: number) =>
  sql(
    `update platform.hosting_calls set until = until - make_interval(secs => $2::int) where hostname = $1`,
    [name, seconds],
  );
const notes = async (name: string) =>
  Number(
    (
      await sql<{ n: number }>(
        'select count(*)::int as n from platform.hosting_calls where hostname = $1',
        [name],
      )
    )[0]?.n,
  );

describe('the note of a call', () => {
  const api = platformApi('client');
  const other = (run: () => Promise<unknown>) => expect(run()).rejects;

  it('leaves nothing behind once everything was answered', async () => {
    for (const kind of kinds) {
      const name = newName();
      await connect(a, name, kind);
      expect(await notes(name)).toBe(0);
      expect((await call(a, 'remove', name, kind)).status).toBe(200);
      expect(await notes(name)).toBe(0);
    }
  });

  it('is refused for a name of somebody else, for no workspace and for a time out of bounds', async () => {
    for (const kind of kinds) {
      const name = newName();
      await ask(b, name, kind);
      expect(await api.hosting_call_begin(a.tenantId, name, newId(), 60)).toBe(false);
      expect(await notes(name)).toBe(0);
      expect(await api.hosting_call_begin(b.tenantId, name, newId(), 60)).toBe(true);
    }
    const name = newName();
    expect(await api.hosting_call_begin(newId(), name, newId(), 60)).toBe(false);
    for (const seconds of [0, 601]) {
      await other(() => api.hosting_call_begin(a.tenantId, name, newId(), seconds)).toMatchObject({
        code: 'INVALID_LEASE',
      });
    }
    const staff = platformApi('admin');
    await other(() => staff.hosting_call_begin(a.tenantId, name, newId(), 60)).toThrow();
    await other(() => staff.hosting_call_end(a.tenantId, newId())).toThrow();
    expect(await notes(name)).toBe(0);
  });

  it('is its workspace’s alone: nobody else ends or renews it, and what ran out is taken away', async () => {
    const [name, next] = [newName(), newName()];
    const id = newId();
    expect(await api.hosting_call_begin(a.tenantId, name, id, 60)).toBe(true);
    await api.hosting_call_end(b.tenantId, id);
    expect(await api.hosting_call_begin(b.tenantId, name, id, 60)).toBe(false);
    expect(await api.hosting_call_begin(a.tenantId, next, id, 60)).toBe(false);
    expect([await notes(name), await notes(next)]).toEqual([1, 0]);
    await later(name, 60);
    expect(await api.hosting_call_begin(a.tenantId, next, newId(), 60)).toBe(true);
    expect([await notes(name), await notes(next)]).toEqual([0, 1]);
  });

  it('a note and a request at the same moment: never both', async () => {
    for (let round = 0; round < 40; round += 1) {
      const name = newName();
      const wait = () => new Promise((done) => setTimeout(done, round % 4));
      const [noted, given] = await Promise.all([
        (round % 2 ? wait() : Promise.resolve()).then(() =>
          api.hosting_call_begin(a.tenantId, name, newId(), 60),
        ),
        (round % 2 ? Promise.resolve() : wait())
          .then(() => api.portal_domain_request(b.tenantId, name))
          .then(
            () => true,
            (error: { code?: string }) => {
              expect(error.code).toBe('HOSTNAME_TAKEN');
              return false;
            },
          ),
      ]);
      expect(noted).toBe(!given);
      await sql('delete from platform.portal_domains where hostname = $1', [name]);
    }
  });

  it('keeps the name from every other workspace whoever writes the row, and not a free address', async () => {
    const name = newName();
    expect(await api.hosting_call_begin(a.tenantId, name, newId(), 60)).toBe(true);
    const write = (role: 'admin' | 'migrator', tenantId: string, of: string) =>
      withConn(role, 'platform', async (conn) => {
        await conn.query('begin');
        try {
          await conn.query(
            `insert into platform.tenant_domains (hostname, tenant_id, kind, status) values ($1, $2::uuid, $3, 'pending')`,
            [name, tenantId, of],
          );
        } finally {
          await conn.query('rollback');
        }
      });
    for (const role of ['admin', 'migrator'] as const) {
      await expect(write(role, b.tenantId, 'custom')).rejects.toThrow('HOSTNAME_TAKEN');
      await write(role, a.tenantId, 'custom');
      await write(role, b.tenantId, 'subdomain');
    }
  });

  it('is made again when the hosting is asked late, and nothing is asked for a name that went', async () => {
    const name = newName();
    before.now = 0;
    const one = await hostingCall(a.tenantId, name);
    const asked = vi.fn(async () => 'answer');
    before.now += ASK_WITHIN_MS;
    expect(await one?.ask(asked)).toBe('answer');
    await later(name, 240);
    before.now += 1;
    expect(await one?.ask(asked)).toBe('answer');
    await later(name, 240);
    expect((await call(b, 'request', name, 'domains')).status).toBe(409);
    await later(name, 60);
    await ask(b, name, 'domains');
    before.now += ASK_WITHIN_MS + 1;
    // However often it is asked after that, and at once.
    for (let time = 0; time < 3; time += 1) {
      await expect(one?.ask(asked)).rejects.toThrow('not this workspace');
    }
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('that fails or comes too late asks nobody, and the next one is made anew', async () => {
    const name = newName();
    const asked = vi.fn(async () => 'answer');
    before.now = 0;
    const fails = vi.fn(async (): Promise<boolean> => {
      throw new Error('the database is away');
    });
    let answer = async () => true;
    before.note = () => answer();
    const one = await hostingCall(a.tenantId, name);
    before.now += ASK_WITHIN_MS + 1;
    answer = fails;
    for (let time = 0; time < 2; time += 1) {
      // The platform's own error, so that the caller and the log are told what it was.
      const error = await one?.ask(asked).catch((given: unknown) => given);
      expect(error).toMatchObject({ message: 'the database is away' });
      expect(notAsked(error)).toBe(true);
    }
    expect(fails).toHaveBeenCalledTimes(2);
    answer = async () => {
      before.now = (before.now ?? 0) + ASK_WITHIN_MS + 1;
      return true;
    };
    for (let time = 0; time < 2; time += 1) {
      await expect(one?.ask(asked)).rejects.toThrow('too late');
    }
    expect(asked).not.toHaveBeenCalled();
    answer = async () => true;
    expect(await one?.ask(asked)).toBe('answer');
  });
});
