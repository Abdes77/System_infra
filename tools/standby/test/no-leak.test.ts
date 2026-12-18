// KSB5, first part (docs/design/part-31.md 5.1): no URL or password leaves the standby's
// configuration and secret handling. A marker password made at run time sits in every map, every
// database URL variable, a SWITCH_ value, VERCEL_TOKEN and the heartbeat address; every refusal of
// `loadStandbyConfig`, every line through `standbyCleaner` and every error through `cleanError`
// must then carry neither the marker (as written or percent-encoded) nor any `postgres://` text.
// Later steps add their commands to this file.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import { loadStandbyConfig } from '../config.mjs';
import { cleanError, StandbyConfigError, StandbyError, standbyCleaner } from '../secrets.mjs';

const hex = randomBytes(8).toString('hex');
/** The marker as a password: with characters that a URL must percent-encode. */
const MARKER = `Mk${hex}/+=,`;
const ENCODED = encodeURIComponent(MARKER);
const HEARTBEAT_TOKEN = `hb${hex}`;
const forms = [
  MARKER,
  ENCODED,
  `Mk${hex}`,
  HEARTBEAT_TOKEN,
  `beats.example.test/ping/${HEARTBEAT_TOKEN}`,
];

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:${ENCODED}@127.0.0.1:${port}/${db}?connect_timeout=2`;

/** An environment with the marker in every place that holds a secret. */
function env(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
    MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
    TENANT_DATABASE_URL_B: url('erp_client', 1, 'erp_tenant_b'),
    CLIENT_PLATFORM_DATABASE_URL: url('erp_client', 1, 'erp_platform'),
    STANDBY_URLS: `platform=${url('erp_migrator', 2, 'sp')},main=${url('erp_migrator', 2, 'st')},b=${url('erp_migrator', 2, 'sb')}`,
    STANDBY_REPLICATOR_URLS: `platform=${url('erp_replicator', 2, 'sp')},main=${url('erp_replicator', 2, 'st')},b=${url('erp_replicator', 2, 'sb')}`,
    STANDBY_SOURCE_URLS: `main=${url('erp_replicator', 1, 'erp_tenant')}`,
    STANDBY_HEARTBEAT_URL: `https://beats.example.test/ping/${HEARTBEAT_TOKEN}`,
    SWITCH_CLIENT_PLATFORM_DATABASE_URL: url('erp_client', 3, 'sp'),
    SWITCH_ADMIN_SECRET: `sw-${MARKER}`,
    VERCEL_TOKEN: `vt-${MARKER}`,
    ...overrides,
  };
}

function assertClean(text: string, what: string): void {
  for (const form of forms) expect(text, what).not.toContain(form);
  expect(text, what).not.toMatch(/postgres(ql)?:\/\//i);
}

/** Every configuration `loadStandbyConfig` refuses, each with the marker in all its URLs. */
const refused: [string, Record<string, string | undefined>][] = [
  ['a bad name', { STANDBY_URLS: `Main=${url('m', 2, 'x')}` }],
  ['an entry without a name', { STANDBY_URLS: url('m', 2, 'x') }],
  ['a doubled name', { STANDBY_URLS: `main=${url('m', 2, 'x')},main=${url('m', 2, 'y')}` }],
  ['a URL of another kind', { STANDBY_URLS: `main=mysql://u:${ENCODED}@h/x` }],
  ['a pooler URL', { STANDBY_URLS: `main=postgres://u:${ENCODED}@ep-a-pooler.example.test/x` }],
  ['a malformed URL', { STANDBY_REPLICATOR_URLS: `main=postgres://u:${ENCODED}@[bad/x` }],
  ['a pooler primary', { MIGRATOR_TENANT_DATABASE_URL: `${url('m', 1, 'x')}&pgbouncer=true` }],
  ['a missing replicator URL', { STANDBY_REPLICATOR_URLS: '' }],
  ['a missing standby', { STANDBY_URLS: `main=${url('m', 2, 'st')}` }],
  ['a name without a primary', { STANDBY_SOURCE_URLS: `zz=${url('r', 1, 'x')}` }],
  [
    'platform beside a shared main',
    {
      MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
      TENANT_DATABASE_URL_B: undefined,
    },
  ],
  [
    'a standby on its primary',
    {
      STANDBY_URLS: `platform=${url('m', 1, 'erp_platform')},main=${url('m', 2, 'st')},b=${url('m', 2, 'sb')}`,
    },
  ],
  [
    'a malformed platform URL',
    { MIGRATOR_PLATFORM_DATABASE_URL: `postgres://u:${ENCODED}@[bad/x` },
  ],
  [
    'a platform URL of another kind',
    { MIGRATOR_PLATFORM_DATABASE_URL: `mysql://u:${ENCODED}@h/x` },
  ],
  ['a tenant database named platform', { TENANT_DATABASE_URL_PLATFORM: url('m', 1, 'erp_p') }],
  ['no database environment', { MIGRATOR_PLATFORM_DATABASE_URL: undefined }],
  ['a bad lag limit', { STANDBY_LAG_LIMIT_SECONDS: `x${MARKER}` }],
  ['a bad sequence margin', { STANDBY_SEQUENCE_MARGIN: ENCODED }],
];

describe('no secret in the output of the standby configuration (KSB5)', () => {
  it('accepts the full environment and cleans what it would print', () => {
    const config = loadStandbyConfig(env());
    expect(config.pairs.map((p) => p.name)).toEqual(['platform', 'main', 'b']);
    const line = config.pairs
      .map(
        (p) => `${p.name}: ${p.primaryUrl} ${p.standbyUrl} ${p.replicatorUrl} ${p.sourceUrl ?? ''}`,
      )
      .join('; ');
    assertClean(config.clean(`${line} ${config.heartbeatUrl}`), 'the pairs through clean');
  });

  for (const [label, overrides] of refused) {
    it(`refuses ${label} with a clean message`, () => {
      let caught: unknown;
      try {
        loadStandbyConfig(env(overrides));
      } catch (e) {
        caught = e;
      }
      expect(caught, label).toBeInstanceOf(StandbyConfigError);
      const e = caught as StandbyConfigError;
      assertClean(e.message, label);
      assertClean(String(e.stack), `${label}, stack`);
      const cleaned = cleanError(e, standbyCleaner(env(overrides)));
      expect(cleaned).toBeInstanceOf(StandbyConfigError);
      expect(cleaned.message).toBe(e.message);
    });
  }

  it('removes every secret of the environment from a line', () => {
    const e = env();
    const clean = standbyCleaner(e);
    const lines = [
      ...Object.values(e).filter((v): v is string => typeof v === 'string'),
      `password=${MARKER} and ${ENCODED}`,
      `connecting to ${url('erp_migrator', 2, 'st').replace('?connect_timeout=2', '')} failed`,
      `postgresql://u:${ENCODED}@db.example.test/x is down`,
      `POST beats.example.test/ping/${HEARTBEAT_TOKEN} answered 500`,
      `token vt-${MARKER} refused`,
    ];
    for (const line of lines) assertClean(clean(line), `the line "${clean(line)}"`);
    // Text without a secret stays as it is.
    expect(clean('pair main: lag 3 s, 1 true')).toBe('pair main: lag 3 s, 1 true');
  });

  it('cleans a driver error and any error into a StandbyError without cause or stack', async () => {
    const clean = standbyCleaner(env());
    const sql = postgres(url('erp_migrator', 1, 'st'), { max: 1, connect_timeout: 2 });
    let failure: unknown;
    try {
      await sql`select 1`;
    } catch (e) {
      failure = e;
    } finally {
      await sql.end({ timeout: 1 });
    }
    expect(failure).toBeInstanceOf(Error);
    for (const e of [
      failure,
      new Error(`could not connect with ${url('erp_migrator', 2, 'st')}`),
      Object.assign(new Error(`password ${MARKER}`), { cause: MARKER }),
      new StandbyError('SYNC', `subscription on ${url('erp_replicator', 1, 'x')} failed`),
      `a thrown string with ${ENCODED}`,
    ]) {
      const out = cleanError(e, clean);
      expect(out).toBeInstanceOf(StandbyError);
      assertClean(out.message, out.message);
      assertClean(String(out.stack), 'stack');
      expect((out as Error & { cause?: unknown }).cause).toBeUndefined();
      expect(out.code).toBe(e instanceof StandbyError ? 'SYNC' : 'FAILED');
    }
  });
});
