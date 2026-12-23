// The standby configuration (docs/design/part-31.md 4.1): the three maps in the `name=url` form,
// the primaries of the migrator's environment by name (`platform`, `main`, the others with `_`
// written `-`), `main` alone when the platform URL and `main` name one database, direct URLs only,
// all or nothing once STANDBY_URLS is set, the two limits, and the standbys' migrator variables.
// No database is reached: every URL points at a refused address.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAG_LIMIT_SECONDS,
  DEFAULT_SEQUENCE_MARGIN,
  loadStandbyConfig,
  requireSource,
  StandbyConfigError,
  standbyEnv,
} from '../config.mjs';

type Env = Record<string, string | undefined>;
const url = (role: string, port: number, db: string, host = '127.0.0.1') =>
  `postgres://${role}:pw-${role}@${host}:${port}/${db}?connect_timeout=2`;

/** One database for platform and tenant data, as at launch. */
const oneDb: Env = {
  MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp'),
  MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp'),
};
/** A platform database and the tenant databases `main` and `b_2`. */
const split: Env = {
  MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
  MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
  MIGRATOR_TENANT_DATABASE_URL_B_2: url('erp_migrator', 1, 'erp_tenant_b'),
};
const map = (entries: Record<string, string>) =>
  Object.entries(entries)
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
const standby = (db: string) => url('erp_migrator', 2, db);
const replicator = (db: string) => url('erp_replicator', 2, db);
const source = (db: string) => url('erp_replicator', 1, db);

function refusal(env: Env): StandbyConfigError {
  try {
    loadStandbyConfig(env);
  } catch (e) {
    expect(e).toBeInstanceOf(StandbyConfigError);
    return e as StandbyConfigError;
  }
  throw new Error('the configuration was accepted');
}

describe('loadStandbyConfig', () => {
  it('has no pairs when STANDBY_URLS is unset or empty, and the defaults', () => {
    for (const value of [undefined, '', '  ']) {
      const config = loadStandbyConfig({ ...oneDb, STANDBY_URLS: value });
      expect(config.pairs).toEqual([]);
      expect(config.lagLimitSeconds).toBe(DEFAULT_LAG_LIMIT_SECONDS);
      expect(config.sequenceMargin).toBe(DEFAULT_SEQUENCE_MARGIN);
      expect(config.heartbeatUrl).toBeUndefined();
      expect(config.hostingRegion).toBeUndefined();
      expect(typeof config.clean).toBe('function');
    }
    expect(DEFAULT_LAG_LIMIT_SECONDS).toBe(60);
    expect(DEFAULT_SEQUENCE_MARGIN).toBe(1000);
    // Without pairs the database environment is not needed.
    expect(loadStandbyConfig({ STANDBY_URLS: '' }).pairs).toEqual([]);
  });

  it('builds the one pair "main" when the platform URL and main name one database', () => {
    const config = loadStandbyConfig({
      ...oneDb,
      STANDBY_URLS: map({ main: standby('erp') }),
      STANDBY_REPLICATOR_URLS: map({ main: replicator('erp') }),
      STANDBY_SOURCE_URLS: map({ main: source('erp') }),
      STANDBY_HEARTBEAT_URL: 'https://beats.example.test/ping/abc',
      STANDBY_HOSTING_REGION: 'fra1',
    });
    expect(config.pairs).toEqual([
      {
        name: 'main',
        primaryUrl: oneDb.MIGRATOR_TENANT_DATABASE_URL,
        standbyUrl: standby('erp'),
        replicatorUrl: replicator('erp'),
        sourceUrl: source('erp'),
      },
    ]);
    expect(config.heartbeatUrl).toBe('https://beats.example.test/ping/abc');
    expect(config.hostingRegion).toBe('fra1');
    expect(standbyEnv(config)).toEqual({
      MIGRATOR_PLATFORM_DATABASE_URL: standby('erp'),
      MIGRATOR_TENANT_DATABASE_URL: standby('erp'),
    });
  });

  it('counts one database by host, port and name, whatever the role and parameters', () => {
    const env = {
      MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://a:x@LOCALHOST/erp',
      MIGRATOR_TENANT_DATABASE_URL: 'postgres://b:y@localhost:5432/erp?sslmode=disable',
      STANDBY_URLS: map({ main: standby('erp') }),
      STANDBY_REPLICATOR_URLS: map({ main: replicator('erp') }),
    };
    expect(loadStandbyConfig(env).pairs.map((p) => p.name)).toEqual(['main']);
  });

  it('refuses the pair "platform" when platform and main are one database, saying why', () => {
    const e = refusal({
      ...oneDb,
      STANDBY_URLS: map({ platform: standby('p'), main: standby('erp') }),
      STANDBY_REPLICATOR_URLS: map({ platform: replicator('p'), main: replicator('erp') }),
    });
    expect(e.message).toContain('STANDBY_URLS names "platform"');
    expect(e.message).toContain('only the pair "main" exists');
  });

  it('builds platform, main and b-2 for split databases, and mirrors the layout', () => {
    const config = loadStandbyConfig({
      ...split,
      // The role's own form wins over the plain name, as in loadDbEnv.
      TENANT_DATABASE_URL: url('someone', 1, 'other'),
      STANDBY_URLS: map({ 'b-2': standby('sb'), main: standby('st'), platform: standby('sp') }),
      STANDBY_REPLICATOR_URLS: map({
        platform: replicator('sp'),
        main: replicator('st'),
        'b-2': replicator('sb'),
      }),
      STANDBY_SOURCE_URLS: map({ main: source('erp_tenant') }),
    });
    expect(config.pairs.map((p) => p.name)).toEqual(['platform', 'main', 'b-2']);
    expect(config.pairs.map((p) => p.primaryUrl)).toEqual([
      split.MIGRATOR_PLATFORM_DATABASE_URL,
      split.MIGRATOR_TENANT_DATABASE_URL,
      split.MIGRATOR_TENANT_DATABASE_URL_B_2,
    ]);
    expect(config.pairs[2]).toEqual({
      name: 'b-2',
      primaryUrl: split.MIGRATOR_TENANT_DATABASE_URL_B_2,
      standbyUrl: standby('sb'),
      replicatorUrl: replicator('sb'),
    });
    expect(standbyEnv(config)).toEqual({
      MIGRATOR_PLATFORM_DATABASE_URL: standby('sp'),
      MIGRATOR_TENANT_DATABASE_URL: standby('st'),
      MIGRATOR_TENANT_DATABASE_URL_B_2: standby('sb'),
    });
    // The source URL is optional; the commands that need it ask through requireSource.
    const [platform, main] = config.pairs as [
      (typeof config.pairs)[number],
      (typeof config.pairs)[number],
    ];
    expect(requireSource(main)).toBe(source('erp_tenant'));
    expect(() => requireSource(platform)).toThrow(StandbyConfigError);
    expect(() => requireSource(platform)).toThrow(
      /STANDBY_SOURCE_URLS has no entry for "platform"/,
    );
  });

  it('refuses a pooler URL in any map and as a primary', () => {
    const pooled = 'postgres://erp_migrator:pw@ep-x-pooler.example.test:5432/erp';
    const base = {
      ...oneDb,
      STANDBY_URLS: map({ main: standby('erp') }),
      STANDBY_REPLICATOR_URLS: map({ main: replicator('erp') }),
    };
    for (const [variable, env] of [
      ['STANDBY_URLS', { ...base, STANDBY_URLS: map({ main: pooled }) }],
      ['STANDBY_REPLICATOR_URLS', { ...base, STANDBY_REPLICATOR_URLS: map({ main: pooled }) }],
      ['STANDBY_SOURCE_URLS', { ...base, STANDBY_SOURCE_URLS: map({ main: pooled }) }],
      [
        'STANDBY_URLS',
        { ...base, STANDBY_URLS: map({ main: `${standby('erp')}&pgbouncer=true` }) },
      ],
    ] as const) {
      const e = refusal(env);
      expect(e.message).toContain(`${variable} entry "main" is a pooler database URL`);
    }
    const e = refusal({ ...base, MIGRATOR_TENANT_DATABASE_URL: pooled });
    expect(e.message).toContain('the primary "main" is a pooler database URL');
  });

  it('refuses a bad name, a malformed entry, a doubled name and a URL of another kind', () => {
    const base = { ...oneDb, STANDBY_REPLICATOR_URLS: map({ main: replicator('erp') }) };
    expect(refusal({ ...base, STANDBY_URLS: map({ Main: standby('erp') }) }).message).toMatch(
      /STANDBY_URLS entry 1 is not name=url with a name matching/,
    );
    expect(refusal({ ...base, STANDBY_URLS: map({ b_2: standby('erp') }) }).message).toMatch(
      /STANDBY_URLS entry 1 is not name=url/,
    );
    expect(refusal({ ...base, STANDBY_URLS: standby('erp') }).message).toMatch(
      /STANDBY_URLS entry 1 is not name=url/,
    );
    expect(
      refusal({ ...base, STANDBY_URLS: `main=${standby('erp')},main=${standby('x')}` }).message,
    ).toBe('STANDBY_URLS names "main" twice');
    expect(refusal({ ...base, STANDBY_URLS: 'main=mysql://u:p@h/erp' }).message).toBe(
      'STANDBY_URLS entry "main" has no PostgreSQL URL',
    );
  });

  it('refuses a primary without a standby, without a replicator URL, and a name without a primary', () => {
    const replicators = map({
      platform: replicator('sp'),
      main: replicator('st'),
      'b-2': replicator('sb'),
    });
    const all = { platform: standby('sp'), main: standby('st'), 'b-2': standby('sb') };
    // A primary without a standby: all or nothing.
    let e = refusal({
      ...split,
      STANDBY_URLS: map({ platform: all.platform, main: all.main }),
      STANDBY_REPLICATOR_URLS: replicators,
    });
    expect(e.message).toContain('STANDBY_URLS has no entry for the primary "b-2"');
    // A missing replicator URL, also when the variable is empty.
    e = refusal({
      ...split,
      STANDBY_URLS: map(all),
      STANDBY_REPLICATOR_URLS: map({ platform: replicator('sp'), main: replicator('st') }),
    });
    expect(e.message).toBe('STANDBY_REPLICATOR_URLS has no entry for "b-2"');
    e = refusal({ ...split, STANDBY_URLS: map(all), STANDBY_REPLICATOR_URLS: '' });
    expect(e.message).toBe('STANDBY_REPLICATOR_URLS has no entry for "platform"');
    // A name without a primary, in each map.
    for (const label of ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS']) {
      const env: Env = { ...split, STANDBY_URLS: map(all), STANDBY_REPLICATOR_URLS: replicators };
      env[label] = `${env[label] ? `${env[label]},` : ''}c=${standby('sc')}`;
      e = refusal(env);
      expect(e.message).toContain(`${label} names "c": no primary database`);
      expect(e.message).toContain('platform, main, b-2');
    }
  });

  it('refuses a standby that names its primary, and two standbys on one database', () => {
    const replicators = map({ platform: replicator('sp'), main: replicator('st') });
    const env = { ...split, MIGRATOR_TENANT_DATABASE_URL_B_2: undefined };
    let e = refusal({
      ...env,
      STANDBY_URLS: map({ platform: standby('sp'), main: url('erp_migrator', 1, 'erp_tenant') }),
      STANDBY_REPLICATOR_URLS: replicators,
    });
    expect(e.message).toBe('STANDBY_URLS entry "main" names its primary database');
    e = refusal({
      ...env,
      STANDBY_URLS: map({ platform: standby('same'), main: standby('same') }),
      STANDBY_REPLICATOR_URLS: replicators,
    });
    expect(e.message).toBe('STANDBY_URLS entries "platform" and "main" name the same database');
  });

  it('refuses a missing database environment and a tenant id that makes no pair name', () => {
    const maps = {
      STANDBY_URLS: map({ main: standby('erp') }),
      STANDBY_REPLICATOR_URLS: map({ main: replicator('erp') }),
    };
    expect(refusal(maps).message).toMatch(/PLATFORM_DATABASE_URL.*is not set/);
    const e = refusal({ ...oneDb, ...maps, TENANT_DATABASE_URL__X: url('m', 1, 'erp_x') });
    expect(e.message).toContain('gives the pair name "-x"');
  });

  it('counts every local host as one, and refuses a malformed platform URL cleanly', () => {
    const maps = {
      STANDBY_URLS: map({ main: standby('erp') }),
      STANDBY_REPLICATOR_URLS: map({ main: replicator('erp') }),
    };
    const local = loadStandbyConfig({
      MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 5432, 'erp', 'localhost'),
      MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 5432, 'erp', '127.0.0.1'),
      ...maps,
    });
    expect(local.pairs.map((p) => p.name)).toEqual(['main']);
    for (const bad of ['not a url', 'mysql://u:p@h/erp']) {
      const e = refusal({ ...oneDb, MIGRATOR_PLATFORM_DATABASE_URL: bad, ...maps });
      expect(e.message).toContain('the primary "platform" is not a valid database URL');
    }
  });

  it('refuses a tenant database whose id gives the pair name "platform"', () => {
    for (const layout of [oneDb, split]) {
      const e = refusal({
        ...layout,
        MIGRATOR_TENANT_DATABASE_URL_PLATFORM: url('erp_migrator', 1, 'erp_tenant_p'),
        STANDBY_URLS: map({ platform: standby('sp'), main: standby('st') }),
        STANDBY_REPLICATOR_URLS: map({ platform: replicator('sp'), main: replicator('st') }),
      });
      expect(e.message).toContain('TENANT_DATABASE_URL_PLATFORM gives the pair name "platform"');
    }
  });

  it('reads the two limits as positive integers', () => {
    const config = loadStandbyConfig({
      STANDBY_LAG_LIMIT_SECONDS: ' 30 ',
      STANDBY_SEQUENCE_MARGIN: '5000',
    });
    expect(config.lagLimitSeconds).toBe(30);
    expect(config.sequenceMargin).toBe(5000);
    for (const bad of ['0', '-1', '1.5', 'ten', '1e3', '99999999999999999999']) {
      expect(refusal({ STANDBY_LAG_LIMIT_SECONDS: bad }).message).toBe(
        'STANDBY_LAG_LIMIT_SECONDS is not a positive integer',
      );
      expect(refusal({ STANDBY_SEQUENCE_MARGIN: bad }).message).toBe(
        'STANDBY_SEQUENCE_MARGIN is not a positive integer',
      );
    }
  });

  it('gives the variables of a list without `main` for what it holds', () => {
    const pair = (name: string) => ({
      name,
      primaryUrl: '',
      standbyUrl: standby(name),
      replicatorUrl: '',
    });
    const base = loadStandbyConfig({});
    expect(standbyEnv({ ...base, pairs: [pair('b-2')] })).toEqual({
      MIGRATOR_TENANT_DATABASE_URL_B_2: standby('b-2'),
    });
    expect(standbyEnv({ ...base, pairs: [pair('platform')] })).toEqual({
      MIGRATOR_PLATFORM_DATABASE_URL: standby('platform'),
    });
  });

  it('has no standby environment without pairs', () => {
    expect(() => standbyEnv(loadStandbyConfig({}))).toThrow(StandbyConfigError);
  });
});
