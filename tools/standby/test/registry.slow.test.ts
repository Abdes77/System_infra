// The registry's pairs against real servers (TS7CS03, docs/design/part-31.md 2.13): two private
// clusters, `erp` on both the platform and `main` in one database (the environment's pair `main`),
// and `erp_b`, a registry database reached only through its sealed credentials. The rows are written
// on both sides by hand, as the copy would hold them; one row that only A has tells whose rows were
// read. The side that is lost is a server that is really stopped, or one that accepts a connection
// and never answers; every load is timed, because no command may hang on a lost region.
import { randomBytes } from 'node:crypto';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { credentialAad, loadSecretKeys, sealSecret } from '../../../packages/db/src/seal.ts';
import { saveStandby, setStandbyCredential } from '../../../packages/db/src/standby-registry.ts';
import { fenceDatabase } from '../fence.mjs';
import { loadRegistryConfig, registryPairs } from '../registry.mjs';
import { closeDb, connectDb } from '../roles.mjs';
import { StandbyConfigError, StandbyError } from '../secrets.mjs';
import { captureOutput, leaksOf, PAIR_START_MS, usePair } from './support.ts';

const KEYS = `k1:${randomBytes(32).toString('base64')}`;
const ring = loadSecretKeys({ DATABASE_SECRET_KEYS: KEYS });
/** Both sides have 5 s, both asked at once; the rest is the connection and the reading. */
const LIMIT_MS = 6_500;
const CASE_MS = 60_000;

const pair = usePair();
type Options = NonNullable<Parameters<typeof loadRegistryConfig>[1]>;
type Side = 'a' | 'b';
let env: Record<string, string | undefined> = {};

async function on<T>(url: string, run: (sql: ReturnType<typeof connectDb>) => Promise<T>) {
  const sql = connectDb(url, 'registry-slow-test');
  try {
    return await run(sql);
  } finally {
    await closeDb(sql);
  }
}
const platform = (side: Side) => pair()[side].url('erp', 'migrator');

/** `standby.state` of the platform database on `side`. */
const setRole = (side: Side, role: string, minutesAgo: number) =>
  on(
    platform(side),
    (sql) => sql`
      update standby.state set role = ${role}, pair = 'main',
             changed_at = now() - ${minutesAgo} * interval '1 minute'`,
  );

/** The state of a standby's row, on both sides. */
const setState = (id: string, state: string) =>
  Promise.all(
    (['a', 'b'] as const).map((side) =>
      on(platform(side), (sql) =>
        saveStandby(sql, { id, host: 'local', region: 'eu', state } as never),
      ),
    ),
  );

/** Loads the configuration, timed, with what was logged. */
async function load(options: Options = {}, using = env) {
  const lines: string[] = [];
  const started = performance.now();
  const outcome = await loadRegistryConfig(using, { ...options, log: (l) => lines.push(l) }).then(
    (config) => ({ config, error: undefined }),
    (error: unknown) => ({ config: undefined, error: error as Error }),
  );
  const ms = performance.now() - started;
  expect(ms).toBeLessThan(LIMIT_MS);
  return { ...outcome, lines, ms };
}
async function loaded(options?: Options, using?: typeof env) {
  const { config, error, ...rest } = await load(options, using);
  if (!config) throw error;
  return { ...rest, config };
}
async function refused(options?: Options, using?: typeof env) {
  const { error, ...rest } = await load(options, using);
  expect(error).toBeInstanceOf(StandbyError);
  return { ...rest, message: (error as Error).message };
}
const names = (config: { pairs: { name: string }[] }) => config.pairs.map((p) => p.name);
/** Runs `run` while the server of `side` is stopped. */
async function without(side: Side, run: () => Promise<void>) {
  await pair()[side].kill();
  try {
    await run();
  } finally {
    await pair()[side].restart();
  }
}

/** A server that accepts every connection and never says a word: a host behind a dead network. */
const held = new Set<Socket>();
const mute = createServer((socket) => {
  held.add(socket);
  socket.on('error', () => {});
});
const muted = (url: string) => {
  const u = new URL(url);
  u.port = String((mute.address() as AddressInfo).port);
  return u.toString();
};

beforeAll(async () => {
  await new Promise<void>((resolve) => mute.listen(0, '127.0.0.1', resolve));
  const { a, b, primaryEnv, standbyVars } = pair();
  await Promise.all([a.createDatabase('erp_b'), b.createDatabase('erp_b')]);
  env = { ...primaryEnv, ...standbyVars, DATABASE_SECRET_KEYS: KEYS };
  for (const side of ['a', 'b'] as const) {
    await on(platform(side), async (sql) => {
      for (const id of ['b', 'c']) {
        await sql`insert into platform.databases (id, region) values (${id}, 'eu')`;
        await saveStandby(sql, { id, host: 'local', region: 'eu', state: 'streaming' });
      }
      for (const role of ['migrator', 'replicator'] as const) {
        const primary = sealSecret(a.url('erp_b', role), credentialAad('b', role), ring);
        await sql`insert into platform.database_credentials (database_id, role, sealed, key_id)
                  values ('b', ${role}, ${primary}, 'k1')`;
        await setStandbyCredential(sql, { id: 'b', role }, b.url('erp_b', role), ring);
      }
      // `c` holds a value of another row, which opens with no key.
      await sql`insert into platform.database_credentials (database_id, role, sealed, key_id)
                select 'c', role, sealed, key_id from platform.database_credentials
                 where database_id = 'b'`;
      await sql`update platform.databases set state = 'disabled' where id = 'c'`;
    });
  }
}, PAIR_START_MS);

afterAll(async () => {
  for (const socket of held) socket.destroy();
  await new Promise((resolve) => mute.close(resolve));
});

// Each case starts from a running pair: A the primary, B its standby.
beforeEach(async () => {
  await Promise.all([setRole('a', 'primary', 60), setRole('b', 'standby', 60)]);
});

describe('the pairs of the registry on real servers', () => {
  it('open and connect, all four URLs of each', { timeout: CASE_MS }, async () => {
    const { config, lines } = await loaded();
    expect(lines).toEqual([]);
    expect(names(config)).toEqual(['main', 'b']);
    expect(config.platform).toEqual({
      name: 'main',
      side: 'primary',
      url: platform('a'),
      warning: null,
    });
    expect(config).toMatchObject({ unprotected: [], lost: [] });
    const [a, b] = [pair().a.port, pair().b.port];
    for (const p of config.pairs) {
      for (const [url, role, port] of [
        [p.primaryUrl, 'erp_migrator', a],
        [p.sourceUrl as string, 'erp_replicator', a],
        [p.standbyUrl, 'erp_migrator', b],
        [p.replicatorUrl, 'erp_replicator', b],
      ] as const) {
        const [row] = await on(
          url,
          (sql) => sql`select current_user::text as role, inet_server_port() as port,
                              current_database()::text as db`,
        );
        expect(row).toEqual({ role, port, db: p.name === 'b' ? 'erp_b' : 'erp' });
      }
    }
    expect((await registryPairs({ env, region: 'na' })).length).toBe(0);
  });

  it('keep the environment alone before 3000 and 3105, without a key', {
    timeout: CASE_MS,
  }, async () => {
    const { a, b } = pair();
    await Promise.all([a.createDatabase('bare'), b.createDatabase('bare')]);
    const bare = {
      MIGRATOR_PLATFORM_DATABASE_URL: a.url('bare', 'migrator'),
      MIGRATOR_TENANT_DATABASE_URL: a.url('bare', 'migrator'),
      STANDBY_URLS: `main=${b.url('bare', 'migrator')}`,
      STANDBY_REPLICATOR_URLS: `main=${b.url('bare', 'replicator')}`,
    };
    const { config } = await loaded({}, bare);
    expect(names(config)).toEqual(['main']);
    expect(config.unprotected).toEqual([]);
    // No standby at all: one side, no pair, and no key asked for because nothing is opened.
    await Promise.all([setState('b', 'preparing'), setState('c', 'preparing')]);
    try {
      const { config: none } = await loaded({}, { ...pair().primaryEnv });
      expect(none.pairs).toEqual([]);
      expect(none.unprotected).toEqual(['b', 'main']);
    } finally {
      await Promise.all([setState('b', 'streaming'), setState('c', 'streaming')]);
    }
  });

  it('need the keys, and are lost without them in a disaster', { timeout: CASE_MS }, async () => {
    const keyless = { ...env, DATABASE_SECRET_KEYS: '' };
    const { error } = await load({}, keyless);
    expect(error).toBeInstanceOf(StandbyConfigError);
    expect(error?.message).toContain(
      'DATABASE_SECRET_KEYS is not set, so the registry credential of b',
    );
    const { config } = await loaded({ disaster: true }, keyless);
    expect(names(config)).toEqual(['main']);
    expect(config.lost.map((l) => l.databaseId)).toEqual(['b']);
  });

  it('leave out a credential that does not open in a disaster only', {
    timeout: CASE_MS,
  }, async () => {
    const serve = (state: string) =>
      on(
        platform('a'),
        (sql) => sql`update platform.databases set state = ${state} where id = 'c'`,
      );
    await serve('active');
    try {
      const reason = 'the registry credential of c for role migrator does not open with the keys';
      const printed = await captureOutput(async () => {
        const { error } = await load();
        expect(error).toBeInstanceOf(StandbyConfigError);
        expect(error?.message).toBe(reason);
        const { config } = await loaded({ disaster: true });
        expect(names(config)).toEqual(['main', 'b']);
        expect(config.lost).toEqual([{ databaseId: 'c', reason }]);
        const secret = new URL(pair().b.url('erp_b', 'replicator')).password;
        expect(config.clean(`password ${secret}`)).toBe('password ***');
        console.log(error?.stack, config.lost);
      });
      expect(leaksOf(printed.text, KEYS.slice(3))).toEqual([]);
    } finally {
      await serve('disabled');
    }
  });

  it('hold a switched side for a rebuild only', { timeout: CASE_MS }, async () => {
    await Promise.all([setState('b', 'switched'), setState('main', 'switched')]);
    try {
      const { config: use } = await loaded();
      expect(names(use)).toEqual([]);
      const { config: rebuild } = await loaded({ purpose: 'rebuild' });
      expect(names(rebuild)).toEqual(['main', 'b']);
      expect(rebuild.pairs.map((p) => p.registered)).toEqual([false, true]);
      for (const config of [use, rebuild]) expect(config.unprotected).toEqual(['b', 'main']);
    } finally {
      await Promise.all([setState('b', 'streaming'), setState('main', 'streaming')]);
    }
  });
});

describe('which side of the platform database is read', () => {
  /** The side that was read, and whose rows the configuration was made of: only A has `only_a`. */
  const readFrom = async (options?: Options, using?: typeof env) => {
    const { config, lines, ms } = await loaded(options, using);
    return {
      side: config.platform.side,
      rows: config.unprotected.length === 0 ? 'b' : 'a',
      lines,
      ms,
    };
  };
  beforeAll(async () => {
    await on(platform('a'), async (sql) => {
      await sql`insert into platform.databases (id, region) values ('only_a', 'eu')`;
    });
  });

  it('both answer: the primary, of two the later one', { timeout: CASE_MS }, async () => {
    expect(await readFrom()).toMatchObject({ side: 'primary', rows: 'a', lines: [] });
    // Switched, the variables still the old ones; the old side not cleaned up, then cleaned up.
    await setRole('b', 'primary', 1);
    const switched = await readFrom();
    expect(switched).toMatchObject({ side: 'standby', rows: 'b' });
    expect(switched.lines).toEqual([expect.stringContaining('still name the old side')]);
    await setRole('a', 'standby', 0);
    expect(await readFrom()).toMatchObject({ side: 'standby', rows: 'b' });
    // The primary became it later: it is the live one.
    await setRole('a', 'primary', 0);
    expect(await readFrom()).toMatchObject({ side: 'primary', rows: 'a' });
  });

  it('the standby is stopped: the primary, unless that is an old side', {
    timeout: CASE_MS,
  }, async () => {
    await without('b', async () => {
      const read = await readFrom();
      expect(read).toMatchObject({ side: 'primary', rows: 'a' });
      expect(read.lines).toEqual([
        expect.stringContaining('the standby of "main" does not answer'),
      ]);
      await setRole('a', 'standby', 0);
      for (const disaster of [false, true]) {
        const { message } = await refused({ disaster });
        expect(message).toContain('the standby of "main" does not answer');
      }
    });
  });

  it('the primary is stopped and the standby was opened: the standby, in every mode', {
    timeout: CASE_MS,
  }, async () => {
    await setRole('b', 'primary', 1);
    await without('a', async () => {
      for (const options of [{}, { disaster: true }, { purpose: 'rebuild' as const }]) {
        const read = await readFrom(options);
        expect(read).toMatchObject({ side: 'standby', rows: 'b' });
        expect(read.lines).toEqual([expect.stringContaining('still name the old side')]);
      }
    });
  });

  it('the primary is stopped: its fenced copy in a disaster only', {
    timeout: CASE_MS,
  }, async () => {
    await on(platform('b'), (sql) => sql.begin((tx) => fenceDatabase(tx, 'the test standby')));
    try {
      await without('a', async () => {
        const { message } = await refused();
        expect(message).toContain('was not opened as the primary');
        const read = await readFrom({ disaster: true });
        expect(read).toMatchObject({ side: 'standby', rows: 'b' });
        expect(read.lines).toEqual([expect.stringContaining('read from the copy')]);
      });
    } finally {
      await on(platform('b'), (sql) => sql`grant connect on database erp to public`);
    }
  });

  it('both are stopped: refused, naming both', { timeout: CASE_MS }, async () => {
    await without('a', () =>
      without('b', async () => {
        for (const disaster of [false, true]) {
          const { message } = await refused({ disaster });
          expect(message).toContain('the primary of "main" does not answer');
          expect(message).toContain('the standby of "main" does not answer');
        }
      }),
    );
  });

  it('a side that accepts and never answers costs five seconds, not a hang', {
    timeout: CASE_MS,
  }, async () => {
    const { b } = pair();
    const lostPrimary = {
      ...env,
      MIGRATOR_PLATFORM_DATABASE_URL: muted(platform('a')),
      MIGRATOR_TENANT_DATABASE_URL: muted(platform('a')),
    };
    const copy = await readFrom({ disaster: true }, lostPrimary);
    expect(copy).toMatchObject({ side: 'standby', rows: 'b' });
    expect(copy.ms).toBeGreaterThan(4_500);
    const bothLost = { ...lostPrimary, STANDBY_URLS: `main=${muted(b.url('erp_x', 'migrator'))}` };
    const { message, ms } = await refused({ disaster: true }, bothLost);
    expect(message).toContain('did not finish within 5 s');
    // Asked at once: two silent sides take no longer than one.
    expect(ms).toBeGreaterThan(4_500);
  });

  it('a side that stops answering while it is read is refused, never lost databases', {
    timeout: CASE_MS,
  }, async () => {
    await on(platform('a'), (sql) =>
      sql.begin(async (tx) => {
        // The state is read, the registry's rows are not: the read waits for this lock.
        await tx`lock table platform.database_credentials in access exclusive mode`;
        const { message } = await refused({ disaster: true });
        expect(message).toContain('reading the registry did not finish within 5 s');
      }),
    );
  });

  it('a side that goes silent at the start or the end of the reading is no hang', {
    timeout: CASE_MS,
  }, async () => {
    // Passes everything on to A until the client says `word`; from then on nothing gets through.
    const goesSilentAt = async (word: string, run: (url: string) => Promise<void>) => {
      const sockets: Socket[] = [];
      let silent = false;
      const proxy = createServer((client) => {
        const server = connect(pair().a.port, '127.0.0.1');
        sockets.push(client, server);
        for (const socket of [client, server]) socket.on('error', () => {});
        client.on('data', (data) => {
          silent ||= data.toString('latin1').toLowerCase().includes(word);
          if (!silent) server.write(data);
        });
        server.on('data', (data) => {
          if (!silent) client.write(data);
        });
      });
      await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
      try {
        const url = new URL(platform('a'));
        url.port = String((proxy.address() as AddressInfo).port);
        await run(url.toString());
        expect(silent).toBe(true);
      } finally {
        for (const socket of sockets) socket.destroy();
        await new Promise((resolve) => proxy.close(resolve));
      }
    };
    const through = (url: string) => ({
      ...env,
      MIGRATOR_PLATFORM_DATABASE_URL: url,
      MIGRATOR_TENANT_DATABASE_URL: url,
    });
    await goesSilentAt('begin isolation level', async (url) => {
      const { message } = await refused({ disaster: true }, through(url));
      expect(message).toContain('reading the registry did not finish within 5 s');
    });
    // Everything was read by then: the end of a transaction that only read changes nothing.
    await goesSilentAt('commit', async (url) => {
      expect(await readFrom({}, through(url))).toMatchObject({ side: 'primary', rows: 'a' });
    });
  });
});
