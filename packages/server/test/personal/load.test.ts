// `loadPersonal` and `loadOwn` (docs/design/part-47.md section 6; track TUP5S05) and the member
// `personal` of `config.resolved` (configuration.md §5.14). The parts are given as an argument, since
// those of the product are empty; each context is one the request path made, and what goes over the
// wire is asked of the real procedure.
import type { PersonalAnswer } from '@erp/api-contract';
import { appIds, type PersonalOwn, type ResolvedConfig } from '@erp/config';
import { ownRows, type PersonalUser, personalUser, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { accessFor } from '../../src/context.ts';
import type { RequestContext, TenantContext } from '../../src/middleware/context.ts';
import { forgetFields, type OwnField, removeField } from '../../src/personal/fields.ts';
import { type LoadPersonalOptions, loadOwn, loadPersonal } from '../../src/personal/load.ts';
import { personalCaller } from '../../src/personal/makers.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from '../../src/personal/parts.ts';
import {
  PERSONAL_FIELDS,
  PERSONAL_KEEP_VISIBLE,
  PERSONAL_LAYOUT,
  PERSONAL_MODULE,
  PERSONAL_OFF_FOR,
  PERSONAL_PAGES,
} from '../../src/personal/settings.ts';
import type { PersonalSwitch } from '../../src/personal/switch.ts';
import * as switchModule from '../../src/personal/switch.ts';
import { config as configProcedures, readOnlyView } from '../../src/procedures/config.ts';
import { moduleSettingsFor } from '../../src/settings-module/resolver.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { COMPANY, DEAL } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import { addField, dropOwn, member } from './own-support.ts';
import {
  ALL_ON,
  createPersonalWorld,
  mark,
  PARTS,
  type Person,
  type PersonalWorld,
  PREVIEWS,
  setPersonal,
} from './support.ts';

afterEach(() => usePersonalSwitch(null));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);

const CASE_MS = 60_000;
const HOUR = 3_600_000;
const EVERYTHING = { layout: true, fields: true, pages: true, share: 'users_and_teams' };
const EMPTY = { can: EVERYTHING, layouts: {}, keep: [], fields: [], pages: [] };
const ALL_MARKS = { layout: true, fields: true, pages: true };
const NO_MARKS = { layout: false, fields: false, pages: false };

let w: PersonalWorld;
/** A third member of the workspace, who never made anything: a role with less than the owner's. */
let viewer: Person;
beforeAll(async () => {
  w = await createPersonalWorld();
  const { userId, session } = w.a.members.viewer;
  viewer = { ...w.owner, userId, cookie: session.cookie };
}, 240_000);

const like = (ctx: TenantContext, more: object = {}): TenantContext => ({ ...ctx, ...more });
const without = (ctx: TenantContext, ...parts: readonly string[]): TenantContext =>
  like(ctx, {
    features: ctx.features.filter((key) => !parts.some((part) => key === `personal.${part}`)),
  });
const load = (ctx: TenantContext, options?: LoadPersonalOptions, config = ctx.config) =>
  loadPersonal(ctx, config, options);

/** `config.resolved` as its handler answers, before the contract copies the answer. */
const resolved = (ctx: RequestContext) =>
  (
    configProcedures.resolved as unknown as {
      '~orpc': {
        handler(input: { context: RequestContext }): Promise<{
          version: number;
          config: ResolvedConfig;
          personal?: PersonalAnswer;
        }>;
      };
    }
  )['~orpc'].handler({ context: ctx });
/** The same over HTTP. */
const answered = async (who: Person, headers?: Readonly<Record<string, string>>) => {
  const { status, data } = await w.call(who, 'config.resolved', undefined, headers);
  expect(status).toBe(200);
  return data as { version: number; config: ResolvedConfig; personal?: PersonalAnswer };
};

interface Asked {
  key: string;
  tx: unknown;
  who: PersonalUser;
  ctx: TenantContext;
  own: PersonalOwn;
}
/**
 * Parts that hold something of whoever is asked for, each thing named after its owner, and what
 * they were asked with. `share` can be loaded too, to show that it never is.
 */
function filled(): { parts: PersonalPartEntry[]; asked: Asked[] } {
  const asked: Asked[] = [];
  const typeId = newId();
  const entry = (
    key: PersonalPartEntry['key'],
    answer: (who: PersonalUser, own: PersonalOwn) => unknown,
    own?: PersonalPartEntry['own'],
  ): PersonalPartEntry => ({
    key,
    feature: `personal.${key}`,
    async load(tx, who, ctx, given) {
      asked.push({ key, tx, who, ctx, own: structuredClone(given) });
      return answer(who, given);
    },
    ...(own ? { own } : {}),
    forget: async () => ({ read: 0, deleted: 0 }),
  });
  const parts = [
    entry(
      'fields',
      ({ userId: id }) => [
        { id, typeId, label: `field of ${id}`, type: 'text', options: [], position: 1 },
      ],
      (loaded) => ({
        fields: (loaded as PersonalAnswer['fields']).map((f) => ({ id: f.id, typeId: f.typeId })),
      }),
    ),
    entry(
      'pages',
      ({ userId: id }) => [{ id, title: `page of ${id}`, position: 1 }],
      (loaded) => ({ pages: (loaded as PersonalAnswer['pages']).map(({ id }) => ({ id })) }),
    ),
    entry('layout', ({ userId }, own) => ({
      navigation: { root: { order: own.pages.map(({ id }) => id), hidden: [userId] } },
    })),
    entry('share', () => 'never asked'),
  ];
  return { parts, asked };
}
/** The parts of `filled`, with another answer of one of them. */
const spoiled = (key: PersonalPartEntry['key'], answer: () => Promise<unknown>) =>
  filled().parts.map((part) => (part.key === key ? { ...part, load: answer } : part));

/** Runs `run` while the parts of the product answer as `parts` do, then sets them back. */
async function asProduct(parts: readonly PersonalPartEntry[], run: () => Promise<void>) {
  const before = PERSONAL_PARTS.map((entry) => [entry, { ...entry }] as const);
  for (const [entry] of before) {
    const { load, own } = parts.find(({ key }) => key === entry.key) as PersonalPartEntry;
    Object.assign(entry, { load, own });
  }
  try {
    await run();
  } finally {
    for (const [entry, { load, own }] of before) Object.assign(entry, { load, own });
  }
}

/** The order in which own fields are answered: by the id of their type. */
const byType = (a: { typeId: string }, b: { typeId: string }) => (a.typeId < b.typeId ? -1 : 1);
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('config.resolved and what the user made of the app', () => {
  it('load: with the four features off nothing is read and the answer is the one of before', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    const off = without(await w.contextOf(w.owner), ...PARTS);
    let answer: object = {};
    expect(
      await countStatements(async () => {
        answer = await resolved(off);
      }),
    ).toBe(0);
    expect(Object.keys(answer)).toEqual(['version', 'config']);
    const { parts, asked } = filled();
    expect(await load(off, { parts })).toBeUndefined();
    expect(asked).toEqual([]);
    // The control: with the features on the same call reads and answers.
    expect(
      await countStatements(async () => {
        answer = await resolved(await w.contextOf(w.owner));
      }),
    ).toBeGreaterThan(0);
    expect(Object.keys(answer)).toEqual(['version', 'config', 'personal']);
  });

  it('load: a user without a row is told what they may do, and no part is asked', async () => {
    const { parts, asked } = filled();
    expect(await load(await w.contextOf(viewer), { parts })).toEqual(EMPTY);
    expect(asked).toEqual([]);
    expect((await answered(viewer)).personal).toEqual(EMPTY);
  });

  it('load: a row with one mark asks that part alone', async () => {
    const { userId } = w.owner;
    for (const only of ['fields', 'pages', 'layout'] as const) {
      await mark(w.a.db, userId, { ...NO_MARKS, [only]: true });
      const { parts, asked } = filled();
      const answer = await load(await w.contextOf(w.owner), { parts });
      expect(asked.map(({ key }) => key)).toEqual([only]);
      expect(answer?.fields.length, only).toBe(only === 'fields' ? 1 : 0);
      expect(answer?.pages.length, only).toBe(only === 'pages' ? 1 : 0);
      expect(Object.keys(answer?.layouts ?? {}).length, only).toBe(only === 'layout' ? 1 : 0);
    }
    await mark(w.a.db, userId, NO_MARKS);
    const { parts, asked } = filled();
    expect(await load(await w.contextOf(w.owner), { parts })).toEqual(EMPTY);
    expect(asked).toEqual([]);
  });

  it('load: fields, then pages, then the layout with what is the user’s own, in one transaction', async () => {
    const { userId } = w.owner;
    await mark(w.a.db, userId, ALL_MARKS);
    const { parts, asked } = filled();
    const ctx = await w.contextOf(w.owner);
    // The order of the list does not matter: what the layout is given is whole.
    const answer = await load(ctx, { parts: [...parts].reverse() });
    expect(asked.map(({ key }) => key)).toEqual(['fields', 'pages', 'layout']);
    const [field] = answer?.fields ?? [];
    const own = { fields: [{ id: userId, typeId: field?.typeId }], pages: [{ id: userId }] };
    expect(asked[0]?.own).toEqual({ fields: [], pages: [] });
    expect(asked[2]?.own).toEqual(own);
    expect(new Set(asked.map(({ tx }) => tx)).size).toBe(1);
    for (const { who, ctx: given } of asked) {
      expect({ ...who }).toEqual({ tenantId: w.owner.tenantId, userId });
      // The request's own context, whose reads go into the transaction that is open already.
      const { db, ...rest } = given;
      const { db: whole, ...request } = ctx;
      expect(db.tenantId).toBe(whole.tenantId);
      expect(Object.keys(rest)).toEqual(Object.keys(request));
      for (const [key, value] of Object.entries(request)) {
        expect(rest[key as keyof typeof rest], key).toBe(value);
      }
    }
    expect(answer).toEqual({
      ...{ can: EVERYTHING, keep: [], fields: [field] },
      pages: [{ id: userId, title: `page of ${userId}`, position: 1 }],
      layouts: { navigation: { root: { order: [userId], hidden: [userId] } } },
    });
    expect(PERSONAL_PARTS.map(({ key, feature }) => [key, feature])).toEqual(
      ['fields', 'pages', 'layout', 'share'].map((key) => [key, `personal.${key}`]),
    );
  });

  it('load: a marked part that is off for the workspace or by its feature is not asked, and is not the user’s own', async () => {
    const { db } = w.a;
    await mark(db, w.owner.userId, ALL_MARKS);
    const loaded = async (...off: string[]) => {
      const { parts, asked } = filled();
      const answer = await load(without(await w.contextOf(w.owner), ...off), { parts });
      return { answer, keys: asked.map(({ key }) => key), own: asked.at(-1)?.own };
    };
    for (const [part, key] of [
      ['fields', PERSONAL_FIELDS],
      ['pages', PERSONAL_PAGES],
      ['layout', PERSONAL_LAYOUT],
    ] as const) {
      const rest = ['fields', 'pages', 'layout'].filter((k) => k !== part);
      const byFeature = await loaded(part);
      await setPersonal(db, key, false);
      const bySetting = await loaded().finally(() => setPersonal(db, key, true));
      for (const { answer, keys, own } of [byFeature, bySetting]) {
        expect(keys, part).toEqual(rest);
        expect(answer?.can, part).toEqual({ ...EVERYTHING, [part]: false });
        if (part !== 'layout') expect(own?.[part], part).toEqual([]);
      }
    }
  });

  it('load: no preview of the builder carries it, and none reads anything for it', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    for (const [name, headers] of Object.entries(PREVIEWS)) {
      const ctx = await w.contextOf(w.owner, headers);
      const { parts, asked } = filled();
      expect(await countStatements(async () => void (await load(ctx, { parts }))), name).toBe(0);
      expect(await load(ctx, { parts }), name).toBeUndefined();
      expect(asked, name).toEqual([]);
      expect('personal' in (await answered(w.owner, headers)), name).toBe(false);
    }
    expect('personal' in (await answered(w.owner))).toBe(true);
  });

  it('load: a visitor of the portal and an API key are answered without it', async () => {
    const error = quiet();
    const ctx = await w.contextOf(w.owner);
    const report = vi.fn();
    for (const more of [{ portalUser: { id: newId() } }, { apiKey: { id: newId() } }]) {
      const { parts, asked } = filled();
      expect(await load(like(ctx, more), { parts, report })).toBeUndefined();
      expect(asked).toEqual([]);
    }
    expect([...error.mock.calls, ...report.mock.calls]).toEqual([]);
  });

  it('load: a member in off_for is answered without it, a colleague with it', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    try {
      await setPersonal(w.a.db, PERSONAL_OFF_FOR, [w.owner.userId]);
      const { parts, asked } = filled();
      expect(await load(await w.contextOf(w.owner), { parts })).toBeUndefined();
      expect(asked).toEqual([]);
      expect('personal' in (await answered(w.owner))).toBe(false);
      expect((await answered(w.colleague)).personal?.can).toEqual(EVERYTHING);
    } finally {
      await setPersonal(w.a.db, PERSONAL_OFF_FOR, []);
    }
    expect((await answered(w.owner)).personal?.can).toEqual(EVERYTHING);
  });

  it('load: the stop for all takes one part out, or all of it', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    usePersonalSwitch({ ...ALL_ON, fields: false });
    const { parts, asked } = filled();
    const answer = await load(await w.contextOf(w.owner), { parts });
    expect(answer?.can).toEqual({ ...EVERYTHING, fields: false });
    expect(asked.map(({ key }) => key)).toEqual(['pages', 'layout']);
    usePersonalSwitch({ layout: false, fields: false, pages: false, share: false });
    expect(await load(await w.contextOf(w.owner), { parts })).toBeUndefined();
    expect(asked.length).toBe(2);
    expect('personal' in (await answered(w.owner))).toBe(false);
  });

  it('load: a part that throws answers the app without it, and is told by the error’s name alone, once in ten minutes', async () => {
    const { userId, tenantId } = w.owner;
    await mark(w.a.db, userId, ALL_MARKS);
    const error = quiet();
    const report = vi.fn();
    const secret = `the value 4711 of ${userId}`;
    const cause = Object.assign(new RangeError(secret), { detail: secret });
    const ctx = await w.contextOf(w.owner);
    const fail = () => load(ctx, { parts: spoiled('pages', () => Promise.reject(cause)), report });
    // The throttle is one for the process: a time no other test of it reports at.
    const start = Date.now() + 10 * HOUR;
    vi.setSystemTime(start);
    expect(await fail()).toBeUndefined();
    const line = [
      'personal.load_failed',
      { tenantId, requestId: ctx.requestId, error: 'RangeError' },
    ];
    expect(error.mock.calls).toEqual([line]);
    expect(report).toHaveBeenCalledTimes(1);
    const [given, info] = report.mock.calls[0] as [Error & { detail?: unknown }, unknown];
    expect(info).toEqual({ requestId: ctx.requestId });
    expect(given).not.toBe(cause);
    expect([given.name, given.message]).toEqual(['RangeError', 'personal: load failed']);
    expect([given.cause, given.detail]).toEqual([undefined, undefined]);
    expect(given.stack).toContain('load.test.ts');
    expect(given.stack).not.toContain('4711');
    // A second failure is logged and not reported again until the time is over.
    vi.setSystemTime(start + 60_000);
    expect(await fail()).toBeUndefined();
    expect(error.mock.calls).toEqual([line, line]);
    expect(report).toHaveBeenCalledTimes(1);
    vi.setSystemTime(start + 11 * 60_000);
    await fail();
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('load: a part that answers another form than the contract’s is a failure too, whose value is not told', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    const error = quiet();
    const report = vi.fn();
    vi.setSystemTime(Date.now() + 20 * HOUR);
    const parts = spoiled('fields', async () => [{ id: '4711' }]);
    expect(await load(await w.contextOf(w.owner), { parts, report })).toBeUndefined();
    expect(error.mock.calls.map(([event]) => event)).toEqual(['personal.load_failed']);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls.map(([told]) => (told as Error).message)).toEqual([
      'personal: load failed',
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toContain('4711');
  });

  it('load: the app opens when the row or the settings cannot be read', async () => {
    const error = quiet();
    const ctx = await w.contextOf(w.owner);
    const lost = new Error('the connection was lost');
    // The first statement is the settings', the second the row's; and no transaction at all.
    for (const [good, event] of [
      [-1, 'personal.reader_failed'],
      [0, 'personal.reader_failed'],
      [1, 'personal.load_failed'],
    ] as const) {
      let reads = 0;
      const db: TenantDb = {
        tenantId: ctx.db.tenantId,
        read: (fn) =>
          good < 0
            ? Promise.reject(lost)
            : ctx.db.read((tx) =>
                fn({
                  ...tx,
                  query: (text, params) =>
                    reads++ < good ? tx.query(text, params) : Promise.reject(lost),
                }),
              ),
      };
      const answer = await resolved(like(ctx, { db }));
      expect(Object.keys(answer), event).toEqual(['version', 'config']);
      expect(answer.config).toBe(ctx.config);
      expect(error.mock.calls.map(([name]) => name)).toEqual([event]);
      expect(reads).toBe(good + 1);
      error.mockClear();
    }
  });

  it('load: the settings and the row are read in one transaction, which ends with the call', async () => {
    const ctx = await w.contextOf(w.owner);
    await mark(w.a.db, w.owner.userId, NO_MARKS);
    /** How many transactions of the tenant `run` opened, and how many are still open after it. */
    const transactions = async (run: (db: TenantDb) => Promise<unknown>) => {
      let [opened, open] = [0, 0];
      await run({
        ...ctx.db,
        async read(fn) {
          opened += 1;
          open += 1;
          return ctx.db.read(fn).finally(() => {
            open -= 1;
          });
        },
      });
      return { opened, open };
    };
    const once = { opened: 1, open: 0 };
    expect(await transactions((db) => load(like(ctx, { db })))).toEqual(once);
    // A part reads in it too; and it ends when one throws or when nobody is to be answered.
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    const { parts, asked } = filled();
    expect(await transactions((db) => load(like(ctx, { db }), { parts }))).toEqual(once);
    expect(asked).toHaveLength(3);
    quiet();
    const broken = spoiled('pages', () => Promise.reject(new Error('no')));
    const report = vi.fn();
    expect(await transactions((db) => load(like(ctx, { db }), { parts: broken, report }))).toEqual(
      once,
    );
    await setPersonal(w.a.db, PERSONAL_OFF_FOR, [w.owner.userId]);
    try {
      expect(await transactions((db) => load(like(ctx, { db })))).toEqual(once);
    } finally {
      await setPersonal(w.a.db, PERSONAL_OFF_FOR, []);
    }
    const off = without(ctx, ...PARTS);
    expect(await transactions((db) => load(like(off, { db })))).toEqual({ opened: 0, open: 0 });
  });

  it('load: a part that asks the settings, or reads, waits for no second connection', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    const ctx = await w.contextOf(w.owner);
    let opened = 0;
    const db: TenantDb = {
      ...ctx.db,
      read(fn) {
        opened += 1;
        return ctx.db.read(fn);
      },
    };
    const told: unknown[] = [];
    const parts = spoiled('fields', async () => []).map((part) => ({
      ...part,
      async load(_tx: unknown, _who: PersonalUser, given: TenantContext) {
        const before = await countStatements(async () => {
          told.push(await moduleSettingsFor(given).value(PERSONAL_MODULE, PERSONAL_FIELDS));
        });
        const [row] = await given.db.read((tx) => tx.query<{ n: number }>('select 1 as n'));
        told.push(before, row?.n);
        return part.key === 'layout' ? {} : [];
      },
    }));
    expect(await load(like(ctx, { db }), { parts })).toEqual(EMPTY);
    // On, from memory without a statement, and the part's own reading; for each of the three.
    expect(told).toEqual([true, 0, 1, true, 0, 1, true, 0, 1]);
    expect(opened).toBe(1);
  });

  it('load: while the stop is being read no connection of the workspace is held', async () => {
    const ctx = await w.contextOf(w.owner);
    let answer = (_: PersonalSwitch) => {};
    const slow = new Promise<PersonalSwitch>((resolve) => {
      answer = resolve;
    });
    const asked = vi.spyOn(switchModule, 'personalSwitch').mockReturnValue(slow);
    const read = vi.fn(ctx.db.read);
    const loading = load(like(ctx, { db: { ...ctx.db, read } }));
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    // Time enough for a transaction that would not wait.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(read).not.toHaveBeenCalled();
    answer(ALL_ON);
    expect((await loading)?.can).toEqual(EVERYTHING);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('load: the configuration is the very object of before, also in the read-only stage', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    const ctx = await w.contextOf(w.owner);
    const before = JSON.stringify(ctx.config);
    const answer = await resolved(ctx);
    expect(answer.personal?.can).toEqual(EVERYTHING);
    expect(answer.config).toBe(ctx.config);
    expect(answer.version).toBe(ctx.configVersion);
    const { runtime } = ctx;
    const restricted = like(ctx, {
      runtime: { ...runtime, billing: { ...runtime.billing, stage: 'restricted' } },
    });
    const readOnly = await resolved(restricted);
    expect(readOnly.personal).toEqual(answer.personal);
    // The view of that stage is made for each answer: its parts are the very ones of before.
    expect(readOnly.config.pages).toBe(ctx.config.pages);
    expect(readOnly.config.navigation).toBe(ctx.config.navigation);
    expect(readOnly.config).toEqual(readOnlyView(ctx.config));
    expect(Object.keys(readOnly.config)).toEqual(Object.keys(ctx.config));
    expect(JSON.stringify(ctx.config)).toBe(before);
  });

  it('load: two of one role, one after the other: nothing of the first reaches the second', async () => {
    const { owner, colleague } = w;
    const { db } = w.a;
    await mark(db, owner.userId, ALL_MARKS);
    const { parts } = filled();
    const [first, second] = [await w.contextOf(owner), await w.contextOf(colleague)];
    // One kept configuration for the role: it must carry nothing of either.
    expect(second.config).toBe(first.config);
    const theirs = await load(first, { parts });
    expect(JSON.stringify(theirs)).toContain(`page of ${owner.userId}`);
    // The colleague without a row, then with one of their own.
    const none = await load(second, { parts });
    expect(none).toEqual(EMPTY);
    await mark(db, colleague.userId, ALL_MARKS);
    try {
      const own = await load(await w.contextOf(colleague), { parts });
      expect(own?.pages.map(({ id }) => id)).toEqual([colleague.userId]);
      expect(own?.fields.map(({ id }) => id)).toEqual([colleague.userId]);
      expect(JSON.stringify(own)).not.toContain(owner.userId);
    } finally {
      await mark(db, colleague.userId, NO_MARKS);
    }
    const [a, b] = [await answered(owner), await answered(colleague)];
    expect(b.config).toEqual(a.config);
    expect(JSON.stringify([a.config, first.config])).not.toContain('personal');
    expect(JSON.stringify(b)).not.toContain(owner.userId);
  });

  it('load: over HTTP the parts of the product answer, and each of two of one role gets their own', async () => {
    const { owner, colleague } = w;
    const both = [owner, colleague];
    for (const { userId } of both) await mark(w.a.db, userId, ALL_MARKS);
    try {
      await asProduct(filled().parts, async () => {
        // The first is asked again after the second: neither answer is kept for the other.
        for (const [me, other] of [both, [...both].reverse(), both] as [Person, Person][]) {
          const answer = await answered(me);
          expect(answer.personal?.pages.map(({ id }) => id)).toEqual([me.userId]);
          expect(answer.personal?.fields.map(({ id }) => id)).toEqual([me.userId]);
          expect(answer.personal?.layouts).toEqual({
            navigation: { root: { order: [me.userId], hidden: [me.userId] } },
          });
          expect(JSON.stringify(answer)).not.toContain(other.userId);
        }
        const ctx = await w.contextOf(owner);
        const who = await personalCaller(ctx, 'change', 'layout');
        const own = await ctx.db.read((tx) => loadOwn(tx, who, ctx));
        expect(own.pages).toEqual([{ id: owner.userId }]);
      });
    } finally {
      await mark(w.a.db, colleague.userId, NO_MARKS);
    }
  });

  it('load: a failure reaches the error reporting of the product without its text', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    quiet();
    const ctx = await w.contextOf(w.owner);
    const sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
    vi.stubEnv('SENTRY_DSN', 'https://key@errors.example.test/7');
    vi.setSystemTime(Date.now() + 30 * HOUR);
    try {
      const parts = spoiled('pages', () => Promise.reject(new RangeError('the value 4711')));
      await asProduct(parts, async () => {
        expect(Object.keys(await resolved(ctx))).toEqual(['version', 'config']);
      });
      expect(sent).toHaveBeenCalledTimes(1);
      const body = String(sent.mock.calls[0]?.[1]?.body);
      for (const text of ['RangeError', 'personal: load failed', ctx.requestId]) {
        expect(body).toContain(text);
      }
      expect(body).not.toContain('4711');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it(
    'load: what nobody may hide is told only as far as it stands in this user’s app',
    async () => {
      const { db } = w.a;
      const [admin, less] = [await w.contextOf(w.owner), await w.contextOf(viewer)];
      const item = admin.config.navigation[0]?.id as string;
      const root = less.config.pages[0]?.root;
      const nested = (root?.children?.[0] ?? Object.values(root?.slots ?? {})[0]?.[0])?.id;
      expect([item, nested]).toEqual([expect.any(String), expect.any(String)]);
      const [elsewhere, page] = [newId(), less.config.pages[0]?.id as string];
      const listed = [elsewhere, (nested as string).toUpperCase(), page, item];
      await setPersonal(db, PERSONAL_KEEP_VISIBLE, listed);
      try {
        const ctx = await w.contextOf(viewer);
        expect([appIds(ctx.config).has(item), appIds(ctx.config).has(nested as string)]).toEqual([
          true,
          true,
        ]);
        expect((await load(ctx))?.keep).toEqual([nested, item]);
        expect((await answered(viewer)).personal?.keep).toEqual([nested, item]);
        // Another user's app, without the item: its id is not told.
        const cut = { ...ctx.config, navigation: [] };
        expect((await load(ctx, {}, cut))?.keep).toEqual([nested]);
        const empty = { ...ctx.config, navigation: [], pages: [] };
        expect((await load(ctx, {}, empty))?.keep).toEqual([]);
      } finally {
        await setPersonal(db, PERSONAL_KEEP_VISIBLE, []);
      }
    },
    CASE_MS,
  );

  it('load: a support session is answered what the member is, and may do what the member may', async () => {
    await mark(w.a.db, w.owner.userId, ALL_MARKS);
    const { parts, asked } = filled();
    const ctx = await w.contextOf(w.support);
    const staffId = ctx.actor.staffId as string;
    expect(staffId).toEqual(expect.any(String));
    const theirs = await load(await w.contextOf(w.owner), { parts });
    const answer = await load(ctx, { parts });
    expect(answer).toEqual(theirs);
    expect(answer?.can).toEqual(EVERYTHING);
    expect(JSON.stringify([answer, asked.map(({ who }) => who)])).not.toContain(staffId);
    expect((await answered(w.support)).personal).toEqual((await answered(w.owner)).personal);
  });

  it('load: the row of somebody the sweep took for gone is read like any other', async () => {
    const { userId } = w.owner;
    await mark(w.a.db, userId, ALL_MARKS);
    const own = ownRows('personal_users', personalUser(w.owner.tenantId, userId));
    const gone = (since: string | null) =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.owner.tenantId]);
        const rows = await c.query(
          `update tenant.personal_users set gone_since = $3::timestamptz
            where ${own.text} returning user_id`,
          [...own.params, since],
        );
        await c.query('commit');
        expect(rows).toEqual([{ user_id: userId }]);
      });
    await gone('2026-01-01T00:00:00Z');
    try {
      const { parts, asked } = filled();
      expect((await load(await w.contextOf(w.owner), { parts }))?.pages.length).toBe(1);
      expect(asked.length).toBe(3);
    } finally {
      await gone(null);
    }
  });
});

describe('the part fields', () => {
  const partOf = PERSONAL_PARTS.find(({ key }) => key === 'fields') as Required<PersonalPartEntry>;
  const desk = () => member({ tenantId: w.a.tenantId, db: w.a.db }, w.owner.userId);
  const three = async () => {
    await dropOwn(desk());
    const [deal, removed, company, gone] = [
      await addField(desk(), {
        ...{ typeId: DEAL, label: 'Urgent', type: 'choice', options: [{ label: 'Now' }] },
      }),
      await addField(desk(), { typeId: DEAL }),
      await addField(desk(), { typeId: COMPANY }),
      await addField(desk(), { typeId: newId() }),
    ];
    await removeField(w.a.db, desk().actor, desk().who, removed);
    return { deal, company, gone };
  };

  it('load: the own fields in use of the types the user can read now, in the form of the contract', async () => {
    const { deal, company, gone } = await three();
    const ctx = await w.contextOf(w.owner);
    const shown = ({ removedAt: _, ...field }: OwnField) => field;
    const both = await load(ctx);
    expect(both?.fields).toEqual([shown(deal), shown(company)].sort(byType));
    expect(JSON.stringify(both)).not.toContain(gone.typeId);
    // Without the companies: a role that never had them is asked, not the list of before.
    const { [COMPANY]: _, ...types } = ctx.policy.types;
    const { store } = await accessFor({
      ...{ tenantId: ctx.tenant.id, user: { id: viewer.userId }, features: ctx.features },
      ...{ db: ctx.db, actor: ctx.actor },
    });
    const narrow = {
      ...store,
      allows: async (typeId: string, action: string) =>
        typeId in types && (await store.allows(typeId, action)),
    };
    expect((await load(like(ctx, { store: narrow })))?.fields).toEqual([shown(deal)]);
  });

  it('load: one statement for the fields and none for the question which types can be read', async () => {
    const { deal, company } = await three();
    const ctx = await w.contextOf(w.owner);
    const who = await personalCaller(ctx, 'read', 'fields');
    const own = { fields: [], pages: [] };
    let loaded: unknown;
    const asked = await ctx.db.read(async (tx) => {
      const texts: string[] = [];
      const query: typeof tx.query = (text, params) => {
        texts.push(text);
        return tx.query(text, params);
      };
      // Every statement of the process, so also one that goes past `tx`.
      const sent = await countStatements(async () => {
        loaded = await partOf.load({ ...tx, query }, who, ctx, own);
      });
      return { texts: texts.length, sent };
    });
    expect(asked).toEqual({ texts: 1, sent: 1 });
    expect((loaded as unknown[]).length).toBe(2);
    const ids = [deal, company].sort(byType).map(({ id, typeId }) => ({ id, typeId }));
    expect(partOf.own(loaded)).toEqual({ fields: ids });
    // What a change of the layout is given is the same.
    expect(await ctx.db.read((tx) => loadOwn(tx, who, ctx))).toEqual({ fields: ids, pages: [] });
  });

  it('load: an error of the question is no "cannot read", and forgetting takes the fields', async () => {
    await three();
    const ctx = await w.contextOf(w.owner);
    const failing = { ...ctx.store, allows: () => Promise.reject(new Error('away')) };
    quiet();
    expect(await load(like(ctx, { store: failing }), { report: () => {} })).toBeUndefined();
    expect(partOf.forget).toBe(forgetFields);
    expect((await load(ctx))?.fields).toHaveLength(2);
    await dropOwn(desk());
    expect((await load(ctx))?.fields).toEqual([]);
  });
});

describe('loadOwn', () => {
  it('load: a change of the layout is given the same as the loader gives the part', async () => {
    const { db } = w.a;
    await mark(db, w.owner.userId, ALL_MARKS);
    const { parts, asked } = filled();
    const ctx = await w.contextOf(w.owner);
    await load(ctx, { parts });
    const given = asked.at(-1)?.own;
    expect(given?.fields.length).toBe(1);
    const who = await personalCaller(ctx, 'change', 'layout');
    const ownOf = (context: TenantContext, user = who) =>
      context.db.read((tx) => loadOwn(tx, user, context, parts));
    expect(await ownOf(ctx)).toEqual(given);
    // The layout itself is not asked, and what is off is not the user's own.
    expect(asked.map(({ key }) => key)).toEqual(['fields', 'pages', 'layout', 'fields', 'pages']);
    expect(await ownOf(without(ctx, 'fields'))).toEqual({ fields: [], pages: given?.pages });
    // Somebody without a row has nothing of their own.
    const other = await w.contextOf(viewer);
    expect(await ownOf(other, await personalCaller(other, 'change', 'layout'))).toEqual({
      fields: [],
      pages: [],
    });
  });
});
