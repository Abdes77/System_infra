// The mark on the person (`two_factor_enabled`) follows the authenticator whatever fails while it is
// confirmed or removed (`settlingTwoFactor`, packages/server/src/auth/two-factor.ts; keeper repairs 16):
// a failed first confirmation locks nobody out, a failure never takes the mark from somebody whose
// authenticator is confirmed, and a removal is told to the person although the route failed.
import { base32 } from '@better-auth/utils/base32';
import { createTestTenant, withConn } from '@erp/db/testing';
import { APIError } from 'better-auth/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { instanceOf } from '../../src/auth/instance.ts';
import {
  Jar,
  secondFactorSetup,
  sessionRows,
  totpCodes,
  userIdOf,
} from './second-factor-support.ts';
import { sql, unique } from './support.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const VERIFY = '/two-factor/verify-totp';
const DISABLE = '/two-factor/disable';

const stateOf = async (userId: string) => {
  const [row] = await sql(
    `select u.two_factor_enabled as marked, f.verified
       from auth."user" u left join auth.two_factor f on f.user_id = u.id
      where u.id = $1::uuid`,
    [userId],
  );
  return { marked: row?.marked === true, confirmed: (row?.verified ?? null) as boolean | null };
};

type Setup = ReturnType<typeof secondFactorSetup>;

/** The library's own adapters of the instance, where a failure is planted for one call. */
async function libraryOf(s: Setup) {
  const { adapter, internalAdapter } = await instanceOf(s.auth).$context;
  return { adapter, internalAdapter };
}

/** A person signed in by code who has started an enrolment and not confirmed it. */
async function enrolling() {
  const s = secondFactorSetup();
  const email = `${unique('settle')}@example.test`;
  const jar = new Jar();
  expect((await s.signInByCode(jar, email)).status).toBe(200);
  const enabled = await s.send(jar, '/two-factor/enable', {});
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const secret = base32.decode(new URL(totpURI).searchParams.get('secret') as string) as Uint8Array;
  const verify = async (from: Jar = jar) =>
    s.send(from, VERIFY, { code: (await totpCodes(secret)).right });
  return { s, email, jar, verify, userId: await userIdOf(email), library: await libraryOf(s) };
}

/** A person with a confirmed authenticator, signed in with it. */
async function enrolled() {
  const it = await enrolling();
  expect((await it.verify()).status).toBe(200);
  expect(await stateOf(it.userId)).toEqual({ marked: true, confirmed: true });
  it.s.notices.length = 0;
  return it;
}

const status = async (answer: Promise<Response>): Promise<number> =>
  answer.then(
    (res) => res.status,
    () => 500,
  );

type Library = Awaited<ReturnType<typeof libraryOf>>;

/** Where the library can fail between the mark and the confirmation. */
const CAUSES: [string, (library: Library) => void][] = [
  [
    'the session hook refuses',
    ({ internalAdapter }) => {
      vi.spyOn(internalAdapter, 'createSession').mockRejectedValueOnce(
        new APIError('FORBIDDEN', { code: 'method_not_allowed', message: 'refused' }),
      );
    },
  ],
  [
    'the session cannot be written',
    ({ internalAdapter }) => {
      vi.spyOn(internalAdapter, 'createSession').mockRejectedValueOnce(new Error('no room'));
    },
  ],
  [
    'the old session cannot be ended',
    ({ internalAdapter }) => {
      vi.spyOn(internalAdapter, 'deleteSession').mockRejectedValueOnce(new Error('lost'));
    },
  ],
  [
    'the confirmation cannot be written',
    ({ adapter }) => {
      const update = adapter.update.bind(adapter);
      vi.spyOn(adapter, 'update').mockImplementation(async (input) => {
        if (input.model === 'twoFactor') throw new Error('lost');
        return update(input) as never;
      });
    },
  ],
];

describe('a first confirmation that fails', () => {
  it.each(CAUSES)('leaves nobody marked, and the next sign-in works: %s', async (_name, plant) => {
    const { s, email, jar, verify, userId, library } = await enrolling();
    plant(library);
    expect(await status(verify(jar))).toBeGreaterThanOrEqual(400);
    vi.restoreAllMocks();
    expect(await stateOf(userId)).toEqual({ marked: false, confirmed: false });
    expect(s.notices).toEqual([]);

    const again = new Jar();
    expect((await s.signInByCode(again, email)).status).toBe(200);
    expect((await s.sessionOf(again))?.methods).toEqual(['email-code']);
    // The same enrolment is confirmed there.
    expect((await verify(again)).status).toBe(200);
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
    expect(s.notices.map((n) => n.notice)).toEqual(['authenticator-added']);
  });

  it('the answer stays the refusal when the settling fails too', async () => {
    const { jar, verify, library } = await enrolling();
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(library.internalAdapter, 'createSession').mockRejectedValueOnce(
      new APIError('FORBIDDEN', { code: 'policy_changed', message: 'refused' }),
    );
    vi.spyOn(library.adapter, 'transaction').mockRejectedValueOnce(new Error('away'));
    const res = await verify(jar);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'policy_changed' });
    expect(said.mock.calls.flat().join(' ')).toContain('was not settled');
  });

  it('an enrolment begun again over the one just confirmed locks nobody out', async () => {
    const { s, email, jar, verify, userId, library } = await enrolling();
    const find = library.adapter.findOne.bind(library.adapter);
    let once = true;
    vi.spyOn(library.adapter, 'findOne').mockImplementation(async (input) => {
      const row = await find(input);
      if (once && input.model === 'twoFactor') {
        once = false;
        expect((await verify(jar)).status).toBe(200);
      }
      return row as never;
    });
    const before = new Jar();
    for (const [name, value] of jar.cookies) before.cookies.set(name, value);
    await status(s.send(before, '/two-factor/enable', {}));
    vi.restoreAllMocks();
    expect(once).toBe(false);
    expect(await stateOf(userId)).toEqual({ marked: false, confirmed: false });
    const later = new Jar();
    expect((await s.signInByCode(later, email)).status).toBe(200);
    await s.enrol(later);
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
  });

  it('a wrong code changes nothing', async () => {
    const { s, jar, userId } = await enrolling();
    expect((await s.send(jar, VERIFY, { code: '000' })).status).toBe(401);
    expect(await stateOf(userId)).toEqual({ marked: false, confirmed: false });
    expect(await sessionRows(userId)).toHaveLength(1);
  });
});

describe('a first confirmation that our own session hooks end', () => {
  /** Runs `sql` in the workspace's own scope. */
  const inTenant = (tenant: Awaited<ReturnType<typeof createTestTenant>>, text: string) =>
    withConn('migrator', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await c.query(text);
      await c.query('commit');
    });
  const rule = (methods: string) =>
    `update tenant.signin_policy set methods = '${methods}', version = version + 1`;

  /** What happens between the mark and the new session (`before`) or once that is written. */
  const ENDS: [string, 'before' | 'after', (t: Parameters<typeof inTenant>[0]) => Promise<void>][] =
    [
      [
        'the policy cannot be read',
        'before',
        async () => {
          throw new Error('busy');
        },
      ],
      ['the policy takes the method away', 'before', (t) => inTenant(t, rule('{passkey}'))],
      [
        'the second look at the policy fails',
        'after',
        async () => {
          throw new Error('busy');
        },
      ],
      ['the policy changed meanwhile', 'after', (t) => inTenant(t, rule('{email-code}'))],
    ];

  it.each(ENDS)('leaves nobody marked: %s', async (_name, when, end) => {
    const tenant = await createTestTenant();
    await inTenant(
      tenant,
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ('${tenant.tenantId}', '{email-code}', 'optional', 720, 30, 2160)`,
    );
    let userId = '';
    let ended = 0;
    const s = secondFactorSetup(
      {
        // Read by the hooks alone at this moment: the person is marked, and has one session before
        // the new one is written and two after it.
        tenantFeatures: async () => {
          if (userId !== '' && ended === 0 && (await stateOf(userId)).marked) {
            const sessions = (await sessionRows(userId)).length;
            if (sessions === (when === 'before' ? 1 : 2)) {
              ended += 1;
              await end(tenant);
            }
          }
          return ['signin.policy', 'signin.methods'];
        },
      },
      tenant.host,
    );
    const email = `${unique('settle-hook')}@example.test`;
    const jar = new Jar();
    expect((await s.signInByCode(jar, email)).status).toBe(200);
    const enabled = await s.send(jar, '/two-factor/enable', {});
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    const secret = base32.decode(
      new URL(totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    const verify = async (from: Jar) =>
      s.send(from, VERIFY, { code: (await totpCodes(secret)).right });
    userId = await userIdOf(email);

    expect(await status(verify(jar))).toBeGreaterThanOrEqual(400);
    expect(ended).toBe(1);
    expect(await stateOf(userId)).toEqual({ marked: false, confirmed: false });

    await inTenant(tenant, rule('{email-code}'));
    const again = new Jar();
    expect((await s.signInByCode(again, email)).status).toBe(200);
    expect((await verify(again)).status).toBe(200);
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
  });
});

describe('a confirmed authenticator keeps its mark', () => {
  it('when another confirmation fails while this one goes through', async () => {
    const { s, email, jar, verify, userId, library } = await enrolling();
    const other = new Jar();
    expect((await s.signInByCode(other, email)).status).toBe(200);
    // The first request stands between its mark and its session while the second confirms.
    vi.spyOn(library.internalAdapter, 'createSession').mockImplementationOnce(async () => {
      await sql('update auth."user" set two_factor_enabled = false where id = $1::uuid', [userId]);
      expect((await verify(other)).status).toBe(200);
      throw new Error('lost');
    });
    expect(await status(verify(jar))).toBeGreaterThanOrEqual(400);
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
  });

  it('when a failed one took the mark back just before this one was confirmed', async () => {
    const { verify, jar, userId, library } = await enrolling();
    const update = library.adapter.update.bind(library.adapter);
    vi.spyOn(library.adapter, 'update').mockImplementation(async (input) => {
      if (input.model === 'twoFactor') {
        await sql('update auth."user" set two_factor_enabled = false where id = $1::uuid', [
          userId,
        ]);
      }
      return update(input) as never;
    });
    expect((await verify(jar)).status).toBe(200);
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
  });

  /** A confirmation is refused while another connection, holding the person's row, confirms. */
  it('when it is confirmed while a failed one waits for the person', async () => {
    const { jar, verify, userId, library } = await enrolling();
    let confirmed: Promise<void> | undefined;
    vi.spyOn(library.internalAdapter, 'createSession').mockImplementationOnce(async () => {
      let locked = () => {};
      const held = new Promise<void>((resolve) => {
        locked = resolve;
      });
      confirmed = withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        await c.query('select 1 from auth."user" where id = $1::uuid for update', [userId]);
        locked();
        await new Promise((resolve) => setTimeout(resolve, 400));
        await c.query('update auth.two_factor set verified = true where user_id = $1::uuid', [
          userId,
        ]);
        await c.query('commit');
      });
      await held;
      throw new Error('lost');
    });
    expect(await status(verify(jar))).toBeGreaterThanOrEqual(400);
    await confirmed;
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
  });

  it('and nobody else changes the person between the look and the write', async () => {
    const { jar, verify, userId, library } = await enrolling();
    const transaction = library.adapter.transaction.bind(library.adapter);
    const outside: string[] = [];
    vi.spyOn(library.adapter, 'transaction').mockImplementation(((work: (tx: object) => unknown) =>
      transaction((async (tx: { findOne: (input: unknown) => Promise<unknown> }) =>
        work({
          ...tx,
          findOne: async (input: unknown) => {
            const row = await tx.findOne(input);
            await sql('select 1 from auth."user" where id = $1::uuid for update nowait', [
              userId,
            ]).then(
              () => outside.push('free'),
              (error: { code?: string }) => outside.push(String(error.code)),
            );
            return row;
          },
        })) as never)) as never);
    expect((await verify(jar)).status).toBe(200);
    // 55P03: the lock is not available.
    expect(outside).toEqual(['55P03']);
  });

  it('when a wrong code is given in the session', async () => {
    const { s, jar, userId } = await enrolled();
    expect((await s.send(jar, VERIFY, { code: '000' })).status).toBe(401);
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
  });

  it('when the removal fails before the authenticator is gone', async () => {
    const { s, email, jar, userId, library } = await enrolled();
    vi.spyOn(library.adapter, 'delete').mockRejectedValueOnce(new Error('lost'));
    expect(await status(s.send(jar, DISABLE, {}))).toBeGreaterThanOrEqual(400);
    vi.restoreAllMocks();
    expect(await stateOf(userId)).toEqual({ marked: true, confirmed: true });
    expect(s.notices).toEqual([]);
    // The emailed code alone still signs nobody in.
    const later = new Jar();
    expect(await (await s.signInByCode(later, email)).json()).toMatchObject({
      twoFactorRedirect: true,
    });
  });
});

describe('a removal whose new session is refused', () => {
  it('tells the person once, and the emailed code signs in again', async () => {
    const { s, email, jar, userId, library } = await enrolled();
    vi.spyOn(library.internalAdapter, 'createSession').mockRejectedValueOnce(
      new APIError('FORBIDDEN', { code: 'policy_changed', message: 'refused' }),
    );
    expect((await s.send(jar, DISABLE, {})).status).toBe(403);
    vi.restoreAllMocks();
    expect(await stateOf(userId)).toEqual({ marked: false, confirmed: null });
    expect(s.notices).toEqual([{ email, notice: 'authenticator-removed', tenantId: null }]);
    const later = new Jar();
    expect((await s.signInByCode(later, email)).status).toBe(200);
    expect((await s.sessionOf(later))?.methods).toEqual(['email-code']);
  });

  it('tells the person although a new enrolment began meanwhile', async () => {
    const { s, email, jar, userId, library } = await enrolled();
    vi.spyOn(library.internalAdapter, 'createSession').mockImplementationOnce(async () => {
      await sql(
        `insert into auth.two_factor (id, secret, backup_codes, user_id, verified)
         values (gen_random_uuid(), 'x', 'x', $1::uuid, false)`,
        [userId],
      );
      throw new Error('lost');
    });
    expect(await status(s.send(jar, DISABLE, {}))).toBeGreaterThanOrEqual(400);
    expect(await stateOf(userId)).toEqual({ marked: false, confirmed: false });
    expect(s.notices).toEqual([{ email, notice: 'authenticator-removed', tenantId: null }]);
  });

  it('tells nobody who had no authenticator', async () => {
    const { s, jar, library } = await enrolling();
    vi.spyOn(library.internalAdapter, 'createSession').mockRejectedValueOnce(new Error('lost'));
    expect(await status(s.send(jar, DISABLE, {}))).toBeGreaterThanOrEqual(400);
    expect(s.notices).toEqual([]);
  });
});
