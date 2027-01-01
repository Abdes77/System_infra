// The pairs of the registry (TS7CS03, docs/design/part-31.md 2.13): which registry rows become pairs
// beside the environment's, what is unprotected, what a disaster leaves out as lost, the checks over
// all pairs together, the cleaner over opened URLs and keys, and which side of the platform database
// is read (every row of the brief's table; the same against real servers in registry.slow.test.ts).
// Rows and credentials are injected; no database is reached.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  type CredentialTable,
  StandbyRegistryError,
} from '../../../packages/db/src/standby-registry.ts';
import {
  CONTROL_PLANE_REGION,
  choosePlatformSide,
  registryConfigOf,
  servingRegion,
} from '../registry.mjs';
import { StandbyConfigError, StandbyError } from '../secrets.mjs';
import { leaksOf } from './support.ts';

type Env = Record<string, string | undefined>;
type Selection = NonNullable<Parameters<typeof registryConfigOf>[2]>;
type Database = { id: string; kind: string; region: string; state: string };
type Standby = { id: string; state: string };

const MARKER = `Marker${randomBytes(6).toString('hex')}`;
const url = (role: string, host: string, db: string, password = 'pw-env') =>
  `postgres://erp_${role}:${password}@${host}.example.test:5432/${db}?sslmode=verify-full`;
const map = (entries: Record<string, string>) =>
  Object.entries(entries)
    .map(([k, v]) => `${k}=${v}`)
    .join(',');

const noStandby: Env = {
  MIGRATOR_PLATFORM_DATABASE_URL: url('migrator', 'eu1', 'platform'),
  MIGRATOR_TENANT_DATABASE_URL: url('migrator', 'eu1', 'main'),
};
const env: Env = {
  ...noStandby,
  STANDBY_URLS: map({
    platform: url('migrator', 'eu2', 'platform'),
    main: url('migrator', 'eu2', 'main'),
  }),
  STANDBY_REPLICATOR_URLS: map({
    platform: url('replicator', 'eu2', 'platform'),
    main: url('replicator', 'eu2', 'main'),
  }),
};

const database = (id: string, over: Partial<Database> = {}): Database => ({
  id,
  kind: 'shared',
  region: 'eu',
  state: 'active',
  ...over,
});
const standby = (id: string, state = 'streaming'): Standby => ({ id, state });

/** The sealed credentials as the opener would give them: two roles on both sides, on other hosts. */
const credential = (id: string, table: CredentialTable, role: string) =>
  url(role, table === 'database_credentials' ? 'reg1' : 'reg2', id, `${MARKER}-${role}`);
type Opener = (id: string, table: CredentialTable) => Promise<Map<string, string>>;
const opener: Opener = async (id, table) =>
  new Map(['migrator', 'replicator'].map((role) => [role, credential(id, table, role)]));
/** `opener` with some answers replaced: a URL, `null` for a missing role. */
const openerWith =
  (changes: Record<string, string | null>): Opener =>
  async (id, table) => {
    const out = await opener(id, table);
    for (const role of [...out.keys()]) {
      const change = changes[`${id} ${table} ${role}`];
      if (change === null) out.delete(role);
      else if (change !== undefined) out.set(role, change);
    }
    return out;
  };

const load = (
  rows: { databases: Database[]; standbys?: Standby[]; open?: Opener },
  selection: Selection = {},
  using: Env = env,
) => registryConfigOf(using, { standbys: [], open: opener, ...rows }, selection);
const names = (config: { pairs: { name: string }[] }) => config.pairs.map((p) => p.name);

async function refusal(run: Promise<unknown>): Promise<string> {
  const e = await run.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(e).toBeInstanceOf(StandbyConfigError);
  const { message, stack } = e as Error;
  expect(leaksOf(`${message}\n${stack}`, MARKER)).toEqual([]);
  return message;
}

describe('the pairs of the registry', () => {
  it('stand after those of the environment, by id, with `_` written `-` and all four URLs', async () => {
    const config = await load({
      databases: [database('c'), database('b_2', { kind: 'dedicated' }), database('main')],
      standbys: [standby('c', 'copying'), standby('b_2')],
    });
    expect(names(config)).toEqual(['platform', 'main', 'b-2', 'c']);
    expect(config.pairs[2]).toEqual({
      name: 'b-2',
      databaseId: 'b_2',
      registered: true,
      region: 'eu',
      state: 'streaming',
      primaryUrl: credential('b_2', 'database_credentials', 'migrator'),
      sourceUrl: credential('b_2', 'database_credentials', 'replicator'),
      standbyUrl: credential('b_2', 'standby_credentials', 'migrator'),
      replicatorUrl: credential('b_2', 'standby_credentials', 'replicator'),
    });
    expect(config.pairs.map((p) => p.databaseId)).toEqual(['platform', 'main', 'b_2', 'c']);
    expect(config.pairs[1]).toMatchObject({ registered: false, state: null });
    // The rest of the configuration is that of loadStandbyConfig.
    expect(config).toMatchObject({ lagLimitSeconds: 60, sequenceMargin: 1000, lost: [] });
    expect(config.unprotected).toEqual([]);
  });

  it('are the shared and dedicated databases that serve, with a standby that stands for something', async () => {
    const config = await load({
      databases: [
        database('a_copying'),
        database('a_disabled', { state: 'draining' }),
        database('b_preparing'),
        database('b_retired'),
        database('b_none'),
        database('x_restore', { kind: 'restore' }),
        database('x_disabled', { state: 'disabled' }),
        database('x_preparing', { state: 'preparing' }),
        database('x_retired', { state: 'retired' }),
      ],
      standbys: [
        standby('a_copying', 'copying'),
        standby('a_disabled', 'disabled'),
        standby('b_preparing', 'preparing'),
        standby('b_retired', 'retired'),
        ...['x_restore', 'x_disabled', 'x_preparing', 'x_retired'].map((id) => standby(id)),
      ],
    });
    expect(names(config)).toEqual(['platform', 'main', 'a-copying', 'a-disabled']);
    expect(config.unprotected).toEqual(['b_none', 'b_preparing', 'b_retired']);
  });

  it('leave a database the environment names to the environment, whatever its rows say', async () => {
    const opened: string[] = [];
    const rows = {
      databases: [database('main'), database('b_2')],
      standbys: [standby('main'), standby('b_2')],
      open: async (id: string, table: CredentialTable) => {
        opened.push(id);
        return opener(id, table);
      },
    };
    const named: Env = {
      ...env,
      MIGRATOR_TENANT_DATABASE_URL_B_2: url('migrator', 'eu1', 'b'),
      STANDBY_URLS: `${env.STANDBY_URLS},b-2=${url('migrator', 'eu2', 'b')}`,
      STANDBY_REPLICATOR_URLS: `${env.STANDBY_REPLICATOR_URLS},b-2=${url('replicator', 'eu2', 'b')}`,
    };
    const config = await load(rows, {}, named);
    expect(names(config)).toEqual(['platform', 'main', 'b-2']);
    expect(config.pairs[2]).toMatchObject({
      databaseId: 'b_2',
      registered: false,
      state: 'streaming',
      primaryUrl: url('migrator', 'eu1', 'b'),
    });
    expect(config.unprotected).toEqual([]);
    // Named, but without a standby in the environment: its sealed standby counts for nothing.
    const without = await load(
      rows,
      {},
      { ...noStandby, TENANT_DATABASE_URL_B_2: url('x', 'eu1', 'b') },
    );
    expect(without.pairs).toEqual([]);
    expect(without.unprotected).toEqual(['b_2', 'main']);
    expect(opened).toEqual([]);
  });

  it('of a region: the environment belongs to the control plane, `ca` is served by `na`', async () => {
    expect(CONTROL_PLANE_REGION).toBe('eu');
    expect(['eu', 'na', 'ca'].map(servingRegion)).toEqual(['eu', 'na', 'na']);
    const rows = {
      databases: [
        database('main'),
        database('b'),
        database('n', { region: 'na' }),
        database('q', { region: 'ca', kind: 'dedicated' }),
        database('q_none', { region: 'ca' }),
      ],
      standbys: [standby('b'), standby('n'), standby('q')],
    };
    const eu = await load(rows, { region: 'eu' });
    expect(names(eu)).toEqual(['platform', 'main', 'b']);
    expect(eu.unprotected).toEqual([]);
    const na = await load(rows, { region: 'na' });
    expect(names(na)).toEqual(['n', 'q']);
    expect(na.unprotected).toEqual(['q_none']);
    const all = await load(rows);
    expect(names(all)).toEqual(['platform', 'main', 'b', 'n', 'q']);
  });

  it('hold a switched side only for a rebuild, of the registry and of the environment', async () => {
    const rows = {
      databases: [database('main'), database('b'), database('c')],
      standbys: [
        standby('platform', 'switched'),
        standby('main', 'switched'),
        standby('b', 'switched'),
        standby('c'),
      ],
    };
    const use = await load(rows);
    expect(names(use)).toEqual(['c']);
    const rebuild = await load(rows, { purpose: 'rebuild' });
    expect(names(rebuild)).toEqual(['platform', 'main', 'b', 'c']);
    expect(rebuild.pairs.map((p) => p.state)).toEqual([
      'switched',
      'switched',
      'switched',
      'streaming',
    ]);
    // Loaded or not, an old side protects nothing.
    for (const config of [use, rebuild]) {
      expect(config.unprotected).toEqual(['platform', 'b', 'main']);
    }
  });

  it('name an environment pair in preparation as unprotected, and keep it a pair', async () => {
    const config = await load({
      databases: [database('main')],
      standbys: [standby('main', 'preparing')],
    });
    expect(names(config)).toEqual(['platform', 'main']);
    expect(config.unprotected).toEqual(['main']);
  });
});

describe('a database that cannot be a pair', () => {
  const databases = [database('b'), database('c')];
  const standbys = [standby('b'), standby('c')];

  it('is a refusal naming id and role for a missing credential, on either side', async () => {
    for (const [table, side] of [
      ['database_credentials', 'registry'],
      ['standby_credentials', 'standby'],
    ]) {
      for (const role of ['migrator', 'replicator']) {
        const open = openerWith({ [`b ${table} ${role}`]: null });
        expect(await refusal(load({ databases, standbys, open }))).toBe(
          `the ${side} credential of b for role ${role} is missing`,
        );
      }
    }
  });

  it('is a refusal for a value that does not open and for a pooler URL', async () => {
    const message = 'the standby credential of b for role migrator does not open with the keys';
    const open = async (id: string, table: CredentialTable) => {
      if (id === 'b' && table === 'standby_credentials') throw new StandbyRegistryError(message);
      return opener(id, table);
    };
    expect(await refusal(load({ databases, standbys, open }))).toBe(message);
    const pooled = openerWith({
      'c database_credentials migrator': url('migrator', 'reg-pooler', 'c', MARKER),
    });
    expect(await refusal(load({ databases, standbys, open: pooled }))).toContain(
      'the registry credential of c for role migrator is a pooler database URL',
    );
  });

  it('is lost with its reason in a disaster, and the others stay pairs', async () => {
    const open = openerWith({
      'b database_credentials replicator': null,
      'd standby_credentials migrator': `not a URL ${MARKER}`,
    });
    const rows = {
      databases: [...databases, database('d'), database('platform')],
      standbys: [...standbys, standby('d'), standby('platform')],
      open,
    };
    const config = await load(rows, { disaster: true, region: 'eu' });
    expect(names(config)).toEqual(['platform', 'main', 'c']);
    expect(config.lost.map((l) => l.databaseId)).toEqual(['b', 'd', 'platform']);
    expect(config.lost[0]?.reason).toBe(
      'the registry credential of b for role replicator is missing',
    );
    expect(config.lost[2]?.reason).toContain('gives the pair name "platform"');
    expect(leaksOf(JSON.stringify(config.lost), MARKER)).toEqual([]);
    expect(config.unprotected).toEqual([]);
  });

  it('is not the case when the platform database fails: that is thrown in a disaster too', async () => {
    const open = async () => {
      throw new StandbyError('TIMEOUT', 'reading the registry did not finish within 5 s');
    };
    await expect(load({ databases, standbys, open }, { disaster: true })).rejects.toThrow(
      /did not finish/,
    );
  });
});

describe('two pairs on one database', () => {
  const databases = [database('b'), database('c'), database('d')];
  const standbys = databases.map((d) => standby(d.id));
  const c = (table: CredentialTable) => credential('c', table, 'migrator');

  it('are refused among the registry pairs, with the environment and on the own primary', async () => {
    for (const [changes, message] of [
      [
        { 'b standby_credentials migrator': c('standby_credentials') },
        'the standby of "b" and the standby of "c" name the same database',
      ],
      [
        { 'b database_credentials migrator': c('database_credentials') },
        'the primary of "b" and the primary of "c" name the same database',
      ],
      [
        { 'b standby_credentials migrator': c('database_credentials') },
        'the standby of "b" and the primary of "c" name the same database',
      ],
      [
        { 'c standby_credentials migrator': c('database_credentials') },
        'the standby of "c" names its primary database',
      ],
      [
        { 'b standby_credentials migrator': url('migrator', 'eu1', 'platform') },
        'the primary of "platform" and the standby of "b" name the same database',
      ],
      [
        { 'b standby_credentials migrator': url('migrator', 'eu2', 'main') },
        'the standby of "main" and the standby of "b" name the same database',
      ],
    ] as const) {
      const open = openerWith(changes);
      expect(await refusal(load({ databases, standbys, open }))).toBe(message);
    }
    // Also when the region leaves the environment's pairs out.
    const open = openerWith({
      'n standby_credentials migrator': url('migrator', 'eu1', 'platform'),
    });
    const na = { databases: [database('n', { region: 'na' })], standbys: [standby('n')], open };
    expect(await refusal(load(na, { region: 'na' }))).toContain('the primary of "platform"');
  });

  it('are both lost in a disaster, but the environment never', async () => {
    const both = await load(
      {
        databases,
        standbys,
        open: openerWith({ 'b standby_credentials migrator': c('standby_credentials') }),
      },
      { disaster: true },
    );
    expect(names(both)).toEqual(['platform', 'main', 'd']);
    expect(both.lost.map((l) => l.databaseId)).toEqual(['b', 'c']);
    const one = await load(
      {
        databases,
        standbys,
        open: openerWith({
          'b standby_credentials migrator': url('migrator', 'eu1', 'platform'),
        }),
      },
      { disaster: true },
    );
    expect(names(one)).toEqual(['platform', 'main', 'c', 'd']);
    expect(one.lost.map((l) => l.databaseId)).toEqual(['b']);
  });
});

describe('the rule of a registry credential for those of a standby (finding TS7C-merge-2 M2)', () => {
  const rows = {
    databases: [database('b'), database('c')],
    standbys: [standby('b'), standby('c')],
  };
  const good = credential('b', 'standby_credentials', 'migrator');

  it.each([
    [
      'without verified TLS',
      good.replace('verify-full', 'require'),
      /must have sslmode=verify-full/,
    ],
    ['with a user in its query', `${good}&user=erp_backup`, /may have no parameter but sslmode/],
    ['with options in its query', `${good}&options=-c%20role%3Dx`, /may have no parameter but/],
  ])(
    'one %s: refused before a check or a planned switch, and lost in a disaster, by id, role and rule',
    async (_what, bad, rule) => {
      for (const role of ['migrator', 'replicator']) {
        const url = bad.replace('erp_migrator', `erp_${role}`);
        const open = openerWith({ [`b standby_credentials ${role}`]: url });
        const named = new RegExp(`^the standby ${role} credential of b ${rule.source}`);
        expect(await refusal(load({ ...rows, open }, { logins: true }))).toMatch(named);
        const config = await load({ ...rows, open }, { logins: true, disaster: true });
        expect(config.lost).toEqual([{ databaseId: 'b', reason: expect.stringMatching(named) }]);
        expect(names(config)).toEqual(['platform', 'main', 'c']);
      }
    },
  );

  it('holds on this machine without TLS, as for the registry', async () => {
    const here = `postgres://erp_migrator:${MARKER}@127.0.0.1:5432/b_2`;
    const open = openerWith({ 'b standby_credentials migrator': here });
    const config = await load({ ...rows, open }, { logins: true });
    expect(names(config)).toEqual(['platform', 'main', 'b', 'c']);
  });
});

describe('the credential of the job queue (TS6BS14d)', () => {
  const databases = [database('b')];
  const standbys = [standby('b')];
  const LOCKED = 'DATABASE_DISPATCH_SECRET_KEYS is not set, so it cannot be';
  /** Where `dispatch` stands; each value opens, or its ring is not in this shell. */
  type Queue = { registry?: boolean; standby?: boolean; opens?: boolean };
  const withQueue =
    ({ registry = false, standby: there = false, opens = true }: Queue) =>
    async (id: string, table: CredentialTable, roles?: string[]): Promise<Map<string, string>> => {
      if (!roles?.includes('dispatch')) {
        const wanted = (roles ?? ['migrator', 'replicator']).filter((role) => role !== 'backup');
        return new Map(wanted.map((role) => [role, credential(id, table, role)]));
      }
      if (!(table === 'standby_credentials' ? there : registry)) return new Map();
      if (opens) return new Map([['dispatch', credential(id, table, 'dispatch')]]);
      throw new StandbyRegistryError(LOCKED);
    };
  const loginsOf = async (queue: Queue, selection: Selection) => {
    const config = await load({ databases, standbys, open: withQueue(queue) }, selection);
    const pair = config.pairs.find((p) => p.databaseId === 'b');
    const logins = (pair?.logins ?? []).map((l) => [l.role, l.problem]);
    return { config, logins, notes: pair?.notes };
  };
  const proven = [
    ['client', undefined],
    ['admin', undefined],
  ];
  const missing = [
    'dispatch',
    expect.stringMatching(/^its credential is missing, and the registry/),
  ];
  const planned = { logins: true };
  const disaster = { logins: true, disaster: true };

  it('that does not open is a problem of a check and a planned switch, never of a disaster', async () => {
    const queue = { registry: true, opens: false };
    expect((await loginsOf(queue, planned)).logins).toEqual([
      ...proven,
      ['dispatch', LOCKED],
      missing,
    ]);
    expect((await loginsOf(queue, disaster)).logins).toEqual(proven);
  });

  it('that the registry has and the standby lacks is one too (finding TS7C-merge-2 M3)', async () => {
    const { config, logins, notes } = await loginsOf({ registry: true }, planned);
    expect(logins).toEqual([...proven, missing]);
    expect(notes).toBeUndefined();
    expect(config.clean(`x ${MARKER}-dispatch y`)).toBe('x *** y');
    const lost = await loginsOf({ registry: true }, disaster);
    expect(lost.logins).toEqual(proven);
    expect(lost.notes).toEqual([
      expect.stringMatching(/^no jobs run for b after the switch, because its standby has no/),
    ]);
  });

  it('that the standby has is a login to prove, and a database without any is none', async () => {
    for (const selection of [planned, disaster]) {
      const both = await loginsOf({ registry: true, standby: true }, selection);
      expect(both.logins).toEqual([...proven, ['dispatch', undefined]]);
      expect(both.notes).toBeUndefined();
      const none = await loginsOf({}, selection);
      expect([none.logins, none.notes]).toEqual([proven, undefined]);
    }
  });

  it('what a disaster deletes is in its notes: each sealed value, and that no jobs run (finding M6)', async () => {
    const { notes } = await loginsOf({ registry: true, standby: true, opens: false }, disaster);
    expect(notes).toEqual([
      `deleted for good at the swap: the sealed dispatch credential of b, which cannot be had back (${LOCKED}); stop and set DATABASE_DISPATCH_SECRET_KEYS to keep it`,
      `deleted for good at the swap: the sealed standby dispatch credential of b, which cannot be had back (${LOCKED}); stop and set DATABASE_DISPATCH_SECRET_KEYS to keep it`,
      'no jobs run for b after the switch, until a new one is stored (pnpm db:databases set-credential --id b --role dispatch)',
    ]);
  });
});

describe('the cleaner of the configuration', () => {
  it('covers the environment, every opened URL with its password, and every key', async () => {
    const keys = ['k1', 'k2'].map((kid) => ({ kid, key: randomBytes(32) }));
    const using: Env = {
      ...env,
      DATABASE_SECRET_KEYS: keys.map((k) => `${k.kid}:${k.key.toString('base64')}`).join(','),
    };
    // `b` is lost after its first URLs were opened: what was opened is a secret all the same.
    const encoded = `${MARKER}/ä`;
    const open = openerWith({
      'b database_credentials migrator': url('migrator', 'reg1', 'b', encodeURIComponent(encoded)),
      'b standby_credentials migrator': null,
    });
    const rows = {
      databases: [database('b'), database('c')],
      standbys: [standby('b'), standby('c')],
    };
    const { clean, lost } = await load({ ...rows, open }, { disaster: true }, using);
    expect(lost).toHaveLength(1);
    const secrets = [
      'pw-env',
      encoded,
      encodeURIComponent(encoded),
      `${MARKER}-migrator`,
      `${MARKER}-replicator`,
      credential('c', 'standby_credentials', 'replicator'),
      ...keys.flatMap((k) => [k.key.toString('base64'), k.key.toString('hex')]),
    ];
    const text = clean(secrets.map((s) => `<${s}>`).join('\n'));
    for (const secret of secrets) expect(text).not.toContain(secret);
    expect(text).not.toContain(MARKER);
    // A malformed list is covered too, and asked for by nobody while nothing is opened.
    const bad = await load({ databases: [] }, {}, { ...env, DATABASE_SECRET_KEYS: `k1:${MARKER}` });
    expect(bad.clean(`the key ${MARKER} of k1`)).toBe('the key *** of k1');
  });
});

describe('the side of the platform database that is read', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 9, minute));
  const says = (role: string, minute = 0, pair: string | null = 'main') => ({
    role,
    pair,
    changedAt: at(minute),
  });
  const silent = { silent: 'connect ECONNREFUSED' };
  const none = says('none', 0, null);
  const refused = (run: () => unknown): string => {
    try {
      run();
    } catch (e) {
      expect(e).toBeInstanceOf(StandbyError);
      return (e as Error).message;
    }
    throw new Error('expected a refusal');
  };

  it('both answer: the one that is the primary, of two the later one', () => {
    for (const [primary, standbySide, side] of [
      [says('primary'), says('standby'), 'primary'],
      [says('primary', 0), says('primary', 5), 'standby'],
      [says('primary', 5), says('primary', 0), 'primary'],
      [says('standby', 9), says('primary', 5), 'standby'],
      // Before the first `standby:init` no side has a role.
      [none, none, 'primary'],
      // The primary of another pair is not this pair's: a wrong STANDBY_URLS never wins.
      [says('primary', 0), says('primary', 5, 'other'), 'primary'],
    ] as const) {
      const chosen = choosePlatformSide('main', primary, standbySide);
      expect(chosen.side).toBe(side);
      expect(chosen.warning === null).toBe(side === 'primary');
    }
    expect(
      refused(() =>
        choosePlatformSide('main', says('standby'), says('standby'), { disaster: true }),
      ),
    ).toContain('no side the environment names is the primary');
  });

  it('a silent standby: the primary with a warning, unless that is an old side', () => {
    expect(choosePlatformSide('main', says('primary'), silent)).toEqual({
      side: 'primary',
      warning: expect.stringContaining('the standby of "main" does not answer'),
    });
    expect(refused(() => choosePlatformSide('main', says('standby'), silent))).toContain(
      'the standby of "main" does not answer (connect ECONNREFUSED)',
    );
  });

  it('a silent primary: the opened standby in every mode, a copy in a disaster only', () => {
    for (const disaster of [false, true]) {
      expect(choosePlatformSide('main', silent, says('primary'), { disaster })).toEqual({
        side: 'standby',
        warning: expect.stringContaining('still name the old side'),
      });
      expect(refused(() => choosePlatformSide('main', silent, silent, { disaster }))).toContain(
        'and the standby of "main" does not answer',
      );
      expect(refused(() => choosePlatformSide('main', silent, undefined, { disaster }))).toContain(
        'the platform database does not answer',
      );
      for (const wrong of [none, says('standby', 0, 'other'), says('primary', 0, 'other')]) {
        refused(() => choosePlatformSide('main', silent, wrong, { disaster }));
      }
    }
    expect(refused(() => choosePlatformSide('main', silent, says('standby')))).toContain(
      'was not opened as the primary',
    );
    expect(choosePlatformSide('main', silent, says('standby'), { disaster: true })).toMatchObject({
      side: 'standby',
      warning: expect.stringContaining('from the copy'),
    });
  });

  it('without a pair there is one side, and a copy is not taken for the platform database', () => {
    expect(choosePlatformSide('main', none, undefined)).toEqual({ side: 'primary', warning: null });
    expect(refused(() => choosePlatformSide('main', says('standby'), undefined))).toContain(
      'is itself a standby',
    );
  });
});
