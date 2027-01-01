// The host `postgres` (TS6BS02, docs/design/part-30.md 2.10 stage 2): the rules of the owner URL
// and what else is refused before a connection is opened. The checks on a server are in
// `postgres.slow.test.ts`.
import net from 'node:net';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostError, hostFor } from '../../src/hosts/index.ts';
import { checkServerVersion, parseOwnerUrl } from '../../src/hosts/postgres.ts';

const ID = 'ts6b0';
const PASSWORD = 'never-print-this';
const HOST = 'db.example.com';
const TLS = 'sslmode=verify-full';
const GOOD = `postgres://owner:${PASSWORD}@${HOST}/acme?${TLS}`;

const connect = vi.spyOn(net.Socket.prototype, 'connect');
beforeEach(() => {
  connect.mockReset();
  connect.mockImplementation(() => {
    throw new Error('a connection was tried');
  });
});
afterEach(() => expect(connect).not.toHaveBeenCalled());

async function refusal(ownerUrl?: string, id = ID, providerRef = {}): Promise<HostError> {
  const saveRef = vi.fn(async () => {});
  const error = await hostFor('postgres', { ownerUrl })
    .create({ id, kind: 'dedicated', region: 'ca', providerRef, saveRef })
    .then(
      () => null,
      (e: unknown) => e,
    );
  if (!(error instanceof HostError)) throw new Error('not refused with a HostError');
  expect(saveRef).not.toHaveBeenCalled();
  for (const text of [String(error.stack), JSON.stringify(error), inspect(error)]) {
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(HOST);
    if (ownerUrl) expect(text).not.toContain(ownerUrl);
  }
  expect(error.cause).toBeUndefined();
  return error;
}

describe('the owner URL of the host "postgres"', () => {
  it('is taken apart as the driver reads it, with the port written', () => {
    expect(parseOwnerUrl(GOOD)).toEqual({
      href: `postgres://owner:${PASSWORD}@${HOST}:5432/acme?${TLS}`,
      ref: { host: HOST, port: '5432', database: 'acme' },
      user: 'owner',
      password: PASSWORD,
      sslmode: 'verify-full',
    });
    const other = parseOwnerUrl(`postgresql://o%40x:p%2Fq@DB.Example.com:6543/a_1?${TLS}`);
    expect(other.ref).toEqual({ host: HOST, port: '6543', database: 'a_1' });
    expect([other.user, other.password]).toEqual(['o@x', 'p/q']);
  });

  it('needs no sslmode on this machine only', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(parseOwnerUrl(`postgres://o:p@${host}/acme`).sslmode).toBeUndefined();
    }
    expect(parseOwnerUrl('postgres://o:p@localhost/acme?sslmode=disable').sslmode).toBe('disable');
  });

  it.each<[string, string | undefined, RegExp]>([
    ['no URL', undefined, /is missing/],
    ['no URL at all', `owner ${PASSWORD}`, /not a valid URL/],
    [
      'an unescaped "#" in the password',
      `postgres://o:#${PASSWORD}@${HOST}/a?${TLS}`,
      /valid|user/,
    ],
    ['another protocol', GOOD.replace('postgres:', 'https:'), /must start with/],
    ['no user', `postgres://:${PASSWORD}@${HOST}/acme?${TLS}`, /no user/],
    ['no host', `postgres:///acme?${TLS}`, /no user|no host|not a valid URL/],
    ['two hosts', GOOD.replace(HOST, `localhost,${HOST}`), /one plain host/],
    ['a socket folder', GOOD.replace(HOST, '%2Ftmp'), /one plain host/],
    ['no database', GOOD.replace('/acme', '/'), /no database/],
    ['a database name the roles do not take', GOOD.replace('acme', 'Acme-1'), /lower case/],
    ['a "%" that is not escaped', GOOD.replace(PASSWORD, `${PASSWORD}%zz`), /"%25"/],
  ])('is refused with %s', async (_what, url, sentence) => {
    const error = await refusal(url);
    expect(error.code).toBe('owner_url');
    expect(error.message).toMatch(sentence);
  });

  it('is refused for a pooler', async () => {
    for (const url of [
      GOOD.replace('db.', 'db-pooler.'),
      GOOD.replace('db.', 'DB-POOLER.'),
      `${GOOD}&pgbouncer=true`,
    ]) {
      const error = await refusal(url);
      expect(error.code).toBe('owner_url');
      expect(error.message).toMatch(/pooler/);
    }
  });

  it('is refused without sslmode=verify-full off this machine', async () => {
    for (const query of ['', '?sslmode=', '?sslmode=require', '?sslmode=verify-ca']) {
      const error = await refusal(GOOD.replace(`?${TLS}`, query));
      expect(error.code).toBe('owner_url');
      expect(error.message).toMatch(/sslmode=verify-full/);
    }
    // `URL` reads the first of two, the driver the last one.
    expect((await refusal(`${GOOD}&sslmode=require`)).message).toMatch(/more than once/);
  });

  it('is refused with any other parameter, also on this machine', async () => {
    for (const extra of ['host=db.example.org', 'sslrootcert=/tmp/ca.pem', 'SSLMODE=require']) {
      expect((await refusal(`${GOOD}&${extra}`)).message).toMatch(/no parameter but sslmode/);
      const local = `postgres://o:${PASSWORD}@localhost/acme?${extra}`;
      expect((await refusal(local)).message).toMatch(/no parameter but sslmode/);
    }
  });
});

describe('the host "postgres" without a server', () => {
  it('refuses a bad id', async () => {
    for (const id of ['', 'Acme', 'a"b', `a${'b'.repeat(31)}`]) {
      expect((await refusal(GOOD, id)).code).toBe('name');
    }
  });

  it('refuses a URL of another server or database than the stored one', async () => {
    const stored = { host: HOST, port: '5432', database: 'acme' };
    for (const [key, value] of Object.entries({ host: 'x.org', port: '6543', database: 'b' })) {
      const error = await refusal(GOOD, ID, { ...stored, [key]: value });
      expect(error.code).toBe('mismatch');
      expect(error.message).toContain(`another ${key} than`);
    }
    // A reference that is not complete proves nothing.
    expect((await refusal(GOOD, ID, { database: 'acme' })).code).toBe('mismatch');
  });

  it('never removes a database, with or without the owner URL', async () => {
    for (const options of [{}, { ownerUrl: GOOD }]) {
      const run = hostFor('postgres', options).remove({ id: ID, providerRef: {} });
      await expect(run).rejects.toMatchObject({ name: 'HostError', code: 'not_removable' });
    }
  });

  it('needs PostgreSQL 16 or later', () => {
    for (const version of [160000, 160004, 170001]) checkServerVersion(version);
    for (const version of [150010, 90624, Number.NaN]) {
      expect(() => checkServerVersion(version)).toThrow(/PostgreSQL 16 or later/);
    }
  });

  it('serves any region', () => {
    const host = hostFor('postgres');
    expect(host.host).toBe('postgres');
    for (const region of ['eu', 'ca']) expect(host.checkRegion(region)).toBeUndefined();
  });
});
