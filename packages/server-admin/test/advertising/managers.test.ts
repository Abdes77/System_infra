// `advertisingManagers.*` (TADHS08, autobuild/SPEC.md Q41.410): staff put a manager credential in
// and nobody gets it out. The credential is a marked value; every answer, audit row, console line
// and reported error of this file is searched for its forms (packages/server/test/connectors/
// needles.ts). `platform.ads_managers` has one row per platform for every test file:
// `withManagerRows`.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';
import { inspect } from 'node:util';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { compactDecrypt, importJWK } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../db/test/ads-managers-lock.ts';
import { formsOf, foundIn } from '../../../server/test/connectors/needles.ts';
import { REDACTED } from '../../src/audit.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const root = resolve(__dirname, '../../../..');
const SET = 'advertisingManagers.setCredential';
const LIST = 'advertisingManagers.list';
const CHECK = 'advertisingManagers.check';
const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];

/** Every character class a form could change: a slash, a plus, an equals sign, an ampersand. */
const PART = 'zq41TADHS08MarkedCredentialPart';
const CREDENTIAL = `1//0g+${PART}/=&%~end`;
const NEEDLES = [...formsOf('credential', CREDENTIAL), ...formsOf('its middle', PART)];

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/** A new pair as the tool of this step prints it. */
function newPair(): { publicKey: string; privateKey: string } {
  const text = execFileSync(process.execPath, [resolve(root, 'tools/ads/manager-key.mjs')], {
    encoding: 'utf8',
  });
  const value = (name: string) => new RegExp(`^${name}=(.+)$`, 'm').exec(text)?.[1] ?? '';
  return {
    publicKey: value('ADS_MANAGER_PUBLIC_KEY'),
    privateKey: value('ADS_MANAGER_PRIVATE_KEY'),
  };
}
const encoded = (jwk: unknown) => Buffer.from(JSON.stringify(jwk)).toString('base64url');
const decoded = (text: string) =>
  JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as Record<string, string>;

const pair = newPair();
const otherPair = newPair();

/** Opens a stored hand-over as the client side does. */
async function open(inbox: string, privateKey = pair.privateKey) {
  const key = await importJWK(decoded(privateKey), 'ECDH-ES+A256KW');
  const { plaintext, protectedHeader } = await compactDecrypt(inbox, key);
  return { value: new TextDecoder().decode(plaintext), header: protectedHeader };
}

const rowOf = async (platform = 'google') =>
  (await sql('select * from platform.ads_managers where platform = $1', [platform]))[0];
const auditOf = (staffId: string) =>
  sql<{ action: string; target: string | null; detail: Record<string, unknown> }>(
    `select action, target, detail from platform.staff_audit
      where staff_id = $1 and action like 'advertisingManagers.%' order by at, id`,
    [staffId],
  );

const input = (over: Record<string, unknown> = {}) => ({
  platform: 'google',
  externalId: '123-456_Manager',
  billingId: null as string | null,
  refreshToken: CREDENTIAL,
  ...over,
});

/** Everything the staff API wrote or answered in a case, for the search after it. */
let seen: string[] = [];
const keep = (what: unknown) => {
  seen.push(typeof what === 'string' ? what : inspect(what, { depth: 12, showHidden: true }));
};
const reported: unknown[] = [];

const staff = staffApp({
  reportError: (error) => {
    reported.push(error);
    keep(error);
  },
});
async function call(name: string, body: unknown, session: { cookie: string }) {
  const res = await staff.call(name, body, session.cookie);
  keep(JSON.stringify(res.data ?? null));
  return res;
}

let release: (() => Promise<void>) | undefined;
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  release = await withManagerRows();
  owner = await signInStaff('owner');
  support = await signInStaff('support');
}, 120_000);
afterAll(() => release?.());

beforeEach(async () => {
  vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', pair.publicKey);
  await sql('delete from platform.ads_managers');
  await sql('delete from platform.staff_audit where staff_id = any($1::uuid[])', [
    [owner.staffId, support.staffId],
  ]);
  seen = [];
  reported.length = 0;
  for (const level of ['debug', 'info', 'log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => args.forEach(keep));
  }
});
// After every case: the credential is in nothing that was answered, logged, reported or audited.
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  const audited = await sql<{ row: string }>(
    'select a::text as row from platform.staff_audit a where staff_id = any($1::uuid[])',
    [[owner.staffId, support.staffId]],
  );
  const text = [...seen, ...audited.map((a) => a.row)].join('\n');
  expect(foundIn(text, NEEDLES)).toEqual([]);
});

describe('advertisingManagers.setCredential', () => {
  it('stores the credential encrypted for the client side, with one audit row in its transaction', async () => {
    const res = await call(SET, input({ billingId: 'pay-1' }), owner);
    expect(res).toEqual({ status: 200, data: { ok: true } });

    const row = await rowOf();
    expect(row).toMatchObject({
      external_id: '123-456_Manager',
      billing_id: 'pay-1',
      box: null,
      state: 'received',
      set_by: owner.staffId,
    });
    expect(row?.set_at).toBeInstanceOf(Date);
    // The stored row shows nothing of the credential either.
    expect(foundIn(JSON.stringify(row), NEEDLES)).toEqual([]);

    const { value, header } = await open(String(row?.inbox));
    expect(value).toBe(CREDENTIAL);
    expect(Object.keys(header).sort()).toEqual(['alg', 'enc', 'epk', 'externalId', 'platform']);
    expect(header).toMatchObject({
      alg: 'ECDH-ES+A256KW',
      enc: 'A256GCM',
      platform: 'google',
      externalId: '123-456_Manager',
    });

    expect(await auditOf(owner.staffId)).toEqual([
      {
        action: SET,
        target: 'advertising:google',
        detail: {
          input: {
            platform: 'google',
            externalId: '123-456_Manager',
            billingId: 'pay-1',
            refreshToken: REDACTED,
          },
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it('what is stored does not open with another key', async () => {
    expect((await call(SET, input(), owner)).status).toBe(200);
    const inbox = String((await rowOf())?.inbox);
    await expect(open(inbox, otherPair.privateKey)).rejects.toThrow();
    // Nor under a header that names another platform.
    const [head = '', ...rest] = inbox.split('.');
    const moved = encoded({ ...decoded(head), platform: 'meta' });
    await expect(open([moved, ...rest].join('.'))).rejects.toThrow();
  });

  it('takes every platform, and the longest credential', async () => {
    for (const platform of PLATFORMS) {
      const res = await call(SET, input({ platform }), owner);
      expect(res.status, platform).toBe(200);
      expect((await open(String((await rowOf(platform))?.inbox))).header.platform).toBe(platform);
    }
    const longest = CREDENTIAL.padEnd(8192, 'x');
    const res = await call(
      SET,
      input({ externalId: 'a'.repeat(100), refreshToken: longest }),
      owner,
    );
    expect(res.status).toBe(200);
    expect((await open(String((await rowOf())?.inbox))).value).toBe(longest);
  });

  it('clears everything of the credential it replaces and ends a running lease', async () => {
    expect((await call(SET, input(), owner)).status).toBe(200);
    const lease = newId();
    const client = platformApi('client');
    const box = { v: 1, kid: 'k1', data: 'b2xk' };
    expect(await client.ads_manager_lease('google', lease, 60)).toBeInstanceOf(Date);
    // As after a failed refresh of a credential that once worked, with a check asked for.
    await sql(
      `update platform.ads_managers
          set box = $1::text::jsonb, inbox = null, state = 'failed', last_error = 'sign_in_again',
              expires_at = now(), verified_at = now(), check_requested_at = now(),
              billing_id = 'old'`,
      [JSON.stringify(box)],
    );

    const res = await call(SET, input({ externalId: 'second', refreshToken: 'second' }), owner);
    expect(res.status).toBe(200);
    const row = await rowOf();
    expect(row).toMatchObject({
      external_id: 'second',
      billing_id: null,
      state: 'received',
      box: null,
      expires_at: null,
      lease_id: null,
      lease_until: null,
      last_error: null,
      verified_at: null,
      check_requested_at: null,
    });
    // The holder of the old lease stores nothing any more.
    const stored = await client.ads_manager_store({
      platform: 'google',
      leaseId: lease,
      box,
      expiresAt: null,
      state: 'ready',
      lastError: null,
      verified: true,
    });
    expect(stored).toBe(false);
    expect(await rowOf()).toEqual(row);
    expect((await open(String(row?.inbox))).value).toBe('second');
  });

  it('refuses a bad value by naming the field, and writes nothing', async () => {
    const cases: [string, Record<string, unknown>][] = [
      ['refreshToken', { refreshToken: CREDENTIAL.padEnd(8193, 'x') }],
      ['refreshToken', { refreshToken: `${CREDENTIAL}\n` }],
      ['refreshToken', { refreshToken: `${CREDENTIAL}\r\nX-Header: 1` }],
      ['refreshToken', { refreshToken: `${CREDENTIAL}\u0000` }],
      ['refreshToken', { refreshToken: `${CREDENTIAL}\u007f` }],
      ['refreshToken', { refreshToken: `${CREDENTIAL}\u200b` }],
      ['refreshToken', { refreshToken: '' }],
      ['refreshToken', { refreshToken: 4_141_414_141 }],
      ['refreshToken', { refreshToken: [CREDENTIAL] }],
      ['refreshToken', { refreshToken: undefined }],
      // A credential in the wrong field is not repeated either.
      ['externalId', { externalId: CREDENTIAL }],
      ['externalId', { externalId: '' }],
      ['externalId', { externalId: 'a'.repeat(101) }],
      ['externalId', { externalId: 'id\n' }],
      ['billingId', { billingId: CREDENTIAL }],
      ['billingId', { billingId: undefined }],
      ['billingId', { billingId: 'group:' }],
      ['billingId', { billingId: 'group:80a1' }],
      ['billingId', { billingId: 'group:08' }],
      ['billingId', { billingId: ' group:8001' }],
      ['platform', { platform: CREDENTIAL }],
      ['platform', { platform: 'amazon' }],
    ];
    for (const [field, over] of cases) {
      const res = await call(SET, input(over), owner);
      const text = JSON.stringify(res.data);
      expect(res.status, `${field}: ${text}`).toBe(400);
      expect(text).not.toContain('4141414141');
      const { issues } = (res.data as { data: { issues: { path: string[] }[] } }).data;
      expect([...new Set(issues.map((i) => i.path.join('.')))], text).toEqual([field]);
    }
    // A field the contract does not know would otherwise reach the audit row.
    const unknown = await call(SET, input({ accessToken: CREDENTIAL }), owner);
    expect(unknown.status).toBe(400);
    expect(await sql('select 1 from platform.ads_managers')).toEqual([]);
    expect(await auditOf(owner.staffId)).toEqual([]);
  });

  it('answers not_configured without a usable public key and leaves the row as it was', async () => {
    expect((await call(SET, input(), owner)).status).toBe(200);
    const before = await rowOf();
    const audited = await auditOf(owner.staffId);

    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey;
    const good = decoded(pair.publicKey);
    const keys: Record<string, string | undefined> = {
      unset: undefined,
      blank: '  ',
      'no JSON': 'marked-key-text',
      'JSON null': encoded(null),
      'another curve': encoded(p384.export({ format: 'jwk' })),
      'not on the curve': encoded({ ...good, x: good.y }),
      'without y': encoded({ ...good, y: undefined }),
      'the private key': pair.privateKey,
    };
    for (const [name, value] of Object.entries(keys)) {
      vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', value);
      const from = seen.length;
      const res = await call(SET, input({ externalId: 'other' }), owner);
      expect(res.status, name).toBe(422);
      expect(res.data, name).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'platform', code: 'not_configured' }] },
      });
      if (value?.trim()) expect(seen.slice(from).join('\n'), name).not.toContain(value);
    }
    expect(reported).toEqual([]);
    expect(await rowOf()).toEqual(before);
    expect(await auditOf(owner.staffId)).toEqual(audited);
  });

  it('a failure reports no credential, and the row is not stored without its audit row', async () => {
    const session = { staffId: owner.staffId, roleKey: 'owner', secondFactor: true as const };
    const report = (error: unknown) => {
      reported.push(error);
      keep(error);
    };
    // The audit row fails after the credential was written.
    const noAudit = adminTestApp({
      session,
      reportError: report,
      audit: async () => {
        throw new Error('no audit today');
      },
    });
    const refused = await noAudit.call(SET, input());
    keep(JSON.stringify(refused.data));
    expect(refused.status).toBe(500);
    expect(reported).toHaveLength(1);
    // The write itself fails in the database, once to a given reporter, once to the default one.
    const badStaff = { ...session, staffId: 'no-uuid' };
    for (const app of [
      adminTestApp({ session: badStaff, reportError: report }),
      adminTestApp({ session: badStaff }),
    ]) {
      const from = seen.length;
      const failed = await app.call(SET, input());
      expect(seen.length).toBeGreaterThan(from);
      keep(JSON.stringify(failed.data));
      expect(failed.status).toBe(500);
    }
    expect(reported).toHaveLength(2);
    expect(await rowOf()).toBeUndefined();
  });
});

describe('advertisingManagers.list', () => {
  const EMPTY = {
    externalId: null,
    billingId: null,
    credentialSet: false,
    state: null,
    lastError: null,
    expiresAt: null,
    verifiedAt: null,
    setBy: null,
    setAt: null,
  };
  interface Managers {
    managers: Record<string, unknown>[];
  }

  it('answers all five platforms, with nulls where no row is, and leaves no audit row', async () => {
    const res = await call(LIST, undefined, support);
    expect(res).toEqual({
      status: 200,
      data: { managers: PLATFORMS.map((platform) => ({ platform, ...EMPTY })) },
    });
    expect(await auditOf(support.staffId)).toEqual([]);
  });

  it('shows the state of a credential and no part of box or inbox', async () => {
    // An invoice group at Meta is written with its word.
    expect((await call(SET, input({ billingId: 'group:8001' }), owner)).status).toBe(200);
    expect((await call(SET, input({ billingId: 'pay-1' }), owner)).status).toBe(200);
    const box = { v: 1, kid: 'marked-kid', data: 'marked-sealed-box' };
    await sql(
      `insert into platform.ads_managers
         (platform, external_id, box, state, last_error, expires_at, set_by, set_at, verified_at)
       values
         ('linkedin', 'li-1', $1::text::jsonb, 'failed', 'sign_in_again', '2027-01-02T03:04:05Z',
          $2::uuid, '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'),
         ('tiktok', 'tt-1', null, 'failed', 'inbox_unreadable', null, $2::uuid, now(), null),
         ('amazon', 'am-1', null, 'failed', null, null, null, null, null)`,
      [JSON.stringify(box), owner.staffId],
    );
    const res = await call(LIST, undefined, support);
    expect(res.status).toBe(200);
    const { managers } = res.data as Managers;
    expect(managers.map((m) => m.platform)).toEqual(PLATFORMS);
    const of = (platform: string) => managers.find((m) => m.platform === platform);
    expect(of('google')).toEqual({
      ...EMPTY,
      platform: 'google',
      externalId: '123-456_Manager',
      billingId: 'pay-1',
      credentialSet: true,
      state: 'received',
      setBy: owner.staffId,
      setAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    });
    expect(of('linkedin')).toEqual({
      platform: 'linkedin',
      externalId: 'li-1',
      billingId: null,
      credentialSet: true,
      state: 'failed',
      lastError: 'sign_in_again',
      expiresAt: '2027-01-02T03:04:05.000Z',
      verifiedAt: '2026-12-02T00:00:00.000Z',
      setBy: owner.staffId,
      setAt: '2026-12-01T00:00:00.000Z',
    });
    // The client side emptied an inbox it could not open: nothing is stored any more.
    expect(of('tiktok')).toMatchObject({ credentialSet: false, state: 'failed' });
    expect(of('meta')).toEqual({ platform: 'meta', ...EMPTY });

    const text = JSON.stringify(res.data);
    const inbox = String((await rowOf())?.inbox);
    for (const part of [...inbox.split('.'), box.kid, box.data]) {
      expect(part.length).toBeGreaterThan(8);
      expect(text).not.toContain(part);
    }
  });
});

describe('advertisingManagers.check', () => {
  it('asks for a check, changes nothing else, and answers the row as list does', async () => {
    expect((await call(SET, input(), owner)).status).toBe(200);
    const before = await rowOf();
    const res = await call(CHECK, { platform: 'google' }, owner);
    expect(res.status).toBe(200);
    const listed = (await call(LIST, undefined, owner)).data as { managers: unknown[] };
    expect(res.data).toEqual(listed.managers[0]);

    const after = await rowOf();
    expect(after?.check_requested_at).toBeInstanceOf(Date);
    expect({ ...after, check_requested_at: null }).toEqual(before);
    expect((await auditOf(owner.staffId))[1]).toMatchObject({
      action: CHECK,
      target: 'advertising:google',
      detail: { input: { platform: 'google' } },
    });
  });

  it('answers NOT_FOUND without a row, refuses an unknown platform, and leaves no audit row', async () => {
    const missing = await call(CHECK, { platform: 'meta' }, owner);
    expect(missing.status).toBe(404);
    expect(missing.data).toMatchObject({ code: 'NOT_FOUND' });
    expect((await call(CHECK, { platform: 'amazon' }, owner)).status).toBe(400);
    const extra = await call(CHECK, { platform: 'meta', refreshToken: CREDENTIAL }, owner);
    expect(extra.status).toBe(400);
    expect(await sql('select 1 from platform.ads_managers')).toEqual([]);
    expect(await auditOf(owner.staffId)).toEqual([]);
  });
});

describe('who may call them', () => {
  const calls: [string, unknown, string][] = [
    [LIST, undefined, 'advertising.read'],
    [SET, input(), 'advertising.money'],
    [CHECK, { platform: 'google' }, 'advertising.money'],
  ];

  it('nobody without a session', async () => {
    for (const [name, body] of calls) {
      expect((await call(name, body, { cookie: '' })).status, name).toBe(401);
    }
    expect(await rowOf()).toBeUndefined();
  });

  it('support reads the state and changes nothing', async () => {
    expect((await call(LIST, undefined, support)).status).toBe(200);
    for (const [name, body] of calls.slice(1)) {
      const res = await call(name, body, support);
      expect(res.status, name).toBe(403);
      expect(res.data, name).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await rowOf()).toBeUndefined();
    expect(await auditOf(support.staffId)).toEqual([]);
  });

  it('a role with every permission but the one named is refused; that one alone is enough', async () => {
    const { STAFF_PERMISSIONS } = await import('@erp/api-contract-admin');
    const session = { staffId: owner.staffId, roleKey: 'custom', secondFactor: true as const };
    for (const [name, body, permission] of calls) {
      const without = adminTestApp({
        session,
        rolePermissions: () => STAFF_PERMISSIONS.filter((p) => p !== permission),
      });
      const refused = await without.call(name, body);
      keep(JSON.stringify(refused.data));
      expect(refused.status, name).toBe(403);
      const only = adminTestApp({ session, rolePermissions: () => [permission] });
      const allowed = await only.call(name, body);
      keep(JSON.stringify(allowed.data));
      expect(allowed.status, name).toBe(200);
    }
  });
});

// The child gets 60 s and its case a little more: a cold `tsx` start on a busy runner is slow
// (the 19 December 2026 decision in docs/DECISIONS.md).
describe('the admin app', () => {
  const SPAWN_TIMEOUT = 70_000;
  /** Starts the entry; resolves with its output once it listens or ended. */
  function start(env: Record<string, string>): Promise<{ listening: boolean; text: string }> {
    return new Promise((done, fail) => {
      const child: ChildProcess = spawn(
        process.execPath,
        ['--import', 'tsx', resolve(root, 'apps/admin/server/index.ts')],
        {
          cwd: root,
          env: { ...process.env, TENANT_SECRETS_KEYS: '', PORT: '0', ...env },
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 60_000,
          killSignal: 'SIGKILL',
        },
      );
      let text = '';
      const read = (chunk: unknown) => {
        text += String(chunk);
        if (text.includes('admin API listening')) child.kill('SIGKILL');
      };
      child.stdout?.on('data', read);
      child.stderr?.on('data', read);
      child.on('error', fail);
      child.on('close', () => done({ listening: text.includes('admin API listening'), text }));
    });
  }

  it(
    'does not start with ADS_MANAGER_PRIVATE_KEY set and names the variable, not its value',
    async () => {
      const run = await start({ ADS_MANAGER_PRIVATE_KEY: pair.privateKey });
      expect(run.listening, run.text).toBe(false);
      expect(run.text).toContain('ADS_MANAGER_PRIVATE_KEY must not be set on the admin API');
      expect(run.text).not.toContain(pair.privateKey);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'starts without either key',
    async () => {
      const run = await start({ ADS_MANAGER_PRIVATE_KEY: '', ADS_MANAGER_PUBLIC_KEY: '' });
      expect(run.listening, run.text).toBe(true);
    },
    SPAWN_TIMEOUT,
  );
});
