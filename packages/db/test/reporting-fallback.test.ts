// TS9AS02 (design part-32 2.13; autobuild SPEC Q32.3): a read of a reporting handle never fails
// because the copy is behind, broken or gone. A fallback to the database itself writes one
// `reporting.fallback` line per 10 s per database id; a read cancelled on the copy by a recovery
// conflict, or one that loses its connection to the copy, runs once more on the database itself.
// The stand-in for the copy is the test database itself under this file's `application_name`; a
// closed port and a closable TCP relay stand in for a copy that is gone. URLs are built at run time.
import { createServer, type Server, type Socket, connect as tcpConnect } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, TenantReadTx, TestTenant } from '../src/contract.ts';
import { commitChange, getTenantDb, reportingState } from '../src/index.ts';
import { dropReportingState, logReportingFallback } from '../src/reporting.ts';
import {
  closeConnections,
  createTestTenant,
  endReportingPools,
  newTenantId,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
} from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const NAME = 'erp_reporting_ts9as02';
const MAIN_VAR = 'REPORTING_TENANT_DATABASE_URL';
const REPORTING = { copy: 'reporting' } as const;
const TOPIC = 'test.ts9as02';
const CONFLICT = { code: '40001', message: 'canceling statement due to conflict with recovery' };
/** The same cancel when the read's buffer pin deadlocks with replay: PostgreSQL gives it 40P01. */
const DEADLOCK_CONFLICT = { ...CONFLICT, code: '40P01' };

const stub = (vars: Record<string, string>): void => {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
};
/** The stand-in URL of `main`, built at run time from the test env. */
const standInUrl = (): URL => {
  const [url] = Object.values(reportingStandInEnv('main', NAME));
  if (!url) throw new Error('no stand-in URL');
  return new URL(url);
};

/** A local TCP port nothing listens on: taken from the system, then released. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!address || typeof address === 'string') throw new Error('no port');
  return address.port;
}

/** The refusal of a password as a proxy in front of a server may write it: severity `ERROR`. */
const PASSWORD_REFUSED = (() => {
  const fields = Buffer.from('SERROR\0C28P01\0Mpassword authentication failed\0\0');
  const head = Buffer.alloc(5, 'E');
  head.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([head, fields]);
})();

/**
 * A TCP relay to the stand-in's server on a local port; `close` makes that port refuse, and after
 * `refusePassword` it ends its connections and answers every new one with `PASSWORD_REFUSED`. After
 * `swallow(word)` the first connection that sends `word` hears nothing more, though it stays
 * open; `held` says whether the other side still keeps it.
 */
async function relay(to: URL): Promise<{
  port: number;
  refusePassword(): void;
  swallow(word: string): void;
  held(): boolean;
  close(): Promise<void>;
}> {
  const sockets = new Set<Socket>();
  let refusing = false;
  let word: string | null = null;
  let silenced: Socket | null = null;
  const server: Server = createServer((client) => {
    if (refusing) {
      client.on('error', () => {});
      client.once('data', () => client.end(PASSWORD_REFUSED));
      return;
    }
    const upstream = tcpConnect(Number(to.port || 5432), to.hostname);
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.on('error', () => {});
      s.on('close', () => sockets.delete(s));
    }
    let silent = false;
    client.on('data', (sent) => {
      if (word !== null && sent.includes(word)) {
        word = null;
        silent = true;
        silenced = client;
      }
      if (!silent) upstream.write(sent);
    });
    client.on('end', () => upstream.end());
    upstream.pipe(client);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return {
    port: address.port,
    refusePassword: () => {
      refusing = true;
      for (const s of sockets) s.destroy();
    },
    swallow: (next) => {
      word = next;
    },
    held: () => silenced !== null && !silenced.destroyed,
    close: async () => {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      for (const s of sockets) s.destroy();
      await closed;
    },
  };
}

interface Seen {
  app: string;
  tenant: string;
  source: TenantReadTx['source'];
  rows: string[];
}
/** Where a read ran and the rows of this file's outbox topic it saw. */
async function see(tx: TenantReadTx): Promise<Seen> {
  const [where] = await tx.query<{ app: string; tenant: string }>(
    `select current_setting('application_name') as app,
            current_setting('app.tenant_id', true) as tenant`,
  );
  const rows = await tx.query<{ id: string }>(
    'select id::text as id from tenant.outbox where topic = $1 order by id',
    [TOPIC],
  );
  if (!where) throw new Error('no row');
  return { ...where, source: tx.source, rows: rows.map((r) => r.id) };
}

describe('TS9AS02: fallback line, recovery-conflict rerun and connection rerun of a reporting read', () => {
  let tenant: TestTenant;
  let lines: string[];
  let expected: string[];

  beforeAll(async () => {
    tenant = await createTestTenant();
    for (let i = 0; i < 3; i++) {
      const request = newTenantId();
      const change: Change<number> = {
        actor: { userId: null, staffId: newTenantId(), requestId: request },
        action: 'test.write',
        object: { kind: 'test', id: request },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => 1,
        audit: () => ({ request }),
        events: () => [{ topic: TOPIC, payload: { request } }],
      };
      await commitChange(getTenantDb(tenant.tenantId, 'admin'), change);
    }
    expected = (await getTenantDb(tenant.tenantId, 'client').read(see)).rows;
    expect(expected).toHaveLength(3);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    setReportingProbeForTests(null);
    vi.unstubAllEnvs();
    await endReportingPools();
  });
  beforeEach(() => {
    setReportingProbeForTests(null);
    stub(reportingStandInEnv(tenant.databaseId, NAME));
    lines = [];
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      const line = String(args[0]);
      if (line.startsWith('reporting.fallback ')) lines.push(line);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setReportingProbeForTests(null);
    vi.unstubAllEnvs();
  });

  const read = () => getTenantDb(tenant.tenantId, 'client', REPORTING).read(see);
  const line = (reason: string, databaseId = tenant.databaseId) =>
    `reporting.fallback ${JSON.stringify({ databaseId, reason })}`;
  const expectMain = (seen: Seen) => {
    expect(seen.app).not.toBe(NAME);
    expect(seen.tenant).toBe(tenant.tenantId);
    expect(seen.source).toBe('main');
    expect(seen.rows).toEqual(expected);
  };
  const expectNoSecret = () => {
    for (const l of lines) {
      expect(l).not.toMatch(/postgres(ql)?:\/\//);
      expect(l).not.toContain(tenant.tenantId);
      expect(l).not.toMatch(/select/i);
    }
  };

  it('the stand-in itself serves the same rows (the baseline)', async () => {
    const seen = await read();
    expect(seen.app).toBe(NAME);
    expect(seen.source).toBe('reporting');
    expect(seen.tenant).toBe(tenant.tenantId);
    expect(seen.rows).toEqual(expected);
    expect(lines).toEqual([]);
  });

  it('lag: the read runs on the database itself and writes one line; a second within 10 s writes none; another database id gets its own', async () => {
    setReportingProbeForTests(() => ({
      usable: false,
      lagSeconds: 900,
      asOf: new Date(),
      reason: 'lag',
    }));
    expectMain(await read());
    expect(lines).toEqual([line('lag')]);
    expectMain(await read());
    expect(lines).toEqual([line('lag')]);
    logReportingFallback('zz_other', 'lag');
    expect(lines).toEqual([line('lag'), line('lag', 'zz_other')]);
    logReportingFallback('zz_other', 'error');
    expect(lines).toHaveLength(2);
    expectNoSecret();
  });

  it('error: the read runs on the database itself and writes one line with reason error', async () => {
    setReportingProbeForTests(() => ({
      usable: false,
      lagSeconds: null,
      asOf: new Date(),
      reason: 'error',
    }));
    expectMain(await read());
    expectMain(await read());
    expect(lines).toEqual([line('error')]);
    expectNoSecret();
  });

  it('a refused connection (a stand-in on a closed port): reason error, the database itself, one line', async () => {
    const url = standInUrl();
    url.hostname = '127.0.0.1';
    url.port = String(await closedPort());
    vi.stubEnv(MAIN_VAR, url.toString());
    expect(await reportingState(tenant.databaseId)).toMatchObject({
      usable: false,
      reason: 'error',
    });
    expectMain(await read());
    expectMain(await read());
    expect(lines).toEqual([line('error')]);
    expectNoSecret();
  });

  it.each([
    ['about its role', 'rolbypassrls'],
    ['who and where it is', 'database_name'],
  ])(
    'a copy that goes silent when asked %s is asked again later, and used',
    {
      timeout: 20_000,
    },
    async (_question, word) => {
      const url = standInUrl();
      const { port, swallow, held, close } = await relay(standInUrl());
      url.hostname = '127.0.0.1';
      url.port = String(port);
      vi.stubEnv(MAIN_VAR, url.toString());
      const usableNow = async () => {
        dropReportingState(tenant.databaseId);
        return (await reportingState(tenant.databaseId)).usable;
      };
      try {
        // Signed in; this one question is never answered. The check says so within 2 s.
        swallow(word);
        expect(await usableNow()).toBe(false);
        // Were that first proof never given up, every later check would wait for it.
        await vi.waitFor(async () => expect(await usableNow()).toBe(true), {
          timeout: 12_000,
          interval: 200,
        });
        // And the connection it went silent on is given back.
        await vi.waitFor(() => expect(held()).toBe(false), { timeout: 3_000 });
      } finally {
        await endReportingPools();
        await close();
      }
    },
  );

  it.each([
    ['how far it is', 'pg_is_in_recovery'],
    ['which server it is', 'pg_postmaster_start_time'],
  ])(
    'a proven copy that goes silent when asked %s keeps no connection',
    { timeout: 20_000 },
    async (_question, word) => {
      const url = standInUrl();
      const { port, swallow, held, close } = await relay(standInUrl());
      url.hostname = '127.0.0.1';
      url.port = String(port);
      vi.stubEnv(MAIN_VAR, url.toString());
      const usableNow = async () => {
        dropReportingState(tenant.databaseId);
        return (await reportingState(tenant.databaseId)).usable;
      };
      try {
        // A busy machine may need more than one check to sign in within its 2 s.
        const used = () =>
          vi.waitFor(async () => expect(await usableNow()).toBe(true), { timeout: 8_000 });
        await used();
        swallow(word);
        expect(await usableNow()).toBe(false);
        await vi.waitFor(() => expect(held()).toBe(false));
        await used();
      } finally {
        await endReportingPools();
        await close();
      }
    },
  );

  it('not configured writes nothing', async () => {
    vi.stubEnv(MAIN_VAR, '');
    expectMain(await read());
    expect(lines).toEqual([]);
  });

  it('the limiter starts clean after setReportingProbeForTests', async () => {
    logReportingFallback(tenant.databaseId, 'error');
    logReportingFallback(tenant.databaseId, 'error');
    setReportingProbeForTests(null);
    logReportingFallback(tenant.databaseId, 'lag');
    expect(lines).toEqual([line('error'), line('lag')]);
  });

  it('a copy that stops answering after it was found usable: the read reruns on the database itself, one line, and the state is checked again', async () => {
    let probed = 0;
    setReportingProbeForTests(() => {
      probed++;
      return { usable: true, lagSeconds: 0, asOf: new Date() };
    });
    const target = standInUrl();
    const tcp = relay(target);
    const { port, close } = await tcp;
    const url = new URL(target.toString());
    url.hostname = '127.0.0.1';
    url.port = String(port);
    vi.stubEnv(MAIN_VAR, url.toString());
    try {
      expect(await reportingState(tenant.databaseId)).toMatchObject({ usable: true });
      expect(probed).toBe(1);
      const before = await read();
      expect(before.source).toBe('reporting');
      expect(before.app).toBe(NAME);
    } finally {
      await close();
      await endReportingPools();
    }
    // The kept state still says usable: the read goes to the copy, is refused, and reruns.
    expectMain(await read());
    expect(lines).toEqual([line('error')]);
    expectNoSecret();
    expect(probed).toBe(1);
    expect(await reportingState(tenant.databaseId)).toMatchObject({ usable: true });
    expect(probed).toBe(2);
  });

  it('a copy that refuses the password with severity ERROR, as a proxy may: the read runs once on the database itself, and the kept state is an error at once', async () => {
    const target = standInUrl();
    const { port, refusePassword, close } = await relay(target);
    const url = new URL(target.toString());
    url.hostname = '127.0.0.1';
    url.port = String(port);
    vi.stubEnv(MAIN_VAR, url.toString());
    try {
      expect((await read()).source).toBe('reporting');
      refusePassword();
      await endReportingPools();
      expectMain(await read());
      expect(lines).toEqual([line('error')]);
      expect(await reportingState(tenant.databaseId)).toMatchObject({
        usable: false,
        reason: 'error',
      });
      expectNoSecret();
    } finally {
      await close();
      await endReportingPools();
    }
  });

  it('a recovery conflict on the copy reruns fn once on the database itself, which says source "main"', async () => {
    const sources: TenantReadTx['source'][] = [];
    const result = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
      sources.push(tx.source);
      if (tx.source === 'reporting') throw CONFLICT;
      return see(tx);
    });
    expect(sources).toEqual(['reporting', 'main']);
    expectMain(result);
    expect(lines).toEqual([]);
  });

  it('a recovery conflict reported as a deadlock (40P01) reruns fn once on the database itself too', async () => {
    const sources: TenantReadTx['source'][] = [];
    const result = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
      sources.push(tx.source);
      if (tx.source === 'reporting') throw DEADLOCK_CONFLICT;
      return see(tx);
    });
    expect(sources).toEqual(['reporting', 'main']);
    expectMain(result);
    expect(lines).toEqual([]);
  });

  it('a conflict on the copy then a failure on the database itself is passed on, never a third run', async () => {
    let calls = 0;
    const failure = getTenantDb(tenant.tenantId, 'client', REPORTING).read(async () => {
      calls++;
      throw CONFLICT;
    });
    await expect(failure).rejects.toBe(CONFLICT);
    expect(calls).toBe(2);

    calls = 0;
    const other = new Error('main failed');
    await expect(
      getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
        calls++;
        throw tx.source === 'reporting' ? CONFLICT : other;
      }),
    ).rejects.toBe(other);
    expect(calls).toBe(2);
  });

  it('40001 without the recovery text, any other error, and a read on the database itself are not rerun', async () => {
    const thrown = [
      { code: '40001', message: 'could not serialize access due to concurrent update' },
      { code: '40P01', message: 'deadlock detected' },
      { code: '57014', message: 'canceling statement due to statement timeout' },
      { code: '42P01', message: 'conflict with recovery' },
      new Error('conflict with recovery'),
      'conflict with recovery',
    ];
    for (const value of thrown) {
      let calls = 0;
      await expect(
        getTenantDb(tenant.tenantId, 'client', REPORTING).read(async () => {
          calls++;
          throw value;
        }),
      ).rejects.toBe(value);
      expect(calls).toBe(1);
    }
    // On the database itself (no copy configured, or no option) nothing is rerun.
    vi.stubEnv(MAIN_VAR, '');
    for (const opts of [REPORTING, undefined]) {
      let calls = 0;
      await expect(
        getTenantDb(tenant.tenantId, 'client', opts).read(async () => {
          calls++;
          throw CONFLICT;
        }),
      ).rejects.toBe(CONFLICT);
      expect(calls).toBe(1);
    }
    expect(lines).toEqual([]);
  });

  it('a connection-class error on the copy reruns on the database itself, drops the state and writes reason error', async () => {
    for (const code of ['08006', '08P01', '57P01', '57P02', '57P03', '53300', 'ECONNRESET']) {
      setReportingProbeForTests(null);
      lines.length = 0;
      expect(await reportingState(tenant.databaseId)).toMatchObject({ usable: true });
      let probed = 0;
      setReportingProbeForTests(() => {
        probed++;
        return { usable: true, lagSeconds: 0, asOf: new Date() };
      });
      const sources: TenantReadTx['source'][] = [];
      const result = await getTenantDb(tenant.tenantId, 'client', REPORTING).read(async (tx) => {
        sources.push(tx.source);
        if (tx.source === 'reporting') throw Object.assign(new Error('lost'), { code });
        return see(tx);
      });
      expect(sources).toEqual(['reporting', 'main']);
      expectMain(result);
      expect(lines).toEqual([line('error')]);
      // Dropped: the next state is checked again.
      expect(probed).toBe(1);
      await reportingState(tenant.databaseId);
      expect(probed).toBe(2);
    }
  });
});
