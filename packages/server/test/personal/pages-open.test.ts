// `personal.pages.get` through the API (TUP3S04; autobuild/archive/TUP3/SPEC.md Q47.303, Q47.304): a page is
// answered as its owner may see it at that moment. What they may no longer see is gone, whatever took
// it away, and comes back with the right, because opening changes nothing; the answer never says what
// went. That nobody else is served is the matrix (rows/tup3.ts), pages made from a seed are
// pages-generated.test.ts, and the rules of the cut ../assistant/screens.test.ts.
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode, ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, personalUser } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { createOwnPage, openOwnPage } from '../../src/personal/pages.ts';
import { PERSONAL_PAGES } from '../../src/personal/settings.ts';
import { testApp, usePersonalSwitch } from '../../src/testing.ts';
import { withoutMade } from '../assistant/screens-gen.ts';
import { OWN_JOBS, versionOf } from '../assistant/screens-support.ts';
import { rowsOf } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { AMOUNT, COMPANY, DEAL, NAME, STAGE } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import {
  ALL_ON,
  createPersonalWorld,
  type Person,
  type PersonalWorld,
  setPersonal,
  type WireAnswer,
} from './support.ts';

const TITLE = 'own page to open';
const VALUE = 'SENTINEL value of a deal';

// ---------- the roles of the workspace, and a type of its own ----------

const BIKE = newId();
const BIKE_NAME = newId();
const ALL = { allow: true };
const EVERYTHING = { read: ALL, create: ALL, update: ALL, delete: ALL };
const RULES = {
  every: { [DEAL]: EVERYTHING, [COMPANY]: EVERYTHING, [BIKE]: EVERYTHING },
  noCompany: { [DEAL]: EVERYTHING, [BIKE]: EVERYTHING },
  noAmount: {
    [DEAL]: { ...EVERYTHING, fields: { [AMOUNT]: 'hidden' } },
    [COMPANY]: EVERYTHING,
    [BIKE]: EVERYTHING,
  },
  ownDeals: {
    [DEAL]: { ...EVERYTHING, read: { allow: true, when: OWN_JOBS } },
    [COMPANY]: EVERYTHING,
    [BIKE]: EVERYTHING,
  },
  nothing: {},
} as const;
type Role = keyof typeof RULES;
const ROLE = Object.fromEntries(Object.keys(RULES).map((name) => [name, newId()])) as Record<
  Role,
  string
>;
const object = (id: string, kind: ConfigObject['kind'], key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const bike = [
  object(BIKE, 'record_type', 'x_bike', {
    name: { en: 'Bike' },
    pluralName: { en: 'Bikes' },
    storage: 'json',
    labelFieldId: BIKE_NAME,
  }),
  object(BIKE_NAME, 'field', 'x_name', {
    typeId: BIKE,
    type: 'text',
    name: { en: 'Name' },
    order: 10,
  }),
];
const roles = (types: readonly string[] = [DEAL, COMPANY, BIKE]) =>
  Object.entries(RULES).map(([name, rules]) =>
    object(ROLE[name as Role], 'role', `x_${name.toLowerCase()}`, {
      name: { en: name },
      grants: {},
      rules: Object.fromEntries(Object.entries(rules).filter(([typeId]) => types.includes(typeId))),
    }),
  );

// ---------- the world ----------

const actor: Actor = { userId: null, staffId: null, requestId: 'pages-open' };
let w: PersonalWorld;
/** The member whose rights the cases change. */
let who: Person;
/** A deal of the member, and one of a colleague. */
let deal: { own: string; other: string };
let version = 1;

const publish = async (objects: ConfigObject[]) => {
  await commitVersion(w.a.db, actor, {
    source: 'upgrade',
    expectedVersion: version,
    pins: [w.a.pin],
    doc: { schemaVersion: 2, objects },
  });
  version++;
};
const hold = (role: Role) => setUserRoles(w.a.db, actor, who.userId, [ROLE[role]]);
const newDeal = async (by: Person) => {
  const values = { [NAME]: VALUE, [STAGE]: 'lead' };
  return ok<{ id: string }>(await w.call(by, 'records.create', { typeId: DEAL, values })).id;
};

beforeAll(async () => {
  w = await createPersonalWorld();
  who = w.colleague;
  await publish([...bike, ...roles()]);
  await hold('every');
  deal = { own: await newDeal(who), other: await newDeal(w.owner) };
}, 240_000);
beforeEach(async () => {
  await hold('every');
  await forgetPersonal(who.tenantId, who.userId);
});
afterEach(() => {
  usePersonalSwitch(null);
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);

// ---------- pages and calls ----------

const block = (type: string, settings: unknown, children?: BlockNode[]): BlockNode => ({
  id: newId(),
  type,
  v: versionOf(type),
  settings: settings as BlockNode['settings'],
  ...(children && { children }),
});
const text = (...children: BlockNode[]) =>
  block('text', { text: { en: 'My morning' } }, children.length > 0 ? children : undefined);
const list = (...fields: string[]) =>
  block('list', { typeId: DEAL, columns: fields.map((field) => ({ field })) });
const count = (typeId: string, more: object = {}) =>
  block('figure', { typeId, measure: { fn: 'count' }, ...more });
const where = (root: unknown) => ({ filter: { v: 1, root } });
const detail = (id: string) =>
  block('detail', { typeId: DEAL, recordId: { value: id }, sections: [{ fields: [NAME] }] });
const screenOf = (root: BlockNode): ScreenDoc => ({ format: 1, title: '', root });

interface Opened {
  title: string;
  screen: ScreenDoc | null;
  removed: number;
  version: number;
}
function ok<T>({ status, data }: WireAnswer): T {
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
}
const get = (by: Person, id: string) => w.call(by, 'personal.pages.get', { id });
const opened = async (by: Person, id: string) => ok<Opened>(await get(by, id));
/** Keeps a page as the member, over the API. */
const keep = async (root: BlockNode, by: Person = who) =>
  ok<{ pageId: string }>(
    await w.call(by, 'personal.pages.create', { title: TITLE, root, commandId: newId() }),
  ).pageId;
/** Keeps anything at all as a page, past the check. */
const keepRaw = (screen: unknown, by: Person = who) =>
  createOwnPage(w.a.db, actor, personalUser(by.tenantId, by.userId), newId(), {
    title: TITLE,
    screen: screen as ScreenDoc,
  });
const stored = async (by: Person = who) =>
  rowsOf(
    by.tenantId,
    `select id, title, screen, version, position, updated_at::text as updated_at
       from tenant.personal_pages where tenant_id = $1::uuid and user_id = $2::uuid order by id`,
    [by.tenantId, by.userId],
  );
/** An answer without the ids that are made at each opening. */
const plain = ({ screen, ...rest }: Opened) => ({ ...rest, screen: withoutMade(screen) });
const says = (root: BlockNode | null, removed = 0) => ({
  title: TITLE,
  removed,
  version: 1,
  screen: withoutMade(root && screenOf(root)),
});

// ---------- the rights of the moment ----------

/** What goes when `take` is done, with the page as it is saved and as it is then answered. */
interface Lost {
  take: () => Promise<void>;
  back: () => Promise<void>;
  saved: () => BlockNode;
  left: () => BlockNode;
  removed: number;
  /** The id no answer may hold meanwhile. */
  id: () => string;
}
const role = (name: Role) => ({ take: () => hold(name), back: () => hold('every') });
const LOST: [string, Lost][] = [
  [
    'a record type, with its block',
    {
      ...role('noCompany'),
      saved: () => text(list(NAME), count(COMPANY)),
      left: () => text(list(NAME)),
      removed: 1,
      id: () => COMPANY,
    },
  ],
  [
    'a field, with its column alone',
    {
      ...role('noAmount'),
      saved: () => text(list(NAME, AMOUNT, STAGE)),
      left: () => text(list(NAME, STAGE)),
      removed: 1,
      id: () => AMOUNT,
    },
  ],
  [
    'the field a filter names, with the block',
    {
      ...role('noAmount'),
      saved: () => text(count(DEAL), count(DEAL, where({ op: 'empty', arg: { field: AMOUNT } }))),
      left: () => text(count(DEAL)),
      removed: 1,
      id: () => AMOUNT,
    },
  ],
  [
    'a record, with its detail and the filter that names it',
    {
      ...role('ownDeals'),
      saved: () =>
        text(
          detail(deal.own),
          detail(deal.other),
          count(DEAL, where({ op: 'eq', left: { field: 'id' }, right: { value: deal.other } })),
        ),
      left: () => text(detail(deal.own)),
      removed: 2,
      id: () => deal.other,
    },
  ],
  [
    'a record type taken out of the configuration',
    {
      take: () => publish(roles([DEAL, COMPANY])),
      back: () => publish([...bike, ...roles()]),
      saved: () => text(list(NAME), count(BIKE)),
      left: () => text(list(NAME)),
      removed: 1,
      id: () => BIKE,
    },
  ],
];

describe('opening an own page', () => {
  it('open: the whole page with its texts, and other ids of its blocks each time', async () => {
    const root = text(list(NAME, AMOUNT), count(COMPANY), detail(deal.other));
    const id = await keep(root);
    const [first, second] = [await opened(who, id), await opened(who, id.toUpperCase())];
    expect(plain(first)).toEqual(says(root));
    expect(plain(second)).toEqual(says(root));
    expect(Object.keys(first).sort()).toEqual(['removed', 'screen', 'title', 'version']);
    // Nothing of an answer is kept for the next one.
    expect(first.screen?.root.id).not.toBe(second.screen?.root.id);
  });

  it.each(LOST)('open: without %s, and with it once the right is back', async (_, lost) => {
    const root = lost.saved();
    const id = await keep(root);
    const row = await stored();
    expect(plain(await opened(who, id))).toEqual(says(root));
    await lost.take();
    try {
      const less = await opened(who, id);
      expect(plain(less)).toEqual(says(lost.left(), lost.removed));
      expect(JSON.stringify(less)).not.toContain(lost.id());
      expect(await stored()).toEqual(row);
    } finally {
      await lost.back();
    }
    expect(plain(await opened(who, id))).toEqual(says(root));
    expect(await stored()).toEqual(row);
  });

  it('open: a page of which nothing is left has its title and no screen, and comes back', async () => {
    const root = list(NAME, AMOUNT);
    const id = await keep(root);
    const row = await stored();
    await hold('nothing');
    expect(await opened(who, id)).toEqual({ title: TITLE, screen: null, removed: 1, version: 1 });
    expect(await stored()).toEqual(row);
    await hold('every');
    expect(plain(await opened(who, id))).toEqual(says(root));
  });

  it('open: what is no screen any more is none, and the log says whose workspace and which error, no more', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mark = 'SENTINEL damaged';
    const { format: _, ...older } = screenOf(block('text', { text: { en: mark } }));
    const damaged: unknown[] = [
      { ...older, format: 2 },
      older,
      { blocks: [{ type: 'text', text: mark }] },
      { format: 1, title: '', root: { type: mark } },
      { ...screenOf(text()), extra: mark },
      [mark],
      mark,
      7,
      {},
    ];
    for (const screen of damaged) {
      const id = await keepRaw(screen);
      const row = await stored();
      said.mockClear();
      const what = JSON.stringify(screen);
      expect(await opened(who, id), what).toEqual({
        title: TITLE,
        screen: null,
        removed: 1,
        version: 1,
      });
      expect(said.mock.calls, what).toEqual([
        ['personal.page_damaged', { tenantId: who.tenantId, error: 'ZodError' }],
      ]);
      expect(await stored(), what).toEqual(row);
    }
    // A page that is only cut is no fault, and says nothing in the log.
    const id = await keepRaw(screenOf(count(newId())));
    said.mockClear();
    expect(await opened(who, id)).toMatchObject({ screen: null, removed: 1 });
    expect(said).not.toHaveBeenCalled();
  });

  it('open: a store that fails is an error, never an empty page', async () => {
    const id = await keep(text(detail(deal.own)));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ctx = await w.contextOf(who);
    const store = {
      ...ctx.store,
      getMany: async () => {
        throw new Error('no database');
      },
    };
    const mine = personalUser(who.tenantId, who.userId);
    await expect(openOwnPage({ ...ctx, store }, mine, id)).rejects.toThrow('no database');
  });
});

// ---------- whose page ----------

describe('whose page is opened', () => {
  it('open: a support session gets the whole page of its member', async () => {
    const root = text(list(NAME, AMOUNT), count(COMPANY));
    const id = await keep(root, w.owner);
    const got = await opened(w.support, id);
    expect(plain(got)).toEqual(says(root));
    expect(plain(got)).toEqual(plain(await opened(w.owner, id)));
    await forgetPersonal(w.owner.tenantId, w.owner.userId);
  });

  it('open: a page of a colleague, of another workspace, a removed one and no page are one plain answer', async () => {
    const id = await keep(text(list(NAME)));
    const gone = await keep(text());
    ok(await w.call(who, 'personal.pages.remove', { id: gone }));
    const nobody = await get(who, newId());
    expect(nobody).toEqual({ status: 404, data: expect.objectContaining({ code: 'NOT_FOUND' }) });
    expect(nobody.data).not.toHaveProperty('data');
    for (const [by, asked] of [
      [w.owner, id],
      [w.support, id],
      [w.stranger, id],
      [who, gone],
      [who, 'no id'],
      [who, ''],
    ] as const) {
      expect(await get(by, asked), asked).toEqual(nobody);
    }
    ok(await get(who, id));
  });

  it('open: the setting and the stop off refuse it, and the page is there when they are on again', async () => {
    const root = text(list(NAME));
    const id = await keep(root);
    const nobody = await get(who, newId());
    await setPersonal(w.a.db, PERSONAL_PAGES, false);
    try {
      expect(await get(who, id)).toEqual(nobody);
    } finally {
      await setPersonal(w.a.db, PERSONAL_PAGES, true);
    }
    expect(plain(await opened(who, id))).toEqual(says(root));
    usePersonalSwitch({ ...ALL_ON, pages: false });
    expect(await get(who, id)).toEqual(nobody);
    usePersonalSwitch(ALL_ON);
    expect(plain(await opened(who, id))).toEqual(says(root));
  });

  it('open: the feature off refuses it, and the page is there when it is on again', async () => {
    const root = text(list(NAME));
    const id = await keep(root);
    // An app reads what a workspace has once in 30 s: each of these is new.
    const ask = async (): Promise<WireAnswer> =>
      testApp({ roles: createRoleCache({ ttlMs: 0 }) })
        .as(who, who.host)
        .call('personal.pages.get', { id });
    await overrideFeatures(who.tenantId, { 'personal.pages': false });
    try {
      const off = await ask();
      expect(off.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(off.data)).not.toContain(TITLE);
      expect(JSON.stringify(off.data)).not.toContain(NAME);
    } finally {
      await overrideFeatures(who.tenantId, { 'personal.pages': true });
    }
    expect(plain(ok<Opened>(await ask()))).toEqual(says(root));
  });
});

// ---------- what it costs, and that a page opens nothing wider ----------

describe('the cost and the reach of an own page', () => {
  it('open: 12 blocks take the statements of one, and records one question for each type', async () => {
    const statements = async (root: BlockNode) => {
      const id = await keep(root);
      await opened(who, id);
      return countStatements(async () => {
        ok(await get(who, id));
      });
    };
    const lists = Array.from({ length: 11 }, () => list(NAME, AMOUNT, STAGE));
    const one = await statements(list(NAME));
    expect(one).toBeGreaterThan(0);
    expect(await statements(text(...lists))).toBe(one);
    const record = await statements(detail(deal.own));
    expect(record).toBeGreaterThan(one);
    const records = [deal.own, deal.other, newId(), newId()].map(detail);
    // Ids nobody has are asked for with the others.
    expect(await statements(text(...records))).toBe(record);
  });

  it('open: no answer of the group holds the value of a record a page shows', async () => {
    const id = await keep(text(detail(deal.own), list(NAME, AMOUNT)));
    const changed = await w.call(who, 'personal.pages.update', {
      id,
      title: TITLE,
      expectedVersion: 1,
    });
    const answers = [
      changed,
      await get(who, id),
      await w.call(who, 'personal.pages.list', {}),
      await w.call(who, 'personal.pages.remove', { id }),
    ];
    for (const answer of answers) ok(answer);
    expect(JSON.stringify(answers)).not.toContain('SENTINEL');
    // The value is there for whoever asks the record store.
    const record = await w.call(who, 'records.get', { typeId: DEAL, id: deal.own });
    expect(JSON.stringify(record)).toContain(VALUE);
  });

  it('open: no page, menu item or role of the configuration can lead to an own page', async () => {
    const id = await keep(text(list(NAME)));
    const page = (root: BlockNode) =>
      object(newId(), 'page', 'x_leads', { title: { en: 'Leads' }, params: [], vars: [], root });
    const button = (action: object) =>
      page({
        ...block('button', { label: { en: 'Go' } }),
        on: { click: action },
      } as unknown as BlockNode);
    const leading = (pageId: string): [string, ConfigObject][] => [
      ...['openPage', 'openDrawer', 'openModal'].map((name): [string, ConfigObject] => [
        name,
        button({ do: name, pageId }),
      ]),
      ['menu', object(newId(), 'nav_item', 'x_leads', { label: { en: 'Go' }, order: 1, pageId })],
      [
        'home',
        object(newId(), 'role', 'x_leads', {
          name: { en: 'Home' },
          grants: {},
          rules: {},
          homePageId: pageId,
        }),
      ],
    ];
    const refusal = async (extra: ConfigObject[]) => {
      const before = version;
      const error = await publish([...bike, ...roles(), ...extra]).then(
        () => null,
        (e: unknown) => e as Error & { issues?: { path: string; code: string }[] },
      );
      expect(version === before).toBe(error !== null);
      return error?.issues?.map(({ code }) => code) ?? null;
    };
    const invented = new Map(leading(newId()));
    for (const [name, object] of leading(id)) {
      const said = await refusal([object]);
      expect(said, name).toContain('missing_ref');
      expect(said, name).toEqual(await refusal([invented.get(name) as ConfigObject]));
    }
    // The same things are published when they lead to a page of the configuration.
    const target = object(newId(), 'page', 'x_target', {
      title: { en: 'Target' },
      params: [],
      vars: [],
      root: text(),
    });
    for (const [name, object] of leading(target.id)) {
      expect(await refusal([target, object]), name).toBeNull();
    }
    await publish([...bike, ...roles()]);
  });
});
