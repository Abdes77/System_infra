// The attacks on own pages as a whole (track TUP3S07; docs/design/part-47.md section 9, rows 1, 2,
// 13 and 16): what no single part of `personal.pages` can show. The rest stands where it was built:
// who gets whose page in rows/tup3.ts with matrix.test.ts, what is stored in pages.test.ts, what is
// opened in pages-open.test.ts, the locks one by one in pages-part.test.ts. Every case makes its own
// pages first and goes over HTTP where a person could.
import { format } from 'node:util';
import type { PersonalAnswer } from '@erp/api-contract';
import type { ScreenDoc } from '@erp/api-contract/screen';
import { type BlockNode, PERSONAL_LIMITS } from '@erp/config';
import { type Actor, AUDIT_LOG_SOURCE, OUTBOX_SOURCE, personalUser } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { resetJobs } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { horizonPast } from '../../../records/test/rollup/support.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { createOwnPage, updateOwnPage } from '../../src/personal/pages.ts';
import { PERSONAL_OFF_FOR, PERSONAL_PAGES } from '../../src/personal/settings.ts';
import { type TestApp, testApp, usePersonalSwitch } from '../../src/testing.ts';
import { rowsOf } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { AMOUNT, COMPANY, DEAL, NAME, PROBABILITY } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import { whileHeld } from './held.ts';
import {
  ALL_ON,
  createPersonalWorld,
  type Person,
  type PersonalWorld,
  setPersonal,
  type WireAnswer,
} from './support.ts';
import { dropQueue, NOW, openQueue, runSweep } from './sweep-support.ts';

const CASE_MS = 120_000;
const DAY = 86_400_000;
const TITLE = 'own page SENTINEL-T';
const TEXT = 'SENTINEL-X on the page';

let w: PersonalWorld;
/** A member who sees no amount of a deal and no company, and one with rights of their own. */
let limited: Person;
let sales: Person;
beforeAll(async () => {
  w = await createPersonalWorld(['audit.log', 'changes.feed']);
  const person = (role: 'limited' | 'sales'): Person => {
    const { userId, session } = w.a.members[role];
    return { ...w.owner, userId, cookie: session.cookie };
  };
  [limited, sales] = [person('limited'), person('sales')];
  resetJobs();
  await openQueue();
}, 240_000);
afterEach(() => {
  usePersonalSwitch(null);
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);
afterAll(async () => {
  await dropQueue();
  resetJobs();
}, 30_000);

// ---------- pages ----------

const block = (type: string, settings: unknown, more: Partial<BlockNode> = {}): BlockNode => ({
  id: newId(),
  type,
  v: 1,
  settings: settings as BlockNode['settings'],
  ...more,
});
const text = (en = TEXT, more: Partial<BlockNode> = {}) => block('text', { text: { en } }, more);
const list = (more: Record<string, unknown> = {}) =>
  block('list', { typeId: DEAL, columns: [{ field: NAME }], ...more });
const count = (typeId: string, more: Record<string, unknown> = {}) =>
  block('figure', { typeId, measure: { fn: 'count' }, ...more });
const screenOf = (root: unknown) => ({ format: 1, title: '', root }) as ScreenDoc;

const userOf = (who: Person) => personalUser(who.tenantId, who.userId);
const actorOf = (who: Person): Actor => ({
  userId: who.userId,
  staffId: null,
  requestId: 'pages-attacks',
});
/** Keeps a page past the check, as `who`. */
const keep = (who: Person, screen: unknown = screenOf(text()), title = TITLE) =>
  createOwnPage(w.a.db, actorOf(who), userOf(who), newId(), { title, screen: screen as ScreenDoc });
/** The member with `amount` new pages and nothing else; their ids in the order of the menu. */
async function start(who: Person, amount: number): Promise<string[]> {
  await forgetPersonal(who.tenantId, who.userId);
  const ids: string[] = [];
  for (let i = 0; i < amount; i++) ids.push(await keep(who));
  return ids;
}

// ---------- calls ----------

interface Listed {
  id: string;
  title: string;
  position: number;
  version: number;
}
const create = (who: Person, input: Record<string, unknown> = {}) =>
  w.call(who, 'personal.pages.create', {
    title: TITLE,
    root: text(),
    commandId: newId(),
    ...input,
  });
const update = (who: Person, input: Record<string, unknown>) =>
  w.call(who, 'personal.pages.update', { expectedVersion: 1, ...input });
const remove = (who: Person, id: string) => w.call(who, 'personal.pages.remove', { id });
const get = (who: Person, id: string) => w.call(who, 'personal.pages.get', { id });
/** An app that reads what a workspace has anew, and tells `report` what it would report. */
const freshApp = (report: (error: unknown) => void = () => {}): TestApp =>
  testApp({ roles: createRoleCache({ ttlMs: 0 }), reportError: report });
/** A call whose body is sent as it stands: what `JSON.stringify` of an object cannot write. */
async function raw(who: Person, procedure: string, body: string): Promise<WireAnswer> {
  const res = await freshApp().fetch(
    new Request(`https://${who.host}/api/rpc/${procedure.replaceAll('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${who.host}`,
        'content-type': 'application/json',
        cookie: who.cookie,
      },
      body,
    }),
  );
  return { status: res.status, data: (JSON.parse(await res.text()) as { json?: unknown }).json };
}

const ok = <T>({ status, data }: WireAnswer): T => {
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const listed = async (who: Person) =>
  ok<{ pages: Listed[] }>(await w.call(who, 'personal.pages.list', {})).pages;
const startOf = async (who: Person, input?: unknown) =>
  ok<{ personal?: PersonalAnswer }>(await w.call(who, 'config.resolved', input));
const issuesOf = ({ status, data }: WireAnswer): { path: string; code: string }[] => {
  const { code, data: more } = data as { code: string; data?: { issues: never[] } };
  expect([status, code], JSON.stringify(data)).toEqual([422, 'VALIDATION']);
  return more?.issues ?? [];
};

// ---------- what is stored ----------

interface Row extends Listed {
  screen: ScreenDoc;
  command_id: string;
}
const stored = (who: Person) =>
  rowsOf<Row>(
    who.tenantId,
    `select id, title, position, version, screen, command_id from tenant.personal_pages
      where tenant_id = $1::uuid and user_id = $2::uuid order by position, id`,
    [who.tenantId, who.userId],
  );
/** The mark `has_pages`; null without a row of the user. */
async function marked(who: Person): Promise<boolean | null> {
  const [row] = await rowsOf<{ has_pages: boolean }>(
    who.tenantId,
    'select has_pages from tenant.personal_users where tenant_id = $1::uuid and user_id = $2::uuid',
    [who.tenantId, who.userId],
  );
  return row?.has_pages ?? null;
}
/** How many audit rows and events the changes of a member have left. */
async function traces(who: Person): Promise<{ audits: number; events: number }> {
  const [n] = await rowsOf<{ audits: number; events: number }>(
    who.tenantId,
    `select (select count(*)::int from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid
                and a.action = 'personal.changed' and a.object_id = $2) as audits,
            (select count(*)::int from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid
                and o.topic = 'personal.changed' and o.payload ->> 'userId' = $2) as events`,
    [who.tenantId, who.userId],
  );
  return n as { audits: number; events: number };
}
/** Everything that tells of a change of `who`. */
const stateOf = async (who: Person) => [await stored(who), await marked(who), await traces(who)];

// ---------- rows 1, 2 and 16: the pages of somebody else ----------

describe('somebody else', () => {
  it.each(['colleague', 'stranger'] as const)(
    'own pages attack 1, 2 and 16: to the %s my page is an id that never was, in all five, in capitals too and by the same statements',
    async (name) => {
      const { owner } = w;
      const other = w[name];
      const [mine] = (await start(owner, 2)) as [string];
      await forgetPersonal(other.tenantId, other.userId);
      const theirs = ok<{ pageId: string }>(await create(other, { title: 'theirs' })).pageId;
      const before = [await stateOf(owner), await stateOf(other)];
      // Else a call is one statement longer whenever the stop for all is read again.
      usePersonalSwitch(ALL_ON);

      const calls: [string, (id: string) => Record<string, unknown>][] = [
        ['personal.pages.get', (id) => ({ id })],
        ['personal.pages.remove', (id) => ({ id })],
        ['personal.pages.update', (id) => ({ id, title: 'taken', expectedVersion: 1 })],
        ['personal.pages.update', (id) => ({ id, position: 0, expectedVersion: 1 })],
        ['personal.pages.update', (id) => ({ id, root: 'x', title: '', expectedVersion: 9 })],
      ];
      for (const [procedure, input] of calls) {
        /** The answer, and the fewest statements of three calls: what a process reads now and then
         *  for everybody is counted too when it falls into one. */
        const asked = async (id: string) => {
          let answer: WireAnswer | undefined;
          const counts: number[] = [];
          for (let i = 0; i < 3; i++) {
            const counted = await countStatements(async () => {
              answer = await w.call(other, procedure, input(id));
            });
            counts.push(counted);
          }
          return { answer, statements: Math.min(...counts) };
        };
        const nobody = await asked(newId());
        expect(nobody.answer).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
        for (const id of [mine, mine.toUpperCase()]) {
          expect(await asked(id), procedure).toEqual(nobody);
        }
      }
      expect([await stateOf(owner), await stateOf(other)]).toEqual(before);

      // The two that take no id of a page: with the owner's command, and with their id beside it.
      const [{ command_id: commandId }] = (await stored(owner)) as [Row];
      const own = ok<{ pageId: string }>(await create(other, { title: 'theirs too', commandId }));
      const named = { id: mine, pageId: mine, userId: owner.userId, pages: [mine] };
      const answers = [
        await w.call(other, 'personal.pages.list', named),
        await w.call(other, 'personal.pages.list', { ...named, id: mine.toUpperCase() }),
      ];
      for (const answer of answers) {
        expect(ok<{ pages: Listed[] }>(answer).pages.map(({ id }) => id)).toEqual([
          theirs,
          own.pageId,
        ]);
      }
      expect(await stateOf(owner)).toEqual(before[0]);
      // The control: their owner is served, also by capitals.
      expect(ok<{ title: string }>(await get(owner, mine.toUpperCase())).title).toBe(TITLE);
      const place = { id: mine.toUpperCase(), position: 1 };
      expect(ok(await update(owner, place))).toEqual({ version: 2 });
      ok(await remove(owner, mine.toUpperCase()));
      expect((await stored(owner)).map(({ id }) => id)).not.toContain(mine);
    },
    CASE_MS,
  );

  it(
    'own pages attack 1: the start of the app of another workspace names none of my pages, whatever it is asked with',
    async () => {
      const { owner, colleague, stranger } = w;
      const [mine] = (await start(owner, 1)) as [string];
      for (const other of [stranger, colleague]) {
        await forgetPersonal(other.tenantId, other.userId);
        const [none, asked] = [
          await startOf(other),
          await startOf(other, { id: mine, pageId: mine, userId: owner.userId }),
        ];
        const theirs = ok<{ pageId: string }>(await create(other, { title: 'theirs' })).pageId;
        const after = await startOf(other, { pages: [{ id: mine }] });
        expect(none.personal?.pages).toEqual([]);
        expect(asked).toEqual(none);
        expect(after.personal?.pages.map(({ id }) => id)).toEqual([theirs]);
        expect(JSON.stringify([none, asked, after])).not.toMatch(new RegExp(`${mine}|SENTINEL`));
      }
      expect((await startOf(owner)).personal?.pages.map(({ id }) => id)).toEqual([mine]);
    },
    CASE_MS,
  );

  it(
    'own pages attack 3: an admin with every grant sees the same log, change feed and app before and after a colleague makes, changes and deletes pages',
    async () => {
      const { owner, colleague } = w;
      await start(owner, 0);
      await start(colleague, 0);
      // The other test files share the database: while an older transaction of theirs is open, the
      // feed holds a change back. Without the wait the colleague's own earlier change came late and
      // looked like news, and a change of the owner could be missed by the comparison.
      const settled = () => horizonPast(w.a.db);
      await settled();
      const { cursor } = ok<{ cursor: string }>(
        await w.call(colleague, 'changes.since', { cursor: null }),
      );
      const seen = async () => {
        const feed = ok<{ subjects: string[]; types: unknown[]; all: boolean; reset: boolean }>(
          await w.call(colleague, 'changes.since', { cursor }),
        );
        const { subjects, types, all, reset } = feed;
        return {
          log: ok(await w.call(colleague, 'audit.list', { limit: 50 })),
          byUser: ok(await w.call(colleague, 'audit.list', { actorUserId: owner.userId })),
          feed: { subjects, types, all, reset },
          app: await startOf(colleague),
          own: await listed(colleague),
          exact: await create(colleague, { title: '' }),
        };
      };
      const before = await seen();
      const id = ok<{ pageId: string }>(await create(owner)).pageId;
      await settled();
      expect(await seen()).toEqual(before);
      ok(await update(owner, { id, title: `${TITLE} again`, position: 0 }));
      ok(await remove(owner, id));
      await settled();
      expect(await seen()).toEqual(before);
      // The control: the owner's own feed tells it.
      const own = ok<{ subjects: string[] }>(await w.call(owner, 'changes.since', { cursor }));
      expect(own.subjects).toContain('personal');
    },
    // Three waits for the horizon, each at most `HORIZON_MS`, beside its own work.
    CASE_MS * 2,
  );
});

// ---------- what is put on a page ----------

/** Whether a value holds a member of its own called `__proto__`, at any depth. */
const holdsProto = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  (Object.hasOwn(value, '__proto__') || Object.values(value).some(holdsProto));

/**
 * Sends the tree `root`, given as JSON because `JSON.stringify` cannot write the deepest, in both
 * calls: it must be refused with neutral words, and nothing may be kept or logged.
 */
async function refused(who: Person, id: string, root: string): Promise<string[]> {
  const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  );
  const before = await stateOf(who);
  const codes: string[] = [];
  const bodies: [string, string][] = [
    ['personal.pages.create', `"title":"own page","commandId":"${newId()}"`],
    ['personal.pages.update', `"id":"${id}","expectedVersion":1`],
  ];
  for (const [procedure, rest] of bodies) {
    const answer = await raw(who, procedure, `{"json":{${rest},"root":${root}}}`);
    const issues = issuesOf(answer);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(answer)).not.toMatch(/SENTINEL|__proto__/);
    codes.push(...issues.map(({ code }) => code));
  }
  expect(await stateOf(who)).toEqual(before);
  for (const spy of logged) {
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  }
  return [...new Set(codes)];
}

describe('a crafted page', () => {
  it(
    'own pages attack 2: ids in capitals on a page name nothing, and say the same of a hidden and an invented thing',
    async () => {
      await start(limited, 0);
      const upper = (id: string) => id.toUpperCase();
      const invented = newId();
      const pairs: [unknown, unknown][] = [
        [count(upper(COMPANY)), count(upper(invented))],
        [
          list({ columns: [{ field: upper(AMOUNT) }] }),
          list({ columns: [{ field: upper(invented) }] }),
        ],
        [
          list({ sort: [{ field: upper(AMOUNT), dir: 'asc' }] }),
          list({ sort: [{ field: upper(invented), dir: 'asc' }] }),
        ],
        [
          count(DEAL, { filter: { v: 1, root: { op: 'empty', arg: { field: upper(AMOUNT) } } } }),
          count(DEAL, { filter: { v: 1, root: { op: 'empty', arg: { field: upper(invented) } } } }),
        ],
      ];
      for (const [hidden, nothing] of pairs) {
        const answer = await create(limited, { root: hidden });
        expect(issuesOf(answer)).toHaveLength(1);
        expect(await create(limited, { root: nothing })).toEqual(answer);
      }
      expect(await stored(limited)).toEqual([]);
      // Kept past the check they are cut away as anything out of reach, one part each.
      for (const [hidden, nothing] of pairs) {
        const [a, b] = [
          await keep(limited, screenOf(text(TEXT, { children: [hidden as BlockNode] }))),
          await keep(limited, screenOf(text(TEXT, { children: [nothing as BlockNode] }))),
        ];
        const opened = ok<{ removed: number; screen: ScreenDoc }>(await get(limited, a));
        expect(opened.removed).toBe(1);
        expect(JSON.stringify(opened).toUpperCase()).not.toMatch(
          new RegExp(`${upper(AMOUNT)}|${upper(COMPANY)}`),
        );
        expect(ok<{ removed: number }>(await get(limited, b)).removed).toBe(1);
      }
    },
    CASE_MS,
  );

  it(
    'own pages attack 5: `__proto__` anywhere in a tree is refused or gone, changes no other object, and is not opened from a row that has it',
    async () => {
      const { owner } = w;
      const [id] = (await start(owner, 1)) as [string];
      /** JSON with the member `__proto__`, which a literal of the language cannot write. */
      const proto = (json: string) => JSON.parse(json.replaceAll('PROTO', '__proto__')) as unknown;
      const evil = '{"isAdmin":true,"type":"button","settings":{"label":"SENTINEL"}}';
      const say = '"type":"text","settings":{"text":{"en":"ok"}}';
      const trees = [
        `{${say},"PROTO":${evil}}`,
        `{"type":"text","settings":{"text":{"en":"ok"},"PROTO":${evil}}}`,
        `{"type":"text","settings":{"text":{"en":"ok","PROTO":"SENTINEL"}}}`,
        `{"PROTO":{${say}}}`,
        `{${say},"children":[{${say},"PROTO":${evil}}]}`,
        `{${say},"children":{"PROTO":${evil}}}`,
        `{"type":"tabs","settings":{"tabs":[{"id":"PROTO","label":{"en":"a"}}]},"slots":{"PROTO":[{${say}}]}}`,
        `{"type":"list","settings":{"typeId":"${DEAL}","columns":[{"field":"PROTO"}]}}`,
        `{"type":"list","settings":{"typeId":"${DEAL}","columns":[{"field":"${NAME}","PROTO":${evil}}]}}`,
        `{"type":"figure","settings":{"typeId":"PROTO","measure":{"fn":"count"}}}`,
        `{"type":"figure","settings":{"typeId":"${DEAL}","measure":{"fn":"count"},"filter":{"v":1,"PROTO":${evil},"root":{"op":"empty","arg":{"field":"PROTO"}}}}}`,
        `{"type":"PROTO","settings":{}}`,
        '{"type":"constructor","settings":{"constructor":{"prototype":{"isAdmin":true}}}}',
      ];
      let kept = 0;
      for (const tree of trees) {
        const root = proto(tree);
        const before = await stateOf(owner);
        const answer = await create(owner, { root });
        if (answer.status === 200) {
          kept += 1;
          const made = (await stored(owner)).find(
            (row) => row.id === (answer.data as { pageId: string }).pageId,
          );
          expect(holdsProto(made?.screen), tree).toBe(false);
          expect(JSON.stringify(made?.screen), tree).not.toMatch(/SENTINEL|isAdmin/);
        } else {
          expect(issuesOf(answer).length, tree).toBeGreaterThan(0);
          expect(JSON.stringify(answer), tree).not.toMatch(/SENTINEL|isAdmin|__proto__/);
          expect(await stateOf(owner)).toEqual(before);
        }
        expect(({} as { isAdmin?: unknown }).isAdmin).toBeUndefined();
        // The same in a row that was not written by the product.
        const planted = await keep(owner, screenOf(root));
        const opened = ok<Record<string, unknown>>(await get(owner, planted));
        expect(holdsProto(opened), tree).toBe(false);
        expect(JSON.stringify(opened.screen), tree).not.toMatch(/SENTINEL|isAdmin/);
        ok(await remove(owner, planted));
      }
      expect(kept).toBeLessThan(trees.length);
      expect((await stored(owner)).some((row) => row.id === id)).toBe(true);
    },
    CASE_MS,
  );

  it(
    'own pages attack 5: 10,000 nodes, and a depth of 1,500 and of 15,000 in the tree, a setting and a filter, are refused without an exception',
    async () => {
      const { owner } = w;
      const [id] = (await start(owner, 1)) as [string];
      const small = '{"type":"text","settings":{}}';
      const flat = (amount: number) =>
        `{"type":"text","settings":{},"children":[${Array(amount).fill(small).join(',')}]}`;
      // 10,000 nodes as short as a node can be, and as many as fit in the bytes of a page.
      expect(await refused(owner, id, flat(10_000))).toEqual(['too_large']);
      expect(await refused(owner, id, flat(900))).toContain('too_many_blocks');
      const nested = (depth: number, open: string, inner: string, close: string) =>
        open.repeat(depth) + inner + close.repeat(depth);
      for (const depth of [5, 1500]) {
        const nodes = nested(depth, '{"children":[', small, ']}');
        expect(await refused(owner, id, nodes), String(depth)).toContain('too_deep');
      }
      const figure = (filter: string) =>
        `{"type":"figure","settings":{"typeId":"${DEAL}","measure":{"fn":"count"},"filter":${filter}}}`;
      for (const depth of [1500, 15_000]) {
        const deep = nested(depth, '[', '1', ']');
        for (const root of [
          deep,
          `{"type":"text","settings":{},"children":${deep}}`,
          `{"type":"text","settings":{"text":{"en":${deep}}}}`,
          `{"type":"text","settings":{"text":{"en":"ok"},"more":${deep}}}`,
          figure(deep),
          figure(`{"v":1,"root":${deep}}`),
          figure(
            `{"v":1,"root":{"op":"in","left":{"field":"${PROBABILITY}"},"right":[{"value":${deep}}]}}`,
          ),
        ]) {
          expect(await refused(owner, id, root)).not.toEqual([]);
        }
      }
      const not = nested(1500, '{"op":"not","arg":', '{"op":"empty","arg":{"field":"x"}}', '}');
      expect(await refused(owner, id, figure(`{"v":1,"root":${not}}`))).toEqual(['filter']);
    },
    CASE_MS,
  );

  it(
    'own pages attack 13: numbers short on the wire and long in the column stay within the limit of the row, or are refused by its name; what is kept is opened as it was',
    async () => {
      const { owner } = w;
      const [id] = (await start(owner, 1)) as [string];
      /** A page whose filters compare with `literal`, `count` times, as it stands on the wire. */
      const body = (procedure: 'create' | 'update', literal: string, amount: number) => {
        const values = Array.from({ length: amount }, () => `{"value":${literal}}`).join(',');
        const filter = `{"v":1,"root":{"op":"in","left":{"field":"${PROBABILITY}"},"right":[${values}]}}`;
        const figure = `{"type":"figure","settings":{"typeId":"${DEAL}","measure":{"fn":"count"},"filter":${filter}}}`;
        const root = `{"type":"text","settings":{"text":{"en":"n"}},"children":[${Array(4).fill(figure).join(',')}]}`;
        const rest =
          procedure === 'create'
            ? `"title":"n","commandId":"${newId()}"`
            : `"id":"${id}","expectedVersion":1`;
        return `{"json":{${rest},"root":${root}}}`;
      };
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      for (const literal of ['1e+300', '-1.5e308', '5e-324']) {
        for (const procedure of ['create', 'update'] as const) {
          const before = await stateOf(owner);
          const answer = await raw(
            owner,
            `personal.pages.${procedure}`,
            body(procedure, literal, 100),
          );
          expect(issuesOf(answer), literal).toEqual([{ path: 'root', code: 'too_large' }]);
          expect(await stateOf(owner)).toEqual(before);
        }
        const made = ok<{ pageId: string }>(
          await raw(owner, 'personal.pages.create', body('create', literal, 20)),
        ).pageId;
        const { screen } = ok<{ screen: ScreenDoc }>(await get(owner, made));
        const values = JSON.stringify(screen).match(/"value":[^}]+/g) ?? [];
        expect(values).toHaveLength(80);
        expect(new Set(values.map((v) => Number(v.slice(8))))).toEqual(new Set([Number(literal)]));
      }
      // Larger than a number can be: it is none by the time it is judged.
      const beyond = await raw(owner, 'personal.pages.create', body('create', '1e400', 1));
      expect(beyond.status).toBeLessThan(500);
      expect(logged).not.toHaveBeenCalled();
      const [size] = await rowsOf<{ most: number }>(
        owner.tenantId,
        `select max(octet_length(screen::text))::int as most from tenant.personal_pages
          where tenant_id = $1::uuid and user_id = $2::uuid`,
        [owner.tenantId, owner.userId],
      );
      expect(size?.most).toBeLessThanOrEqual(65_536);
    },
    CASE_MS,
  );

  it('own pages attack: control and direction characters never reach a title, a menu or a list, and a title of them alone is none', async () => {
    const { owner } = w;
    const [id] = (await start(owner, 1)) as [string];
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i));
    const control = [...range(0, 0x1f), ...range(0x7f, 0x9f)];
    const direction = [
      '\u061c',
      '\u200e',
      '\u200f',
      ...range(0x202a, 0x202e),
      ...range(0x2066, 0x2069),
    ];
    const bad = [...control, ...direction];
    let version = 1;
    const rename = async (title: string) => {
      const answer = await update(owner, { id, title, expectedVersion: version });
      if (answer.status === 200) version += 1;
      return answer;
    };
    // All of them alone, and each half of a pair with a sign of direction between the halves.
    for (const title of [bad.join(''), '\ud83d', '\ude00\ud83d', '\u202e\u200b\u2069']) {
      expect(issuesOf(await rename(title))).toEqual([{ path: 'title', code: 'required' }]);
      expect(issuesOf(await create(owner, { title }))).toEqual([
        { path: 'title', code: 'required' },
      ]);
    }
    const around = bad.map((c) => `a${c}b`).join('');
    ok(await rename(`${around.slice(0, 180)}\ud83d\u202e\ude00`));
    ok(await create(owner, { title: `\u202e${'x'.repeat(120)}\u2066\r\n` }));
    const titles = [
      ...(await stored(owner)),
      ...(await listed(owner)),
      ...((await startOf(owner)).personal?.pages ?? []),
      ok<{ title: string }>(await get(owner, id)),
    ].map(({ title }) => title);
    expect(titles).toHaveLength(7);
    expect(new Set(titles)).toEqual(new Set(['ab'.repeat(60), 'x'.repeat(120)]));
  });

  it('own pages attack: a type of the wire protocol in place of the tree or an id is judged as plain JSON', async () => {
    const { owner } = w;
    await start(owner, 1);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    // oRPC marks values that JSON has no word for: 0 bigint, 1 date, 2 NaN, 3 undefined, 4 URL,
    // 5 RegExp, 6 Set, 7 Map.
    const values: [number, unknown][] = [
      [0, '12'],
      [1, '2026-01-01T00:00:00.000Z'],
      [2, null],
      [3, null],
      [4, 'https://a.example/SENTINEL'],
      [5, '/SENTINEL/g'],
      [6, ['SENTINEL']],
      [7, [['type', 'text']]],
    ];
    const kept: number[] = [];
    let before = await stateOf(owner);
    for (const [kind, value] of values) {
      for (const path of [
        ['root'],
        ['root', 'settings'],
        ['root', 'settings', 'text'],
        ['title'],
      ]) {
        const json: Record<string, unknown> = {
          title: 'wire',
          commandId: newId(),
          root: { type: 'text', settings: { text: { en: 'wire' } } },
        };
        let at = json;
        for (const step of path.slice(0, -1)) at = at[step] as Record<string, unknown>;
        at[path.at(-1) as string] = value;
        const answer = await raw(
          owner,
          'personal.pages.create',
          JSON.stringify({ json, meta: [[kind, ...path]] }),
        );
        const told = `${kind} at ${path.join('.')}: ${JSON.stringify(answer)}`;
        expect(told).not.toContain('SENTINEL');
        if (answer.status !== 200) {
          expect([400, 422], told).toContain(answer.status);
          expect(await stateOf(owner), told).toEqual(before);
          continue;
        }
        // A pattern, a set and a map are `{}` as JSON: a text in no language, and kept as that.
        const { pageId } = answer.data as { pageId: string };
        const row = (await stored(owner)).find(({ id }) => id === pageId);
        expect([row?.title, row?.screen.root.settings], told).toEqual(['wire', { text: {} }]);
        kept.push(kind);
        ok(await remove(owner, pageId));
        before = await stateOf(owner);
      }
    }
    expect(kept).toEqual([5, 6, 7]);
    expect(logged).not.toHaveBeenCalled();
  });

  it('own pages attack: a row with buttons, actions and events planted in it opens without them, and no colleague gets it', async () => {
    const { owner, colleague } = w;
    await start(owner, 0);
    const go = { kind: 'navigate', pageId: newId() };
    const planted: [string, unknown][] = [
      ['a button', text('kept', { children: [block('button', { label: { en: 'SENTINEL' } })] })],
      ['a form', text('kept', { children: [block('form', { typeId: DEAL })] })],
      ['a frame', text('kept', { children: [block('frame', { url: 'javascript:SENTINEL' })] })],
      ['an action', text('kept', { children: [list({ action: go })] })],
      ['a delete button', text('kept', { children: [list({ showDelete: true })] })],
      ['a view', text('kept', { children: [list({ viewId: newId() })] })],
    ];
    for (const [what, root] of planted) {
      const id = await keep(owner, screenOf(root));
      const { screen, removed } = ok<{ screen: ScreenDoc; removed: number }>(await get(owner, id));
      expect(removed, what).toBe(1);
      expect(screen.root, what).toMatchObject({ type: 'text', settings: { text: { en: 'kept' } } });
      expect(screen.root.children ?? [], what).toEqual([]);
      expect(await get(colleague, id), what).toEqual(await get(colleague, newId()));
    }
    // An event on a block is no form of a stored screen at all.
    const id = await keep(owner, screenOf({ ...text(), events: { onClick: [go] } }));
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(ok(await get(owner, id))).toMatchObject({ screen: null, removed: 1 });
    expect(said).toHaveBeenCalledTimes(1);
    expect(format(...(said.mock.calls[0] as unknown[]))).not.toMatch(/SENTINEL|onClick/);
  });
});

// ---------- row 13, and many at once ----------

describe('many at once', () => {
  it(
    'own pages attack 13: 40 commands at once make 30 pages, the same 40 again the same 30, and a colleague has room for all of theirs',
    async () => {
      const { colleague } = w;
      await start(sales, 0);
      await start(colleague, 0);
      const commands = Array.from({ length: 40 }, () => newId());
      /** All at once; whoever finds the workspace busy is told so and comes back, as a browser. */
      const all = () =>
        Promise.all(
          commands.map(async (commandId) => {
            for (let tries = 0; tries < 200; tries++) {
              const answer = await create(sales, { commandId });
              if (answer.status !== 429) return answer;
              expect(answer.data).toMatchObject({ code: 'TENANT_BUSY' });
            }
            throw new Error('the workspace stayed busy');
          }),
        );
      const before = await traces(sales);
      const first = await all();
      const pages = await stored(sales);
      expect(pages).toHaveLength(PERSONAL_LIMITS.pages);
      expect(pages.map(({ position }) => position)).toEqual(
        Array.from({ length: PERSONAL_LIMITS.pages }, (_, i) => i),
      );
      const made = first.filter(({ status }) => status === 200);
      expect(made).toHaveLength(PERSONAL_LIMITS.pages);
      for (const answer of first.filter(({ status }) => status !== 200)) {
        expect(issuesOf(answer)).toEqual([{ path: 'pages', code: 'too_many' }]);
      }
      expect(await traces(sales)).toEqual({
        audits: before.audits + PERSONAL_LIMITS.pages,
        events: before.events + PERSONAL_LIMITS.pages,
      });
      const state = await stateOf(sales);
      expect(await all()).toEqual(first);
      expect(await stateOf(sales)).toEqual(state);
      // The limit is a person's own: that somebody has reached it is told to nobody.
      ok(await create(colleague));
    },
    CASE_MS,
  );

  it(
    'own pages attack 13: 30 pages as large as they may be, changed over and over, are 30 rows within the limit',
    async () => {
      await start(sales, 0);
      // As much as a page may hold with the ids the server makes: found by the refusal itself.
      const full = (bytes: number) => text('é'.repeat(Math.floor(bytes / 2)));
      let size = PERSONAL_LIMITS.pageBytes;
      while ((await create(sales, { root: full(size) })).status !== 200) size -= 16;
      const [largest] = await stored(sales);
      const bytes = Buffer.byteLength(JSON.stringify(largest?.screen));
      expect(bytes).toBeGreaterThan(PERSONAL_LIMITS.pageBytes - 64);
      expect(bytes).toBeLessThanOrEqual(PERSONAL_LIMITS.pageBytes);
      for (let i = 1; i < PERSONAL_LIMITS.pages; i++) {
        ok(await create(sales, { root: full(size) }));
      }
      for (const { id } of (await listed(sales)).slice(0, 5)) {
        for (const expectedVersion of [1, 2]) {
          ok(await update(sales, { id, root: full(size), expectedVersion }));
        }
        expect(
          issuesOf(await update(sales, { id, root: full(size + 64), expectedVersion: 3 })),
        ).toEqual([{ path: 'root', code: 'too_large' }]);
      }
      expect(issuesOf(await create(sales))).toEqual([{ path: 'pages', code: 'too_many' }]);
      const rows = await stored(sales);
      expect(rows).toHaveLength(PERSONAL_LIMITS.pages);
      for (const { screen } of rows) {
        expect(Buffer.byteLength(JSON.stringify(screen))).toBeLessThanOrEqual(
          PERSONAL_LIMITS.pageBytes,
        );
      }
    },
    CASE_MS,
  );

  it(
    'own pages attack: a change and a removal of one page at one moment, 20 rounds: no removed page comes back, and each change that landed left one trace',
    async () => {
      for (let round = 0; round < 20; round++) {
        const [id, other] = (await start(sales, 2)) as [string, string];
        const before = await traces(sales);
        const answers = await Promise.all([
          update(sales, { id, title: 'changed' }),
          remove(sales, id),
          update(sales, { id, position: 1 }),
          remove(sales, id),
          update(sales, { id: other, position: 0 }),
        ]);
        const statuses = answers.map(({ status }) => status);
        const told = `round ${round}: ${statuses.join(' ')}`;
        for (const at of [0, 2]) expect([200, 404, 409], told).toContain(statuses[at]);
        expect([statuses[1], statuses[3]].sort(), told).toEqual([200, 404]);
        expect(statuses[4], told).toBe(200);
        expect((await stored(sales)).map((row) => row.id)).toEqual([other]);
        expect(await marked(sales)).toBe(true);
        const landed = statuses.filter((status) => status === 200).length;
        expect(await traces(sales), told).toEqual({
          audits: before.audits + landed,
          events: before.events + landed,
        });
      }
    },
    CASE_MS,
  );

  it(
    'own pages attack: new pages and new places against forgetting, 20 rounds and at the one moment between its last batch and its end: no deadlock, and no page without its mark',
    async () => {
      const whole = async (told: string) => {
        const pages = await stored(sales);
        // A row nothing leads to would be found by no sweep and no start of the app.
        if (pages.length > 0) expect(await marked(sales), told).toBe(true);
        return pages;
      };
      for (let round = 0; round < 20; round++) {
        const ids = await start(sales, 4);
        const forgotten = forgetPersonal(sales.tenantId, sales.userId);
        const answers = await Promise.all([
          ...ids.map((id, i) => update(sales, { id, position: 3 - i })),
          create(sales),
          create(sales),
        ]);
        await forgotten;
        for (const { status, data } of answers) {
          expect([200, 404], `round ${round} ${JSON.stringify(data)}`).toContain(status);
        }
        for (const { id } of await whole(`round ${round}`)) expect(ids).not.toContain(id);
      }
      // Certain: both land when every batch has read nothing and the last transaction has not begun.
      const [kept] = (await start(sales, 3)) as [string];
      let times = 0;
      await forgetPersonal(sales.tenantId, sales.userId, {
        beforeLast: async () => {
          if (times++ > 0) return;
          ok(await create(sales));
          expect((await update(sales, { id: kept, position: 1 })).status).toBe(404);
          expect(await whole('between')).toHaveLength(1);
        },
      });
      expect(times).toBeGreaterThan(1);
      expect([await stored(sales), await marked(sales)]).toEqual([[], null]);
    },
    CASE_MS,
  );
});

// ---------- off, away, and back ----------

describe('off, away and back', () => {
  const off: [string, () => Promise<void> | void, () => Promise<void> | void][] = [
    [
      'the feature',
      () => overrideFeatures(w.owner.tenantId, { 'personal.pages': false }),
      () => overrideFeatures(w.owner.tenantId, { 'personal.pages': true }),
    ],
    [
      'the setting',
      () => setPersonal(w.a.db, PERSONAL_PAGES, false),
      () => setPersonal(w.a.db, PERSONAL_PAGES, true),
    ],
    [
      'the list of members it is off for',
      () => setPersonal(w.a.db, PERSONAL_OFF_FOR, [w.owner.userId.toUpperCase()]),
      () => setPersonal(w.a.db, PERSONAL_OFF_FOR, []),
    ],
    [
      'the stop for all',
      () => usePersonalSwitch({ ...ALL_ON, pages: false }),
      () => usePersonalSwitch(ALL_ON),
    ],
  ];
  it.each(off)(
    'own pages attack: %s off between saving and opening: all five say the same of my page and of none, nothing changes, and on again all is there',
    async (_, takeOff, putBack) => {
      const { owner } = w;
      const [id] = (await start(owner, 2)) as [string];
      const [{ command_id: commandId }] = (await stored(owner)) as [Row];
      const call = (procedure: string, input?: unknown): Promise<WireAnswer> =>
        freshApp().as(owner, owner.host).call(procedure, input);
      const before = await stateOf(owner);
      await takeOff();
      try {
        const five = (page: string, command: string): Promise<WireAnswer[]> =>
          Promise.all([
            call('personal.pages.get', { id: page }),
            call('personal.pages.update', { id: page, title: 'x', expectedVersion: 1 }),
            call('personal.pages.remove', { id: page }),
            call('personal.pages.list', {}),
            // A command that made its page is not answered either.
            call('personal.pages.create', { title: 'x', root: text('x'), commandId: command }),
          ]);
        const mine = await five(id, commandId);
        for (const { status } of mine) expect([403, 404]).toContain(status);
        expect(mine).toEqual(await five(newId(), newId()));
        const app = JSON.stringify((await call('config.resolved')).data);
        expect(app).not.toMatch(new RegExp(`${id}|SENTINEL`));
        expect(await stateOf(owner)).toEqual(before);
      } finally {
        await putBack();
      }
      expect(ok(await call('personal.pages.get', { id }))).toMatchObject({
        title: TITLE,
        version: 1,
        removed: 0,
      });
      const { personal } = ok<{ personal: PersonalAnswer }>(await call('config.resolved'));
      expect(personal.pages).toHaveLength(2);
    },
    CASE_MS,
  );

  it(
    'own pages attack: who leaves reaches nothing; back within 30 days all pages are there, back after them none, and what they make then stays',
    async () => {
      const t = { tenantId: sales.tenantId, db: w.a.db, member: w.owner.userId };
      const setMember = (member: boolean) =>
        withConn('migrator', 'platform', async (c) => {
          await c.query(
            'delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
            [t.tenantId, sales.userId],
          );
          if (!member) return;
          await c.query(
            `insert into auth.member (id, organization_id, user_id, role, created_at)
             values (gen_random_uuid(), $1::uuid, $2::uuid, 'member', now())`,
            [t.tenantId, sales.userId],
          );
        });
      const sweep = async (days: number) => {
        const ran = await runSweep(t, { now: new Date(NOW.getTime() + days * DAY) });
        expect(ran.error).toBeUndefined();
        expect(ran.outcome).toBe('done');
      };
      const [ownersPage] = await start(w.owner, 1);
      const ids = await start(sales, 2);
      try {
        await setMember(false);
        for (const answer of [
          await get(sales, ids[0] as string),
          await w.call(sales, 'personal.pages.list', {}),
          await create(sales),
          await remove(sales, ids[0] as string),
        ]) {
          expect(answer.status).toBeGreaterThanOrEqual(400);
          expect(JSON.stringify(answer)).not.toContain('SENTINEL');
        }
        await sweep(0);
        await sweep(29);
        await setMember(true);
        await sweep(31);
        expect((await listed(sales)).map(({ id }) => id)).toEqual(ids);
        ok(await get(sales, ids[0] as string));

        // Away again, and longer: counted from this leaving and not from the first.
        await setMember(false);
        await sweep(32);
        await sweep(61);
        expect(await stored(sales)).toHaveLength(2);
        await sweep(63);
        expect([await stored(sales), await marked(sales)]).toEqual([[], null]);
        await setMember(true);
        expect(await listed(sales)).toEqual([]);
        for (const id of ids) expect(await get(sales, id)).toEqual(await get(sales, newId()));
        const again = ok<{ pageId: string }>(await create(sales)).pageId;
        await sweep(64);
        await sweep(95);
        expect((await listed(sales)).map(({ id }) => id)).toEqual([again]);
        // Nobody else lost anything by it.
        expect((await listed(w.owner)).map(({ id }) => id)).toEqual([ownersPage]);
      } finally {
        await setMember(true);
      }
    },
    CASE_MS,
  );
});

// ---------- what a failure says ----------

describe('what is left behind, and what a failure says', () => {
  it(
    'own pages attack: whatever is asked of a page, kept, refused or damaged, no row but its own holds a word or an id of it, and the rows of a change name the user alone',
    async () => {
      const { owner, colleague } = w;
      await start(owner, 0);
      const [since] = await rowsOf<{ at: string }>(owner.tenantId, 'select now()::text as at');
      const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
        vi.spyOn(console, name).mockImplementation(() => {}),
      );
      const commandId = newId();
      const id = ok<{ pageId: string }>(await create(owner, { commandId })).pageId;
      ok(await create(owner, { commandId }));
      ok(await update(owner, { id, title: `${TITLE} 2`, root: text(`${TEXT} 2`), position: 0 }));
      const damaged = await keep(owner, { SENTINEL: [TEXT] });
      const answers = [
        await get(owner, damaged),
        await get(colleague, id),
        await update(colleague, { id, title: TITLE }),
        await remove(colleague, id),
        await update(owner, { id, title: TITLE }),
        await create(owner, { title: '\u202e', root: { ...text(), [TEXT]: TEXT } }),
      ];
      ok(await remove(owner, damaged));
      const lines = logged.flatMap((spy) => spy.mock.calls.map((args) => format(...args)));
      // The damaged page is told of, and only that there is one.
      expect(lines).toHaveLength(1);
      const [, ...refusals] = answers;
      for (const said of [lines.join(), JSON.stringify(refusals)]) {
        for (const word of ['SENTINEL', id, damaged, commandId]) expect(said).not.toContain(word);
      }
      const tables = await rowsOf<{ name: string }>(
        owner.tenantId,
        `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
            and exists (select 1 from pg_attribute a
                         where a.attrelid = c.oid and a.attname = 'tenant_id')
            and has_table_privilege(c.oid, 'select')`,
      );
      expect(tables.length).toBeGreaterThan(50);
      const holding: string[] = [];
      for (const { name } of tables) {
        const found = await rowsOf(
          owner.tenantId,
          `select 1 from tenant.${name} t where t.tenant_id = $1::uuid
              and row_to_json(t)::text like any($2::text[]) limit 1`,
          [owner.tenantId, ['SENTINEL', id, damaged, commandId].map((word) => `%${word}%`)],
        );
        if (found.length > 0) holding.push(name);
      }
      expect(holding).toEqual(['personal_pages']);
      const audits = await rowsOf<{ detail: unknown }>(
        owner.tenantId,
        `select a.detail from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid
            and a.actor_user_id = $2::uuid and a.at >= $3::timestamptz order by a.id`,
        [owner.tenantId, owner.userId, since?.at],
      );
      expect(audits.map(({ detail }) => detail)).toEqual([{}, {}, {}, { version: 1 }]);
      const events = await rowsOf<{ payload: unknown }>(
        owner.tenantId,
        `select o.payload from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid
            and o.topic like 'personal.%' and o.created_at >= $2::timestamptz`,
        [owner.tenantId, since?.at],
      );
      expect(events).toEqual(Array(4).fill({ payload: { userId: owner.userId } }));
    },
    CASE_MS,
  );

  it(
    'own pages attack: a connection that dies while a page is written leaves nothing of it in the answer, a log line or a report',
    async () => {
      const { owner } = w;
      const [id] = (await start(owner, 1)) as [string];
      const reported: unknown[] = [];
      const app = freshApp((error) => {
        reported.push(error);
      }).as(owner, owner.host);
      const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
        vi.spyOn(console, name).mockImplementation(() => {}),
      );
      const commandId = newId();
      const secret = { title: TITLE, root: text(TEXT, { children: [list()] }) };
      const before = await stateOf(owner);
      const kill = (c: Parameters<Parameters<typeof whileHeld>[1]>[0]) =>
        c.query(
          `select pg_terminate_backend(a.pid) from pg_stat_activity a
            where pg_backend_pid() = any(pg_blocking_pids(a.pid))`,
        );
      const died = [
        // The row itself is being written: another transaction holds the place of its command.
        await whileHeld(
          owner,
          (c) =>
            c.query(
              `insert into tenant.personal_pages
                 (tenant_id, user_id, id, title, screen, position, command_id)
               values ($1::uuid, $2::uuid, $3::uuid, 'held', '{}', 9, $4::uuid)`,
              [owner.tenantId, owner.userId, newId(), commandId],
            ),
          () => app.call('personal.pages.create', { ...secret, commandId }),
          async (c) => {
            expect(await kill(c)).toHaveLength(1);
            await c.query('delete from tenant.personal_pages where command_id = $1::uuid', [
              commandId,
            ]);
          },
        ),
        await whileHeld(
          owner,
          (c) =>
            c.query('select 1 from tenant.personal_pages where id = $1::uuid for update', [id]),
          () => app.call('personal.pages.update', { ...secret, id, expectedVersion: 1 }),
          async (c) => {
            expect(await kill(c)).toHaveLength(1);
          },
        ),
      ];
      for (const result of died) {
        expect(result.status).toBe('fulfilled');
        if (result.status === 'fulfilled') expect(result.value.status).toBeGreaterThanOrEqual(500);
      }
      expect(await stateOf(owner)).toEqual(before);
      // The control: the failures were reported.
      expect(reported).toHaveLength(2);
      const said = [
        JSON.stringify(died),
        ...logged.flatMap((spy) => spy.mock.calls.map((args) => format(...args))),
        // As it is sent, and with everything that hangs on it.
        ...reported.map((error) => envelopeOf(error, 'request', 'https://key@errors.example/1')),
        ...reported.map((error) => format('%O', error)),
      ].join('\n');
      for (const word of ['SENTINEL', id, commandId, DEAL]) expect(said).not.toContain(word);
    },
    CASE_MS,
  );

  it(
    'own pages attack: a refusal by the database of a change to the title or the page is told by its code alone, to the caller and to the report',
    async () => {
      const { owner } = w;
      const [id] = (await start(owner, 1)) as [string];
      const before = await stateOf(owner);
      const tooLong = `${TITLE} ${'x'.repeat(200)}`;
      const nul = screenOf(text(`${TEXT}\0`));
      const [db, actor, who] = [w.a.db, actorOf(owner), userOf(owner)];
      for (const [title, screen, code] of [
        [tooLong, screenOf(text()), '23514 personal_pages_title_len'],
        [TITLE, nul, '22P05'],
      ] as const) {
        for (const run of [
          () => createOwnPage(db, actor, who, newId(), { title, screen }),
          () => updateOwnPage(db, actor, who, id, { title, screen }, { expectedVersion: 1 }),
        ]) {
          const error = await run().catch((e: unknown) => e);
          expect(error).toBeInstanceOf(Error);
          expect((error as Error).message).toBe(`personal: the page was refused (${code})`);
          expect(format('%O', error)).not.toContain('SENTINEL');
          expect(envelopeOf(error, 'request', 'https://key@errors.example/1')).not.toContain(
            'SENTINEL',
          );
        }
      }
      expect(await stateOf(owner)).toEqual(before);
    },
    CASE_MS,
  );
});
