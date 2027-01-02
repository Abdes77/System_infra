// The names a workspace connected (its own domains: the workspace's, the portal's and the websites') leave the
// hosting before the deletion removes the rows that name them (chain E, DOM-D1). The staff process has
// no access to the hosting: the deletion holds in its phase `names`, and the client's job
// `domain-release` takes them off. The hosting is the mock; nothing leaves the process.
import { PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  addDomain,
  type HostingProject,
  mockHostedDomains,
  removeDomain,
  setMockDomains,
} from '@erp/server/adapters';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/index.ts';
import { hostnameHash } from '../../../server/src/domain-proof.ts';
import {
  DOMAIN_RELEASE_ASK_MS,
  DOMAIN_RELEASE_LEASE_SECONDS,
  type DomainReleaseHosting,
  domainReleaseJob,
} from '../../../server/src/domain-release.ts';
import { endOf } from '../../src/auth/subscription-end.ts';
import { DELETION_NAMES_RULE } from '../../src/lifecycle/alert-rules.ts';
import { createDeleteRunner, removalBegun } from '../../src/lifecycle/delete.ts';
import { releasesNames } from '../../src/lifecycle/names.ts';
import {
  cancelOperation,
  createOperation,
  removalBegunSql,
  removalSealedSql,
} from '../../src/lifecycle/operations.ts';
import { runLifecycleTick, runOperationInline } from '../../src/lifecycle/tick.ts';
import { removalBegun as reopenRefused } from '../../src/procedures/reopen.ts';
import {
  newTenant,
  operationRow,
  platformCount,
  quietly,
  stubStores,
  unique,
} from './delete-support.ts';

/** What marks a name as looked at; it is the real one unless a case lets it fail. */
const marking = vi.hoisted(() => vi.fn());
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const platformApi: typeof real.platformApi = (...args) => {
    const api = real.platformApi(...args);
    const domain_check_record: typeof api.domain_check_record = async (...given) => {
      await marking();
      return api.domain_check_record(...given);
    };
    return { ...api, domain_check_record };
  };
  return { ...real, platformApi };
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const budget = { remainingMs: () => 10_000, expired: () => false };

beforeAll(() => {
  stubStores();
});
afterAll(() => {
  vi.unstubAllEnvs();
  setMockDomains({});
});
beforeEach(() => setMockDomains({}));

const rows = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/** A name of the tenant, in its row and at the hosting. */
async function connect(
  tenantId: string,
  project: HostingProject,
  status: 'active' | 'pending' = 'active',
  askedMs = HOUR,
  hostname = `${unique(project)}.example.test`,
): Promise<string> {
  const asked = new Date(Date.now() - askedMs).toISOString();
  if (project === 'portal') {
    await rows(
      `insert into platform.portal_domains (hostname, tenant_id, status, requested_at)
       values ($1, $2::uuid, $3, $4::timestamptz)`,
      [hostname, tenantId, status, asked],
    );
  } else if (project === 'site') {
    await rows(
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, requested_at)
       values ($1, $2::uuid, $3::uuid, 'custom', $4, $5::timestamptz)`,
      [hostname, tenantId, newId(), status, asked],
    );
  } else {
    await rows(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, requested_at)
       values ($1, $2::uuid, 'custom', $3, $4::timestamptz)`,
      [hostname, tenantId, status, asked],
    );
  }
  await addDomain(hostname, project);
  return hostname;
}
const rowsNamed = async (hostname: string) =>
  (await platformCount('platform.tenant_domains where hostname = $1', hostname)) +
  (await platformCount('platform.portal_domains where hostname = $1', hostname)) +
  (await platformCount('platform.site_domains where hostname = $1', hostname));
const hosted = () =>
  (['client', 'portal', 'site'] as const).flatMap((p) => [...mockHostedDomains(p)]).sort();
const held = async (hostname: string) =>
  (
    await rows<{ tenant_id: string | null }>(
      'select tenant_id::text as tenant_id from platform.hostname_holds where name_hash = $1',
      [hostnameHash(hostname)],
    )
  ).map((r) => r.tenant_id);

let later = 0;
/** One look of the deletion; each a little over a minute after the last on the tick's time line. */
const look = (id: string, releaseNames: boolean | 'default' = true) => {
  later += 61_000;
  return runOperationInline(id, 60_000, {
    now: new Date(Date.now() + later),
    clock: () => 0,
    seams: {
      runners: {
        delete: createDeleteRunner({
          cancelSubscriptions: false,
          ...(releaseNames === 'default' ? {} : { releaseNames }),
        }),
      },
    },
  });
};
const TABLES = ['tenant_domains', 'portal_domains', 'site_domains'] as const;
/** The leases of the tenant's names as they are `seconds` later. */
const pass = async (tenantId: string, seconds: number) => {
  for (const table of TABLES) {
    await rows(
      `update platform.${table} set release_until = release_until - make_interval(secs => $2::int)
        where tenant_id = $1::uuid`,
      [tenantId, seconds],
    );
  }
};
/** Something one side waits for and the other gives. */
const signal = () => {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
};
/** One run of a process, beside whatever another one has under way. */
const runNow = (tenantId: string, hosting?: DomainReleaseHosting) =>
  domainReleaseJob({
    memory: { quietUntil: null },
    tenantIds: [tenantId],
    ...(hosting ? { hosting } : {}),
  }).run('', budget);
/** One run some minutes after the last: what an earlier one leased and did not end is free again. */
const release = async (tenantId: string, hosting?: DomainReleaseHosting) => {
  await pass(tenantId, DOMAIN_RELEASE_LEASE_SECONDS);
  await runNow(tenantId, hosting);
};
const progressOf = async (id: string) =>
  ((await operationRow(id)) as { progress: Record<string, unknown> }).progress;

describe('a deletion and the names the workspace connected', () => {
  it('names no day the data is kept until once it is gone, while it holds for the names', async () => {
    const { tenantId } = await newTenant('names');
    await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    const said = await endOf({ id: tenantId, status: 'closed' });
    expect(said.keep).toMatchObject({ days: expect.any(Number), until: expect.any(String) });
    const kept = { keep: { days: said.keep?.days, until: said.keep?.until } };

    expect(await look(id)).toBe('running');
    expect(await progressOf(id)).toMatchObject({ phase: 'names' });
    expect(await endOf({ id: tenantId, status: 'closed' })).not.toHaveProperty('keep');

    // One that failed is followed by another, whose day staff have to see, but what is left is not kept whole:
    // no day it is kept until. The mark alone removed nothing, in one that runs and in one that failed.
    const as = (state: string, cursor: Record<string, unknown>) =>
      rows(
        `update platform.tenant_operations set state = $2, cursor = $3::text::jsonb where id = $1::uuid`,
        [id, state, JSON.stringify(cursor)],
      );
    const removalStartedAt = new Date().toISOString();
    for (const cursor of [{ phase: 'objects', filesRemoved: 1 }, { phase: 'purge' }]) {
      await as('failed', { ...cursor, removalStartedAt });
      expect((await endOf({ id: tenantId, status: 'closed' })).keep).toEqual({
        ...said.keep,
        until: null,
        pending: null,
      });
    }
    // The next one waits for its day, and that is said.
    const next = await createOperation(tenantId, 'delete', {
      requestedBy: crypto.randomUUID(),
      notBefore: new Date(Date.now() + 86_400_000),
    });
    expect((await endOf({ id: tenantId, status: 'closed' })).keep).toMatchObject({
      until: null,
      pending: expect.any(String),
    });
    await rows(`delete from platform.tenant_operations where id = $1::uuid returning id`, [
      next.id,
    ]);
    for (const state of ['failed', 'running']) {
      await as(state, { phase: 'objects', removalStartedAt });
      expect(await endOf({ id: tenantId, status: 'closed' })).toMatchObject(kept);
    }
  });

  it('leaves no name at the hosting, and keeps the note of each connected one', async () => {
    const { tenantId } = await newTenant('names');
    const names = [
      await connect(tenantId, 'client'),
      await connect(tenantId, 'portal'),
      await connect(tenantId, 'site'),
    ];
    const asked = await connect(tenantId, 'client', 'pending');
    const other = await newTenant('names', 'active');
    const kept = [await connect(other.tenantId, 'client'), await connect(other.tenantId, 'site')];
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });

    // The data is gone, the workspace is not: it holds, and says for what.
    expect(await look(id)).toBe('running');
    expect(await progressOf(id)).toMatchObject({
      phase: 'names',
      waitingFor: 'names',
      names: [...names, asked].sort(),
    });
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
    expect(
      await platformCount('platform.deletion_certificates where tenant_id = $1::uuid', tenantId),
    ).toBe(0);

    await release(tenantId);
    expect(hosted()).toEqual(kept.sort());
    expect(await look(id)).toBe('done');
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    // The names stand nowhere any more, also not in what is left of the operation.
    expect(JSON.stringify(await operationRow(id))).not.toContain('example.test');
    for (const name of names) expect(await held(name)).toEqual([null]);
    expect(await held(asked)).toEqual([]);
  });

  it('holds while the hosting gives no answer, and no longer', async () => {
    const { tenantId } = await newTenant('names');
    const all = [
      await connect(tenantId, 'client'),
      await connect(tenantId, 'portal'),
      await connect(tenantId, 'site'),
    ];
    const [a] = all;
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    expect(await look(id)).toBe('running');
    const { since } = { since: (await progressOf(id)).waitingSince };

    const asked: string[] = [];
    const down = async (hostname: string) => {
      asked.push(hostname);
      throw new Error('hosting: the provider did not answer in time');
    };
    for (let i = 0; i < 6; i += 1) {
      await expect(quietly(() => release(tenantId, down))).rejects.toThrow('still at the hosting');
    }
    // One name does not keep the other from its turn; no row went, and the note is there already.
    expect(asked).toEqual([...all, ...all]);
    expect(hosted()).toEqual([...all].sort());
    expect(await held(a as string)).toEqual([tenantId]);
    expect(await look(id)).toBe('running');
    expect(await progressOf(id)).toMatchObject({
      names: [...all].sort(),
      waitingSince: since,
    });
    // Far more looks than an operation has attempts.
    for (let i = 0; i < 12; i += 1) expect(await look(id)).toBe('running');

    await release(tenantId);
    expect(await look(id)).toBe('done');
    expect(hosted()).toEqual([]);
  });

  it.each(['client', 'portal', 'site'] as const)(
    "two runs at once (%s): a name that was ended is somebody else's, and no late removal takes it",
    async (project) => {
      const { tenantId } = await newTenant('names');
      const name = await connect(tenantId, project);
      const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
      await look(id);

      // The first run stands before the hosting with its removal; the second one comes meanwhile.
      const standing = signal();
      const gate = signal();
      const first = runNow(tenantId, async (hostname, of) => {
        standing.give();
        await gate.given;
        await removeDomain(hostname, of);
      });
      await standing.given;
      await runNow(tenantId);

      // Whoever asks for the name once its row is gone has it at once.
      const next = await newTenant('names', 'active');
      const isFree = (await rowsNamed(name)) === 0;
      if (isFree) await connect(next.tenantId, project, 'active', HOUR, name);
      gate.give();
      await first;
      expect(hosted()).toEqual(isFree ? [name] : []);
      expect(isFree).toBe(false);
      expect(await rowsNamed(name)).toBe(0);
      expect(await look(id)).toBe('done');
    },
  );

  it('a name whose removal gave no clear answer stays leased: nobody asks again before its time', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const beside = await connect(tenantId, 'portal');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const asked: string[] = [];
    const late = async (hostname: string) => {
      asked.push(hostname);
      throw new Error('hosting: the provider did not answer in time');
    };
    await expect(quietly(() => runNow(tenantId, late))).rejects.toThrow('still at the hosting');
    expect(asked).toEqual([name]);
    await pass(tenantId, DOMAIN_RELEASE_LEASE_SECONDS - 10);
    // The other name has its turn meanwhile.
    await runNow(tenantId);
    expect([await rowsNamed(name), await rowsNamed(beside)]).toEqual([1, 0]);
    expect(hosted()).toEqual([name]);
    await pass(tenantId, 10);
    await runNow(tenantId);
    expect([await rowsNamed(name), hosted()]).toEqual([0, []]);
    expect(await look(id)).toBe('done');
  });

  it('a run that had its name for too long before it asks the hosting does not ask', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const asked: string[] = [];
    const after = async (ms: number) => {
      await pass(tenantId, DOMAIN_RELEASE_LEASE_SECONDS);
      await domainReleaseJob({
        memory: { quietUntil: null },
        tenantIds: [tenantId],
        watch: () => () => ms,
        hosting: async (hostname) => void asked.push(hostname),
      }).run('', budget);
    };
    await expect(quietly(() => after(DOMAIN_RELEASE_ASK_MS + 1))).rejects.toThrow();
    expect([asked, await rowsNamed(name)]).toEqual([[], 1]);
    await after(DOMAIN_RELEASE_ASK_MS);
    expect([asked, await rowsNamed(name)]).toEqual([[name], 0]);
    expect(await look(id)).toBe('done');
  });

  it('a row that is gone when its removal comes back: an error that says so, and nothing else', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    // As a run of the release before, which knows no lease.
    const gone = runNow(tenantId, async (hostname, of) => {
      await removeDomain(hostname, of);
      await platformApi('client').domain_deactivate(tenantId, hostname);
    });
    await expect(quietly(() => gone)).rejects.toMatchObject({
      cause: {
        message: 'domains: the name was no longer leased to this run when its removal came back',
      },
    });
    expect(await rowsNamed(name)).toBe(0);
    expect(await look(id)).toBe('done');
  });

  it('a name that cannot be marked as looked at is told in the log, one that is gone is not', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const told = () =>
      log.mock.calls.filter(([text]) => String(text).includes('marked as looked at'));
    const fails = () =>
      runNow(tenantId, async () => {
        await pass(tenantId, DOMAIN_RELEASE_LEASE_SECONDS);
        throw new Error('no answer');
      });
    marking.mockClear();
    try {
      marking.mockRejectedValueOnce(new PlatformApiError('DOMAIN_NOT_FOUND'));
      await expect(fails()).rejects.toMatchObject({ cause: { message: 'no answer' } });
      expect(told()).toHaveLength(0);
      marking.mockRejectedValueOnce(new Error('the database is away'));
      await expect(fails()).rejects.toMatchObject({ cause: { message: 'no answer' } });
      expect(told()).toHaveLength(1);
      expect(marking).toHaveBeenCalledTimes(2);
    } finally {
      marking.mockReset();
      log.mockRestore();
    }
    expect(await rowsNamed(name)).toBe(1);
    await quietly(() => runNow(tenantId, removeDomain));
    expect(await look(id)).toBe('done');
  });

  it('a removal that took longer than its lease ends no row, also when another run has the name by then', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const slow =
      (after: () => Promise<unknown>) => async (hostname: string, of: HostingProject) => {
        await removeDomain(hostname, of);
        await pass(tenantId, DOMAIN_RELEASE_LEASE_SECONDS);
        await after();
      };
    await expect(
      quietly(() =>
        runNow(
          tenantId,
          slow(async () => {}),
        ),
      ),
    ).rejects.toThrow();
    expect(await rowsNamed(name)).toBe(1);

    const api = platformApi('client');
    const of = { tenantId, kind: 'workspace', hostname: name } as const;
    const other = newId();
    await expect(
      quietly(() =>
        runNow(
          tenantId,
          slow(async () => expect(await api.hostname_release_begin(of, other, 60)).toBe(true)),
        ),
      ),
    ).rejects.toThrow();
    expect(await rowsNamed(name)).toBe(1);
    expect(await api.hostname_release_end(of, newId())).toBe(false);
    expect(await api.hostname_release_end(of, other)).toBe(true);
    expect(await rowsNamed(name)).toBe(0);
    expect(await look(id)).toBe('done');
  });

  it('leases only a name its deletion waits for, of that workspace and kind, and to one at a time', async () => {
    const api = platformApi('client');
    const { tenantId } = await newTenant('names');
    const other = await newTenant('names', 'active');
    const theirs = await connect(other.tenantId, 'client');
    for (const [project, kind] of [
      ['client', 'workspace'],
      ['portal', 'portal'],
      ['site', 'site'],
    ] as const) {
      const hostname = await connect(tenantId, project);
      const of = { tenantId, kind, hostname };
      if (project === 'client') {
        expect(await api.hostname_release_begin(of, newId(), 60)).toBe(false);
        const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
        expect(await api.hostname_release_begin(of, newId(), 60)).toBe(false);
        await look(id);
      }
      const wrong = [
        { ...of, kind: kind === 'portal' ? ('site' as const) : ('portal' as const) },
        { ...of, tenantId: other.tenantId },
        { ...of, hostname: theirs },
        { ...of, tenantId: other.tenantId, hostname: theirs },
      ];
      for (const one of wrong)
        expect(await api.hostname_release_begin(one, newId(), 60)).toBe(false);
      const leases = Array.from({ length: 8 }, () => newId());
      const got = await Promise.all(leases.map((l) => api.hostname_release_begin(of, l, 60)));
      expect(got.filter(Boolean)).toHaveLength(1);
      const lease = leases[got.indexOf(true)] as string;
      for (const one of wrong) expect(await api.hostname_release_end(one, lease)).toBe(false);
      expect(await rowsNamed(hostname)).toBe(1);
      expect(await api.hostname_release_end(of, lease)).toBe(true);
      expect(await rowsNamed(hostname)).toBe(0);
      expect(await api.hostname_release_end(of, lease)).toBe(false);
    }
    expect(await rowsNamed(theirs)).toBe(1);
    const any = { tenantId, kind: 'portal', hostname: theirs } as const;
    for (const seconds of [0, 601])
      await expect(api.hostname_release_begin(any, newId(), seconds)).rejects.toMatchObject({
        code: 'INVALID_LEASE',
      });
    await expect(platformApi('admin').hostname_release_begin(any, newId(), 60)).rejects.toThrow();
    await expect(platformApi('admin').hostname_release_end(any, newId())).rejects.toThrow();
  });

  it('takes the notes of calls to the hosting that ran out with it, and a standing one loses its id', async () => {
    const { tenantId } = await newTenant('names');
    const at = `${unique('note')}.example.test`;
    await rows(
      `insert into platform.hosting_calls (id, tenant_id, hostname, until)
       select gen_random_uuid(), $1::uuid, $2, clock_timestamp() + make_interval(secs => x)
         from unnest('{-1,300}'::int[]) x`,
      [tenantId, at],
    );
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    expect(await look(id)).toBe('done');
    const left = 'select tenant_id from platform.hosting_calls where hostname = $1';
    expect(await rows(left, [at])).toEqual([{ tenant_id: null }]);
    await rows('delete from platform.hosting_calls where hostname = $1', [at]);
  });

  it('cannot be cancelled, taken over or opened again while it holds', async () => {
    const { tenantId } = await newTenant('names');
    await connect(tenantId, 'portal');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    expect(await look(id)).toBe('running');
    await expect(cancelOperation(id, 'by_staff')).rejects.toMatchObject({
      code: 'not_cancellable',
    });
    await expect(createOperation(tenantId, 'delete', {})).rejects.toMatchObject({
      code: 'operation_open',
    });
    expect(await withConn('admin', 'platform', (c) => removalBegun(tenantId, c as never))).toBe(
      true,
    );
    expect(await withConn('admin', 'platform', (c) => reopenRefused(c as never, tenantId))).toBe(
      true,
    );
    // Not before its time either: another tick finds nothing to claim.
    const again = await runOperationInline(id, 60_000, { now: new Date(Date.now() + later) });
    expect(again).toBe('running');
    await release(tenantId);
    expect(await look(id)).toBe('done');
  });

  it('never holds for a workspace without names, nor in a local run or a test', async () => {
    const none = await newTenant('names');
    const first = await createOperation(none.tenantId, 'delete', { requestedBy: null });
    expect(await look(first.id)).toBe('done');
    const named = await newTenant('names');
    await connect(named.tenantId, 'client');
    const second = await createOperation(named.tenantId, 'delete', { requestedBy: null });
    expect(releasesNames()).toBe(false);
    expect(await look(second.id, 'default')).toBe('done');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(releasesNames()).toBe(true);
    vi.stubEnv('VERCEL_ENV', '');
  });

  it('gives the job the names of closing workspaces of its region only, in that phase only', async () => {
    const leaving = async (region = 'eu') =>
      (await platformApi('client').hostnames_leaving(region, 1000)).map((n) => n.hostname);
    const { tenantId } = await newTenant('names');
    const mine = await connect(tenantId, 'client');
    expect(await leaving()).not.toContain(mine);
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    expect(await leaving()).not.toContain(mine);
    await look(id);
    expect(await leaving()).toContain(mine);
    expect(await leaving('na')).not.toContain(mine);
    await expect(platformApi('admin').hostnames_leaving('eu', 5)).rejects.toThrow();
    await expect(platformApi('client').hostnames_leaving('eu', 0)).rejects.toMatchObject({
      code: 'INVALID_LIMIT',
    });
    await release(tenantId);
    await look(id);
  });

  it('does not wait for the free address of a website, which goes with the workspace', async () => {
    const { tenantId } = await newTenant('names');
    const free = `${unique('free')}.sites.example.test`;
    await rows(
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
       values ($1, $2::uuid, $3::uuid, 'subdomain', 'active')`,
      [free, tenantId, newId()],
    );
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    expect(await look(id)).toBe('done');
    expect(await platformCount('platform.site_domains where hostname = $1', free)).toBe(0);
  });

  describe('the main domain of the platform (Q45.1209)', () => {
    // Not all of them: the stores of this file are stubbed too.
    const setting = process.env.APP_DOMAIN ?? '';
    afterEach(() => void vi.stubEnv('APP_DOMAIN', setting));
    /** A company that is being deleted and has `names`; its deletion, which holds for them. */
    const leavingWith = async (project: HostingProject, names: readonly string[]) => {
      const { tenantId } = await newTenant('names');
      for (const name of names) await connect(tenantId, project, 'active', HOUR, name);
      const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
      expect(await look(id)).toBe('running');
      return { tenantId, id };
    };

    it('stays at the hosting when its company is deleted, with its www., and only these two', async () => {
      const main = `${unique('main')}.example.test`;
      vi.stubEnv('APP_DOMAIN', main);
      const both = [main, `www.${main}`];
      const others = [
        `shop.${main}`,
        `www.shop.${main}`,
        `www.www.${main}`,
        `my${main}`,
        `w${main}`,
      ];
      const { tenantId, id } = await leavingWith('site', [...both, ...others]);
      const asked: string[] = [];
      await release(tenantId, async (hostname, project) => {
        asked.push(hostname);
        await removeDomain(hostname, project);
      });
      expect(asked.sort()).toEqual([...others].sort());
      expect(hosted()).toEqual([...both].sort());
      // Nobody needs a proof for them: no company can ask for them (main-domain-apart.test.ts).
      for (const name of both) expect(await held(name)).toEqual([]);
      for (const name of others) expect(await held(name)).toEqual([tenantId]);
      expect(await look(id)).toBe('done');
      expect(
        await platformCount('platform.site_domains where tenant_id = $1::uuid', tenantId),
      ).toBe(0);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    });

    it.each(['%:443', ' %. '])('stays however APP_DOMAIN is written: "%s"', async (given) => {
      const main = `${unique('main')}.example.test`;
      vi.stubEnv('APP_DOMAIN', given.replace('%', main.toUpperCase()));
      const { tenantId, id } = await leavingWith('site', [main, `www.${main}`]);
      await release(tenantId);
      expect(hosted()).toEqual([main, `www.${main}`].sort());
      expect(await look(id)).toBe('done');
    });

    it('two runs at once end both rows and ask for neither name', async () => {
      const main = `${unique('main')}.example.test`;
      vi.stubEnv('APP_DOMAIN', main);
      const { tenantId, id } = await leavingWith('site', [main, `www.${main}`]);
      const asked: string[] = [];
      const ask = async (hostname: string) => void asked.push(hostname);
      await Promise.all([runNow(tenantId, ask), runNow(tenantId, ask)]);
      expect(asked).toEqual([]);
      for (const name of [main, `www.${main}`]) expect(await rowsNamed(name)).toBe(0);
      expect(await look(id)).toBe('done');
    });

    it.each(['client', 'portal'] as const)(
      'as a name of the project %s it goes as any other',
      async (project) => {
        const main = `${unique('main')}.example.test`;
        vi.stubEnv('APP_DOMAIN', main);
        const { tenantId, id } = await leavingWith(project, [main, `www.${main}`]);
        await release(tenantId);
        expect(hosted()).toEqual([]);
        expect(await held(main)).toEqual([tenantId]);
        expect(await look(id)).toBe('done');
      },
    );

    it.each(['', ' ', 'https://%', '.%'])(
      'no name stays while APP_DOMAIN is "%s"',
      async (given) => {
        const name = `${unique('main')}.example.test`;
        vi.stubEnv('APP_DOMAIN', given.replace('%', name));
        const { tenantId, id } = await leavingWith('site', [name, `www.${name}`]);
        await release(tenantId);
        expect(hosted()).toEqual([]);
        expect(await held(name)).toEqual([tenantId]);
        expect(await look(id)).toBe('done');
      },
    );
  });

  it('leaves a request that may still be under way until it is over', async () => {
    const { tenantId } = await newTenant('names');
    const young = await connect(tenantId, 'client', 'pending', MINUTE);
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    await release(tenantId);
    expect(hosted()).toEqual([young]);
    await domainReleaseJob({
      memory: { quietUntil: null },
      tenantIds: [tenantId],
      now: () => new Date(Date.now() + 10 * MINUTE),
    }).run('', budget);
    expect(hosted()).toEqual([]);
    expect(await look(id)).toBe('done');
  });

  it('asks at most once in 50 seconds, however many workspaces the sweep visits', async () => {
    const { tenantId } = await newTenant('names');
    await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const hosting = vi.fn(async () => {
      throw new Error('down');
    });
    let now = Date.now();
    const job = domainReleaseJob({
      memory: { quietUntil: null },
      tenantIds: [tenantId],
      now: () => new Date(now),
      hosting,
    });
    await expect(quietly(() => job.run('', budget))).rejects.toThrow();
    await job.run('', budget);
    expect(hosting).toHaveBeenCalledTimes(1);
    now += DOMAIN_RELEASE_LEASE_SECONDS * 1000;
    await pass(tenantId, DOMAIN_RELEASE_LEASE_SECONDS);
    await expect(quietly(() => job.run('', budget))).rejects.toThrow();
    expect(hosting).toHaveBeenCalledTimes(2);
    await release(tenantId);
    await look(id);
  });

  it('deletion_names: alarms staff after 6 hours, with the number and no name', async () => {
    const { tenantId } = await newTenant('names');
    await connect(tenantId, 'client');
    await connect(tenantId, 'portal');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const at = (ms: number) =>
      DELETION_NAMES_RULE.evaluate({ now: new Date(Date.now() + ms), tenantIds: [tenantId] });
    expect(await at(6 * HOUR - MINUTE)).toEqual([]);
    expect(await at(6 * HOUR + MINUTE)).toEqual([
      {
        key: `deletion_names:${tenantId}`,
        subjectId: tenantId,
        params: { tenantId, names: 2 },
      },
    ]);
    await release(tenantId);
    expect(await look(id)).toBe('done');
    expect(await at(6 * HOUR + MINUTE)).toEqual([]);
  });

  it('without a token in production the job asks nobody and removes no row', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('HOSTING_API_TOKEN', '');
    try {
      await expect(quietly(() => release(tenantId))).rejects.toThrow('still at the hosting');
    } finally {
      vi.stubEnv('VERCEL_ENV', '');
    }
    expect(hosted()).toEqual([name]);
    expect(await look(id)).toBe('running');
    await release(tenantId);
    expect(await look(id)).toBe('done');
  });

  it('without the project of the websites the job keeps their names, and only theirs', async () => {
    const { tenantId } = await newTenant('names');
    const site = await connect(tenantId, 'site');
    await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: URL, init: { method: string }) => {
      asked.push(`${init.method} ${url.pathname.split('/')[3]}`);
      return new Response('{}', { status: 200 });
    });
    for (const [key, value] of Object.entries({
      VERCEL_ENV: 'production',
      HOSTING_API_TOKEN: 'token-for-tests',
      HOSTING_PROJECT_ID: 'prj_client',
      HOSTING_SITE_PROJECT_ID: '',
    })) {
      vi.stubEnv(key, value);
    }
    try {
      // Two runs: each ends with its first error, and the next begins with another name.
      for (let i = 0; i < 2; i += 1) await quietly(() => release(tenantId)).catch(() => {});
    } finally {
      vi.unstubAllGlobals();
      for (const key of ['VERCEL_ENV', 'HOSTING_API_TOKEN', 'HOSTING_PROJECT_ID']) {
        vi.stubEnv(key, '');
      }
    }
    expect(asked).toEqual(['DELETE prj_client']);
    expect(await held(site)).toEqual([tenantId]);
    expect(await look(id)).toBe('running');
    expect(await progressOf(id)).toMatchObject({ names: [site] });
    await release(tenantId);
    expect(await look(id)).toBe('done');
  });

  it('holds also when it was past the purge already, and every reader knows the phase by itself', async () => {
    const { tenantId } = await newTenant('names');
    await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    const cursor = (text: string, params: unknown[] = []) =>
      rows(`update platform.tenant_operations set ${text} where id = $1::uuid`, [id, ...params]);
    // One of an earlier release stood in `platform` when this one came.
    await cursor(`cursor = cursor || '{"phase":"platform"}', lease_until = null`);
    expect(await look(id)).toBe('running');
    expect(await progressOf(id)).toMatchObject({ phase: 'names' });
    const [kept] = await rows<{ cursor: Record<string, unknown> }>(
      'select cursor from platform.tenant_operations where id = $1::uuid',
      [id],
    );
    // The phase alone says that the removal began and the database was closed.
    await cursor(`cursor = '{"phase":"names"}'`);
    const [said] = await rows<{ begun: boolean; sealed: boolean }>(
      `select ${removalBegunSql('o')} as begun, ${removalSealedSql('o')} as sealed
         from platform.tenant_operations o where o.id = $1::uuid`,
      [id],
    );
    expect(said).toEqual({ begun: true, sealed: true });
    await cursor('cursor = $2::text::jsonb', [JSON.stringify(kept?.cursor)]);
    // A process that would not hold by its own settings leaves it held.
    expect(await look(id, false)).toBe('running');
    expect(hosted()).toHaveLength(1);
    await release(tenantId);
    expect(await look(id)).toBe('done');
  });

  it('a later deletion finishes what a failed one left, and no name stays with either', async () => {
    const { tenantId } = await newTenant('names');
    await connect(tenantId, 'client');
    const first = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(first.id);
    await rows(
      `update platform.tenant_operations
          set state = 'failed', error_code = 'x', finished_at = now(), lease_until = null
        where id = $1::uuid`,
      [first.id],
    );
    const second = await createOperation(tenantId, 'delete', { requestedBy: null });
    expect(await look(second.id)).toBe('running');
    await release(tenantId);
    expect(await look(second.id)).toBe('done');
    for (const { id } of [first, second]) {
      expect(JSON.stringify(await operationRow(id))).not.toContain('example.test');
    }
  });

  it('two runs of the job at the same moment end a name once, without an error', async () => {
    const { tenantId } = await newTenant('names');
    const name = await connect(tenantId, 'client');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
    await look(id);
    // The second run comes while the first waits for the hosting: it leaves the name to the first.
    const asked: string[] = [];
    await runNow(tenantId, async (hostname, of) => {
      await runNow(tenantId, async (again) => void asked.push(again));
      expect(await rowsNamed(name)).toBe(1);
      await removeDomain(hostname, of);
    });
    expect([asked, hosted(), await rowsNamed(name)]).toEqual([[], [], 0]);
    expect(await look(id)).toBe('done');
  });

  it('a tick passes by what only holds and works on the next operation', async () => {
    const holding = [await newTenant('names'), await newTenant('names')];
    const ids: string[] = [];
    for (const { tenantId } of holding) {
      await connect(tenantId, 'client');
      const { id } = await createOperation(tenantId, 'delete', { requestedBy: null });
      await look(id);
      ids.push(id);
    }
    const plain = await newTenant('names');
    const work = await createOperation(plain.tenantId, 'delete', { requestedBy: null });
    const runner = createDeleteRunner({ cancelSubscriptions: false, releaseNames: true });
    later += 120_000;
    // Last in the order of the claims: the two that hold come first.
    await rows(
      'update platform.tenant_operations set created_at = $2::timestamptz where id = $1::uuid',
      [work.id, new Date(Date.now() + later).toISOString()],
    );
    const tick = await runLifecycleTick({
      budgetMs: 60_000,
      now: new Date(Date.now() + later),
      clock: () => 0,
      seams: {
        runners: { delete: runner },
        tenantIds: [...holding.map((t) => t.tenantId), plain.tenantId],
        hourly: {},
        perTick: [],
      },
    });
    expect(tick.operation).toEqual({ kind: 'delete', outcome: 'done' });
    const looked = await rows<{ n: number }>(
      `select count(*)::int as n from platform.tenant_operations
        where id = any($1::uuid[]) and state = 'running' and lease_until > $2::timestamptz`,
      [ids, new Date(Date.now() + later).toISOString()],
    );
    expect(looked).toEqual([{ n: 2 }]);
    expect(((await operationRow(work.id)) as { state: string }).state).toBe('done');
    for (const { tenantId } of holding) await release(tenantId);
    for (const id of ids) expect(await look(id)).toBe('done');
  });
});
