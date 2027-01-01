// The door's way to its table (`sites/door/table.ts`; TWS18S10, Q45.1806): `countDoor` and its
// key, a table that is slow, away or broken, and that nothing of a stranger reaches the table of
// the sign-in. In a database of this file, whose table and functions the cases hold up and break;
// the platform pool is the one of the product, with its 4 connections.
import { authDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil } from '@erp/db/testing';
import { build } from 'esbuild';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  psql,
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../../db/test/dated/scratch.ts';
import {
  countDoor,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  DoorUnavailable,
  openDoor,
  type SiteRef,
  ticketAnswer,
} from '../../../src/sites/door/index.ts';
import { countMarks } from '../../../src/sites/door/table.ts';
import {
  challenged,
  confirmed,
  env,
  KEY,
  lists,
  newPlace,
  newRule,
  newSite,
  proofOf,
  sending,
  ticketOf,
} from './support.ts';

const AUTH_SECRET = 'tests-only-secret-of-the-client-app-0123456789';
/** The client app: it has no `SITES_SIGNING_KEY` (D20). */
const clientApp = { AUTH_SECRET } as NodeJS.ProcessEnv;
const deps: DoorDeps = { env, ...lists };
const minute = { window: 60, max: 3 };

const scratch = scratchDatabases('erp_doortable_');
let db: ScratchDb;
let owner: ReturnType<ScratchDb['connect']>;
/** The door's own role: another one is not shown what its backends run. */
let watcher: typeof owner;
/** `door_count` as the migration made it. */
let original = '';
beforeAll(async () => {
  db = await scratch.createMigrated();
  for (const [name, value] of Object.entries(db.env)) vi.stubEnv(name, value);
  owner = db.connect('migrator');
  watcher = db.connect('client');
  const [row] = await owner`select pg_get_functiondef(
    'platform_api.door_count(text, int)'::regprocedure) as text`;
  original = String(row?.text);
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await owner.unsafe(original);
  await owner`truncate platform.door_marks`;
});

const marks = () => owner<{ key: string; count: number }[]>`
  select key, count from platform.door_marks order by key`;
/** Puts `line` in front of what `door_count` does. */
const spoil = (line: string) => {
  const spoiled = original.replace(/^begin$/m, `begin\n  ${line}`);
  expect(spoiled).not.toBe(original);
  return owner.unsafe(spoiled);
};
/** The backends that run or wait in `door_count` now. */
const running = async (): Promise<number> => {
  const [row] = await watcher`select count(*)::int as n from pg_stat_activity
    where datname = current_database() and state = 'active' and pid <> pg_backend_pid()
      and query like '%platform_api.door_count%'`;
  return Number(row?.n);
};
const caught = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    (value) => ({ passed: value }),
    (error) => error,
  );
/** Milliseconds `work` took, with what it answered. */
async function timed<T>(work: () => Promise<T>): Promise<[T, number]> {
  const from = performance.now();
  return [await work(), performance.now() - from];
}

describe('countDoor', () => {
  it('counts to the limit, then refuses with the seconds that are left', async () => {
    const key = `mail:${newId()}`;
    const seen = [];
    for (let i = 0; i < 5; i += 1) seen.push(await countDoor(key, minute, deps));
    expect(seen.slice(0, 3)).toEqual(
      [1, 2, 3].map((count) => ({ allowed: true, count, retryAfter: null })),
    );
    for (const [i, late] of seen.slice(3).entries()) {
      expect(late).toMatchObject({ allowed: false, count: 4 + i });
      expect(late.retryAfter).toBeGreaterThan(50);
      expect(late.retryAfter).toBeLessThanOrEqual(60);
    }
    expect(await countDoor(`mail:${newId()}`, minute, deps)).toMatchObject({ count: 1 });
  });

  it('counts 16 at once one by one', async () => {
    const key = `mail:${newId()}`;
    const all = await Promise.all(
      Array.from({ length: 16 }, () => countDoor(key, { window: 60, max: 4 }, deps)),
    );
    expect(all.filter(({ allowed }) => allowed)).toHaveLength(4);
    expect(all.map(({ count }) => count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1),
    );
  });

  it('stores nothing of a mail address, nor of the secret', async () => {
    const key = 'form-mail:ada.lovelace@example.test';
    await countDoor(key, minute, deps);
    const rows = await marks();
    expect(rows).toEqual([{ key: expect.stringMatching(/^[0-9a-f]{64}$/), count: 1 }]);
    const stored = rows[0]?.key ?? '';
    for (const part of [key, 'ada', 'lovelace', 'example', KEY, 'form-mail']) {
      for (const form of [part, Buffer.from(part).toString('hex')]) {
        expect(stored).not.toContain(form);
      }
    }
  });

  it('works in the client app without SITES_SIGNING_KEY, and counts for that app alone', async () => {
    const key = `pay:${newId()}`;
    expect(await countDoor(key, minute, { env: clientApp })).toMatchObject({ count: 1 });
    expect(await countDoor(key, minute, { env: clientApp })).toMatchObject({ count: 2 });
    // Another secret is another counter; the sites' own key goes before the app's.
    expect(await countDoor(key, minute, deps)).toMatchObject({ count: 1 });
    const both = { ...clientApp, ...env } as NodeJS.ProcessEnv;
    expect(await countDoor(key, minute, { env: both })).toMatchObject({ count: 2 });
    // One too short to sign with counts as none, as for the door itself.
    const short = { ...clientApp, SITES_SIGNING_KEY: 'short' } as NodeJS.ProcessEnv;
    expect(await countDoor(key, minute, { env: short })).toMatchObject({ count: 3 });
    // On a developer's machine the sign-in has a fixed secret, and so has this.
    for (const count of [1, 2]) {
      const local = { APP_ENV: 'development' } as unknown as NodeJS.ProcessEnv;
      expect(await countDoor(key, minute, { env: local })).toMatchObject({ count });
    }
    expect(await marks()).toHaveLength(3);
  });

  it('with neither secret is an error that names both variables, before the table is asked', async () => {
    for (const none of [
      {},
      { APP_ENV: 'production' },
      { SITES_SIGNING_KEY: 'short', AUTH_SECRET: ' ' },
    ]) {
      const error = await caught(
        countDoor('mail:x', minute, { env: none as unknown as NodeJS.ProcessEnv }),
      );
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(DoorUnavailable);
      expect(String(error)).toContain('SITES_SIGNING_KEY');
      expect(String(error)).toContain('AUTH_SECRET');
      // A key that is there but too short is not "not set": the message says how long it must be.
      expect(String(error)).toContain('32 characters');
    }
    expect(await marks()).toEqual([]);
  });

  it('refuses a key or a rule that cannot be meant', async () => {
    const bad: [string, { window: number; max: number }][] = [
      ['', minute],
      [' ', minute],
      [undefined as never, minute],
      ['k', { window: 0, max: 1 }],
      ['k', { window: 86_401, max: 1 }],
      ['k', { window: 60, max: 0 }],
      ['k', { window: 60, max: Number.NaN }],
    ];
    for (const [key, rule] of bad) {
      expect(
        await caught(countDoor(key, rule, deps)),
        `${key} ${JSON.stringify(rule)}`,
      ).toBeInstanceOf(TypeError);
    }
    expect(await marks()).toEqual([]);
  });
});

// Lane and site are counted in one statement (`door_count_all`; TWS18S13c).
describe('a sending that is let through', () => {
  const ticketFor = async (site: SiteRef, rule: DoorRule) => {
    const early = { ...deps, now: () => Date.now() - 5_000 };
    return confirmed(await openDoor(sending(site, { place: newPlace() }), site, rule, early));
  };

  it('is decided and counted as when each counter is asked by itself', async () => {
    const limits = { perAddress: { window: 600, max: 3 }, perSite: { window: 600, max: 7 } };
    for (const over of [
      { ...limits, addressTrust: 1, proofAfter: 2 },
      { ...limits, proofAfter: 2 },
      { ...limits, proofAfter: 0 },
      // Above what the table counts to: a limit that is never reached, and no error.
      { ...limits, perSite: { window: 600, max: 2 ** 40 }, proofAfter: 5 },
    ]) {
      const played = [];
      for (const how of [deps, { ...deps, count: countMarks(env) }]) {
        await owner`truncate platform.door_marks`;
        const [site, rule] = [newSite(), newRule(over)];
        const seen = [];
        // Three addresses and two networks of one /56, five times each: over every limit there is.
        for (let i = 0; i < 25; i += 1) {
          const ip = [
            '203.0.113.1',
            '203.0.113.2',
            '203.0.113.3',
            '2001:db8:1:1::1',
            '2001:db8:1:2::1',
          ][i % 5] as string;
          const ticket = await ticketFor(site, rule);
          const result = await openDoor(sending(site, { ticket, ip }), site, rule, how);
          seen.push(result.ok ? (result.suspect ? 'suspect' : 'trusted') : result.code);
        }
        const rows = await marks();
        played.push({ seen, counts: rows.map(({ count }) => count).sort((a, b) => a - b) });
      }
      expect(played[0]).toEqual(played[1]);
      expect(played[0]?.seen).toContain('suspect');
      expect(played[0]?.seen).toContain('too_many');
    }
  });

  it('by any rule the door takes is counted: what the table would refuse is a TypeError (TWS18-F12)', async () => {
    const site = newSite();
    const [first, ...above] = [
      2_147_483_647,
      2_147_483_648,
      1_999_999_999_999_999,
      2_000_000_000_000_000,
      Number.MAX_SAFE_INTEGER,
    ];
    const open = async (max: number | undefined, ip: string): Promise<string> => {
      const name = `t-${newId()}`;
      const ticket = await ticketFor(site, newRule({ name }));
      const rule = newRule({
        name,
        perAddress: { window: 600, max: max as number },
        perSite: { window: 600, max: Number.MAX_SAFE_INTEGER },
      });
      const result = await caught(openDoor(sending(site, { ticket, ip }), site, rule, deps));
      if (result instanceof Error) return result.name;
      return JSON.stringify(result).includes('"ok":true') ? 'through' : JSON.stringify(result);
    };
    // The networks of an IPv6 sender have the largest multiples of `perAddress.max`.
    for (const ip of ['203.0.113.1', '2001:db8:1:2::1']) {
      expect(await open(first, ip), ip).toBe('through');
      for (const max of above) expect(await open(max, ip), `${ip} ${max}`).toBe('TypeError');
    }
  });

  it('from one IPv6 line is counted at the site to half of its number and the part of the line (TWS18-F10)', async () => {
    const site = newSite();
    const rule = newRule({ perSite: { window: 600, max: 40 }, proofAfter: 0 });
    const early = { ...deps, now: () => Date.now() - 5_000 };
    let through = 0;
    for (let i = 0; i < 60; i += 1) {
      const asked = await openDoor(sending(site, { place: newPlace() }), site, rule, early);
      const over = { ticket: confirmed(asked), ip: `2001:db8:5:${Math.floor(i / 10)}::1` };
      if ((await openDoor(sending(site, over), site, rule, deps)).ok) through += 1;
    }
    // Nobody is refused. Six networks in two lanes of 10; the site to 21, then with the line, which
    // has a quarter of 40: its counter to 11, that of its /48 to 10, the site to 31 of 40.
    expect(through).toBe(60);
    const counts = (await marks()).map((row) => row.count).sort((a, b) => a - b);
    expect(counts).toEqual([...Array.from({ length: 13 }, () => 10), 11, 31]);
  });

  it('and cannot be counted at the site is DoorUnavailable, and its address is not counted either', async () => {
    const [site, rule] = [newSite(), newRule({ proofAfter: 0 })];
    const open = async (ip: string) =>
      openDoor(sending(site, { ticket: await ticketFor(site, rule), ip }), site, rule, deps);
    for (const ip of ['203.0.113.1', '203.0.113.2']) {
      expect(await open(ip)).toMatchObject({ ok: true, suspect: true });
    }
    // Two rows of each address, and the site's.
    const before = await marks();
    expect(before.map(({ count }) => count).sort()).toEqual([1, 1, 1, 1, 2]);
    await db.connect('migrator').begin(async (tx) => {
      await tx`select 1 from platform.door_marks where count = 2 for update`;
      expect(await caught(open('203.0.113.3'))).toBeInstanceOf(DoorUnavailable);
      await pollUntil(async () => (await running()) === 0, 1_000);
    });
    expect(await marks()).toEqual(before);
    expect(await open('203.0.113.3')).toMatchObject({ ok: true });
    expect((await marks()).map(({ count }) => count).sort()).toEqual([1, 1, 1, 1, 1, 1, 3]);
  }, 20_000);

  it('is not let through when the table answers too few counts', async () => {
    const [site, rule] = [newSite(), newRule({ proofAfter: 0 })];
    const [row] = await owner`select pg_get_functiondef(
      'platform_api.door_count_all(jsonb)'::regprocedure) as text`;
    const all = String(row?.text);
    try {
      for (const early of [
        'begin\n  return;',
        "begin\n  p_counters := jsonb_set(p_counters, '{1,2}', '0');",
      ]) {
        const spoiled = all.replace(/^begin$/m, early);
        expect(spoiled).not.toBe(all);
        await owner.unsafe(spoiled);
        const ticket = await ticketFor(site, rule);
        expect(
          await caught(openDoor(sending(site, { ticket }), site, rule, deps)),
          early,
        ).toBeInstanceOf(DoorUnavailable);
      }
    } finally {
      await owner.unsafe(all);
    }
  });
});

describe('the table slow or away', () => {
  const site = newSite();
  const ip = '203.0.113.77';
  const open = (rule: DoorRule = newRule(), from = ip): Promise<DoorResult> =>
    openDoor(sending(site, { ticket: ticketOf(site, rule, deps), ip: from }), site, rule, deps);
  /** `DoorUnavailable`, with nothing in it that names a sender, a host or a key. */
  const isUnavailable = (error: unknown): void => {
    expect(error).toBeInstanceOf(DoorUnavailable);
    expect(error).toMatchObject({ code: 'door_unavailable', name: 'DoorUnavailable' });
    const text = `${JSON.stringify(error)} ${String(error)} ${String((error as Error).cause)}`;
    for (const secret of [ip, site.host, site.tenantId, site.siteId, KEY, 'localhost', '5432']) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/[0-9a-f]{16}/);
  };
  const works = async () => expect(await open()).toMatchObject({ ok: true, suspect: false });
  /** Holds the whole table, so that `door_count` never answers, while `work` runs. */
  const held = async (work: () => Promise<void>): Promise<void> => {
    await db.connect('migrator').begin(async (tx) => {
      await tx`lock table platform.door_marks in access exclusive mode`;
      await work();
    });
  };

  it('that never answers is DoorUnavailable within 2 s, and the next sending works', async () => {
    await works();
    await held(async () => {
      for (const work of [() => open(), () => countDoor('mail:x', minute, deps)]) {
        const [error, ms] = await timed(() => caught(work()));
        isUnavailable(error);
        expect(ms).toBeGreaterThan(1_300);
        expect(ms).toBeLessThan(2_000);
      }
      // Nothing of the door waits in the database any more.
      await pollUntil(async () => (await running()) === 0, 1_000);
      // What needs no table goes on.
      const { versionId: version, pageKey: page, sectionId: section } = newPlace();
      const asked = `https://${site.host}/_s/ticket?${new URLSearchParams({ for: newRule().name, version, page, section })}`;
      expect(ticketAnswer(new Request(asked), site, deps).status).toBe(200);
      const first = sending(site, { place: newPlace() });
      expect(await openDoor(first, site, newRule(), deps)).toMatchObject({ code: 'confirm' });
      const foreign = sending(site, { headers: { origin: 'https://evil.test' } });
      expect(await openDoor(foreign, site, newRule(), deps)).toMatchObject({ code: 'refused' });
    });
    await works();
  }, 20_000);

  it('that answers after 5 s, or after half a second each time, has 1.5 s for all of a sending', async () => {
    await spoil('perform pg_sleep(5);');
    const [slow, ms] = await timed(() => caught(open()));
    isUnavailable(slow);
    expect(ms).toBeLessThan(2_000);
    await spoil('perform pg_sleep(0.5);');
    const [each, all] = await timed(() => caught(open()));
    isUnavailable(each);
    expect(all).toBeLessThan(2_000);
    await owner.unsafe(original);
    await works();
  }, 20_000);

  it('that notes a ticket too slowly is DoorUnavailable in the same 1.5 s, and the ticket still opens', async () => {
    const rule = newRule({ usedBy: 'door' });
    const ticket = ticketOf(site, rule, deps);
    const send = () => openDoor(sending(site, { ticket, ip }), site, rule, deps);
    const [row] = await owner`select pg_get_functiondef(
      'platform_api.door_use(uuid, timestamptz)'::regprocedure) as text`;
    const use = String(row?.text);
    try {
      await owner.unsafe(use.replace(/^begin$/m, 'begin\n  perform pg_sleep(5);'));
      // The counts before it have used a second of the time.
      await spoil('perform pg_sleep(0.17);');
      const [error, ms] = await timed(() => caught(send()));
      isUnavailable(error);
      expect(ms).toBeGreaterThan(1_300);
      expect(ms).toBeLessThan(2_000);
    } finally {
      await owner.unsafe(use);
      await owner.unsafe(original);
    }
    const id = async () => (await marks()).filter(({ key }) => /^[0-9a-f-]{36}$/.test(key)).length;
    expect(await id()).toBe(0);
    expect(await send()).toMatchObject({ ok: true });
    expect(await id()).toBe(1);
    expect(await send()).toMatchObject({ code: 'confirm', repeat: true });
  }, 20_000);

  it('that fails is DoorUnavailable at once and says nothing of the failure but its kind', async () => {
    await spoil(`raise exception 'no room for %', p_key using detail = p_key, errcode = '53100';`);
    const [error, ms] = await timed(() => caught(open()));
    isUnavailable(error);
    expect(String(error)).toContain('53100');
    expect(ms).toBeLessThan(1_000);
    // A lost right, and a function that answers no row.
    await owner.unsafe(original);
    await owner`revoke execute on function platform_api.door_count(text, int) from erp_client`;
    isUnavailable(await caught(open()));
    await owner`grant execute on function platform_api.door_count(text, int) to erp_client`;
    await spoil('return;');
    isUnavailable(await caught(open()));
    await owner.unsafe(original);
    await works();
  }, 20_000);

  it('that is away is DoorUnavailable at once, and every turn comes back', async () => {
    await works();
    const drop = () =>
      psql(`select pg_terminate_backend(pid) from pg_stat_activity
        where datname = '${db.name}' and usename = 'erp_client'`);
    // The connection is lost under two sendings that wait for the table.
    await held(async () => {
      const both = [open(), open(newRule(), '203.0.113.78')].map(caught);
      await pollUntil(async () => (await running()) === 2, 1_000);
      drop();
      const [errors, ms] = await timed(() => Promise.all(both));
      errors.forEach(isUnavailable);
      expect(ms).toBeLessThan(1_000);
    });
    // Then the database takes no connection at all, for more sendings than there are turns.
    psql(`alter database ${db.name} allow_connections false`);
    try {
      drop();
      for (let i = 0; i < 5; i += 1) {
        const [error, ms] = await timed(() => caught(open()));
        isUnavailable(error);
        expect(ms).toBeLessThan(2_000);
      }
    } finally {
      psql(`alter database ${db.name} allow_connections true`);
    }
    await pollUntil(async () => !((await caught(open())) instanceof DoorUnavailable), 5_000);
    const after = await Promise.all([1, 2, 3, 4].map(() => open()));
    expect(after.every((result) => result.ok)).toBe(true);
  }, 20_000);

  it('holds at most 2 connections while 200 sendings wait: hosts and the sign-in answer', async () => {
    const api = platformApi();
    await api.resolve_host('nobody.test');
    await held(async () => {
      const from = performance.now();
      const ends: number[] = [];
      const all = Array.from({ length: 200 }, (_, i) =>
        caught(open(newRule(), `10.0.0.${i}`)).then((error) => {
          ends.push(performance.now() - from);
          return error;
        }),
      );
      await pollUntil(async () => ends.length >= 98 && (await running()) === 2, 1_000);
      // 2 are running and 100 wait; the other 98 were told at once.
      expect(ends).toHaveLength(98);
      let most = 0;
      let asked = 0;
      while (performance.now() - from < 1_400) {
        most = Math.max(most, await running());
        const [host, ms] = await timed(() => api.resolve_host('nobody.test'));
        expect(host).toBeNull();
        expect(ms).toBeLessThan(1_000);
        const [rows, authMs] = await timed(() => authDb().query('select 1 as one'));
        expect(rows).toEqual([{ one: 1 }]);
        expect(authMs).toBeLessThan(1_000);
        asked += 1;
      }
      expect(asked).toBeGreaterThan(2);
      for (const error of await Promise.all(all)) isUnavailable(error);
      expect(Math.max(...ends)).toBeLessThan(2_000);
      // One wave after another: a cancelled statement counts until its connection is back.
      const waves = Promise.all(
        Array.from({ length: 12 }, async (_, i) => {
          await new Promise((go) => setTimeout(go, i * 60));
          return caught(open(newRule(), `10.0.1.${i}`));
        }),
      );
      let done = false;
      void waves.then(() => {
        done = true;
      });
      while (!done) most = Math.max(most, await running());
      expect(most).toBe(2);
      for (const error of await waves) isUnavailable(error);
    });
    await works();
    // Every turn was given back.
    const after = await Promise.all(
      Array.from({ length: 40 }, (_, i) => open(newRule(), `10.0.2.${i}`)),
    );
    expect(after.every((result) => result.ok)).toBe(true);
  }, 20_000);
});

describe('the table of the sign-in', () => {
  it('has not one row after a run through every path', async () => {
    const site = newSite({ host: 'www.paths.test' });
    const rule = newRule({
      addressTrust: 1,
      perAddress: { window: 600, max: 2 },
      perSite: { window: 600, max: 4 },
      proofAfter: 3,
    });
    const codes = new Set<string>();
    const open = async (over: Parameters<typeof sending>[1]) => {
      const result = await openDoor(sending(site, over), site, rule, deps);
      codes.add(result.ok ? (result.suspect ? 'suspect' : 'trusted') : result.code);
      return result;
    };
    const early = { ...deps, now: () => Date.now() - 5_000 };
    const plain = async () =>
      confirmed(await openDoor(sending(site, { place: newPlace() }), site, rule, early));
    for (const ip of ['203.0.113.1', '2001:db8:1:2::1', '2001:db8:1:3::1']) {
      await open({ ip, ticket: ticketOf(site, rule, deps) });
      const ticket = ticketOf(site, rule, deps);
      const proof = await proofOf(challenged(await open({ ip, ticket })));
      await open({ ip, ticket, proof });
      await open({ ip, ticket, proof });
      for (let i = 0; i < 3; i += 1) await open({ ip, ticket: await plain() });
    }
    await open({ place: newPlace() });
    await open({});
    await countDoor('mail:ada@example.test', minute, deps);
    expect([...codes].sort()).toEqual([
      'confirm',
      'proof_needed',
      'refused',
      'suspect',
      'too_many',
      'trusted',
    ]);
    expect((await marks()).length).toBeGreaterThan(15);
    const [auth] = await owner`select count(*)::int as n from auth.verification`;
    expect(auth).toEqual({ n: 0 });
  }, 20_000);

  it('and its library are not in the bundle of whoever uses the door', async () => {
    const result = await build({
      entryPoints: [new URL('../../../src/sites/door/index.ts', import.meta.url).pathname],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'node',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs);
    expect(inputs.some((file) => file.endsWith('sites/door/table.ts'))).toBe(true);
    expect(inputs.some((file) => file.includes('altcha-lib'))).toBe(true);
    const wrong = inputs.filter((file) => /better-auth|packages\/server\/src\/auth\//.test(file));
    expect(wrong).toEqual([]);
  }, 60_000);
});
