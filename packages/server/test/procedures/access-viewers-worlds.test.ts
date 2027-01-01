// `access.viewers` and `access.explain` (TUI02S10) against an admin who tries to learn what is hidden
// from them. One workspace is put into two worlds that differ only in what this admin may not see: a
// field hidden by the role and by its tag, fields computed from hidden ones (on the record and through
// a link), a hidden link, a rating of the linked record and the content of a linked record they cannot
// read. Every answer, page by page, in every preview, must be the same text in both, while the members'
// own requests differ. And an answer never rests on a record that changed while it was made.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { explainAccess } from '../../src/access-explain.ts';
import type { Viewer } from '../../src/access-viewers.ts';
import { addOrganizationMember, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { accessFor } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'access-viewers-worlds' };
const en = (text: string) => ({ en: text });
const yes = { allow: true };
const cmp = (op: string, field: string, value: unknown) => ({
  op,
  left: { field },
  right: { value },
});
const when = (root: Record<string, unknown>) => ({ allow: true, when: { v: 1, root } });
const link = (field: string, more = {}, rule = {}) => ({
  allow: true,
  ...rule,
  via: [{ field, ...more }],
});

const CLIENT = newId();
const JOB = newId();
const F = {
  name: newId(),
  state: newId(),
  secret: newId(),
  double: newId(),
  client: newId(),
  clients: newId(),
  hiddenClient: newId(),
  rated: newId(),
  clientName: newId(),
  rating: newId(),
};
const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  object(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
let order = 0;
const field = (id: string, typeId: string, key: string, body: Record<string, unknown>) => {
  order += 10;
  return object(id, 'field', key, { typeId, name: en(key), order, ...body });
};
const toClient = (kind = 'reference') => ({ type: kind, targetTypeId: CLIENT });

const BOSS = newId();
const ALL = newId();
const clientsBy = (read: unknown, update?: unknown) => ({
  [CLIENT]: { read, ...(update ? { update } : {}) },
});
const byRating = when(cmp('gt', F.rating, 3));
/** The roles of the members, by what each tries to give away. */
const RULES: Record<string, Record<string, unknown>> = {
  open: { [JOB]: { read: when(cmp('eq', F.state, 'open')) } },
  secret: { [JOB]: { read: when(cmp('gt', F.secret, 40)) } },
  secretOrOpen: {
    [JOB]: {
      read: when({ op: 'or', args: [cmp('gt', F.secret, 40), cmp('eq', F.state, 'open')] }),
    },
  },
  notSecret: { [JOB]: { read: when({ op: 'not', arg: cmp('gt', F.secret, 40) }) } },
  computed: { [JOB]: { read: when(cmp('gt', F.double, 80)) } },
  lookup: { [JOB]: { read: when(cmp('gt', F.rated, 3)) } },
  linked: { [JOB]: { read: link(F.client) }, ...clientsBy(when(cmp('eq', F.clientName, 'Acme'))) },
  linkedOthers: {
    [JOB]: { read: link(F.client) },
    ...clientsBy(when(cmp('ne', F.clientName, 'Acme'))),
  },
  linkedMany: {
    [JOB]: { read: link(F.clients) },
    ...clientsBy(when(cmp('eq', F.clientName, 'Acme'))),
  },
  linkedHidden: {
    [JOB]: { read: link(F.hiddenClient) },
    ...clientsBy(when(cmp('eq', F.clientName, 'Acme'))),
  },
  linkedRated: { [JOB]: { read: link(F.client) }, ...clientsBy(byRating) },
  linkedIfSecret: {
    [JOB]: { read: link(F.client, {}, when(cmp('gt', F.secret, 40))) },
    ...clientsBy(yes),
  },
  changes: { [JOB]: { read: link(F.client, { action: 'update' }) } },
  ratedChanges: clientsBy(yes, byRating),
  namedChanges: clientsBy(yes, when(cmp('eq', F.clientName, 'Acme'))),
  ratedReads: clientsBy(byRating, yes),
};
const roleIds = Object.fromEntries(Object.keys(RULES).map((key) => [key, newId()]));
const idOf = (key: string): string => roleIds[key] as string;
/** Each role alone, and the pairs in which one role decides, breaks or proves what another gives. */
const HELD: string[][] = [
  ...Object.keys(RULES).map((key) => [key]),
  ['changes', 'ratedChanges'],
  ['changes', 'namedChanges'],
  ['changes', 'ratedReads'],
  ['changes', 'ratedReads', 'namedChanges'],
  ['open', 'secret'],
  ['linked', 'linkedRated'],
  ['linked', 'linkedHidden', 'computed'],
  ['changes', 'ratedChanges', 'open'],
];

const role = (id: string, key: string, rules: Record<string, unknown>, more = {}) =>
  object(id, 'role', key, { name: en(key), grants: {}, rules, ...more });
const admin = { grants: { manageMembers: true, customize: true } };
const objects = [
  type(CLIENT, 'x_client', F.clientName),
  field(F.clientName, CLIENT, 'x_cname', { type: 'text' }),
  field(F.rating, CLIENT, 'x_rating', { type: 'number' }),
  type(JOB, 'x_job', F.name),
  field(F.name, JOB, 'x_name', { type: 'text' }),
  field(F.state, JOB, 'x_state', { type: 'text' }),
  field(F.secret, JOB, 'x_secret', { type: 'number', tags: ['secret'] }),
  field(F.double, JOB, 'x_double', { type: 'number', computed: { formula: 'x_secret * 2' } }),
  field(F.client, JOB, 'x_client_ref', { ...toClient(), indexed: true }),
  field(F.clients, JOB, 'x_client_refs', toClient('multiReference')),
  field(F.hiddenClient, JOB, 'x_hidden_ref', toClient()),
  field(F.rated, JOB, 'x_rated', {
    type: 'number',
    computed: { formula: 'x_client_ref.x_rating', stored: true },
  }),
  role(
    BOSS,
    'x_boss',
    {
      [JOB]: {
        read: when(cmp('ne', F.state, 'sealed')),
        fields: { [F.hiddenClient]: 'hidden' },
      },
      [CLIENT]: {
        read: when(cmp('ne', F.clientName, 'Unseen')),
        fields: { [F.rating]: 'hidden' },
      },
    },
    { ...admin, tagRules: { secret: 'hidden' } },
  ),
  role(ALL, 'x_all', { [JOB]: { read: yes }, [CLIENT]: { read: yes } }, admin),
  ...Object.entries(RULES).map(([key, rules]) => role(idOf(key), `x_${key.toLowerCase()}`, rules)),
];

interface Page {
  members: Viewer[];
  nextCursor: string | null;
}
let ws: Workspace;
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
const boss = () => ws.members.admin;
const all = () => ws.members.limited;
/** The members asked about, each with the roles of `HELD` at the same place. */
const people: string[] = [];
const clients = { acme: '', beta: '', unseen: '' };
const jobs: string[] = [];

type Headers = Record<string, string>;
const call = async (path: string, input: unknown, headers: Headers = {}, m = boss()) =>
  callAs(app, { host: ws.host, cookie: m.session.cookie, headers }, path, input);
const accessOf = (userId: string | null) =>
  accessFor({
    tenantId: ws.tenantId,
    user: { id: userId as string },
    features: [],
    db: ws.db,
    actor: { ...actor, userId },
  });
let system: RecordStore;
const change = async (typeId: string, id: string, values: Record<string, unknown>) => {
  const row = await system.get(typeId, id);
  await system.update(typeId, id, { expectedVersion: row?.version, values } as never);
};
const readableBy = async (userId: string, id: string): Promise<boolean> => {
  const { store } = await accessOf(userId);
  return (await store.allows(JOB, 'read')) && (await store.get(JOB, id)) !== null;
};

beforeAll(async () => {
  resetLoaderCaches();
  ws = await crmWorkspace('standard', objects);
  await overrideFeatures(ws.tenantId, { 'access.explain': true, 'builder.role_preview': true });
  await setUserRoles(ws.db, actor, boss().userId, [BOSS]);
  await setUserRoles(ws.db, actor, all().userId, [ALL]);
  for (const [i, keys] of HELD.entries()) {
    const userId = await findOrCreateUser(`worlds-${i}-${ws.tenantId.slice(-8)}@example.test`);
    await addOrganizationMember(ws.tenantId, userId);
    await setUserRoles(ws.db, actor, userId, keys.map(idOf));
    people.push(userId);
  }
  resetLoaderCaches();
  const { schema } = await accessOf(boss().userId);
  system = createRecordStore({ db: ws.db, schema, policy: systemPolicy(), actor });
  const client = async (name: string) =>
    (await system.create(CLIENT, { values: { [F.clientName]: name, [F.rating]: 1 } })).id;
  clients.acme = await client('Acme');
  clients.beta = await client('Beta');
  clients.unseen = await client('Unseen');
  for (const [state, ref] of [
    ['open', clients.acme],
    ['waiting', clients.acme],
    ['waiting', clients.beta],
    ['waiting', clients.unseen],
    ['sealed', clients.acme],
  ] as const) {
    const values = {
      [F.name]: state,
      [F.state]: state,
      [F.secret]: 1,
      [F.client]: ref,
      [F.clients]: [clients.beta, clients.unseen],
      [F.hiddenClient]: clients.beta,
    };
    jobs.push((await system.create(JOB, { values })).id);
  }
}, 180_000);
afterAll(() => resetLoaderCaches());
afterEach(() => vi.restoreAllMocks());

/** Everything the admin may not see, low or high; what they may see is the same. */
async function world(high: boolean): Promise<void> {
  const rating = high ? 5 : 1;
  for (const id of [clients.acme, clients.beta]) await change(CLIENT, id, { [F.rating]: rating });
  // The admin reads this client in neither world.
  await change(CLIENT, clients.unseen, { [F.rating]: rating });
  for (const id of jobs) {
    await change(JOB, id, {
      [F.secret]: high ? 50 : 1,
      [F.hiddenClient]: high ? clients.acme : clients.beta,
    });
  }
  await system.recompute(JOB, jobs);
}

const preview = (...ids: string[]): Headers => ({
  'x-config-preview': 'live',
  ...(ids.length > 0 ? { 'x-config-preview-roles': ids.join(',') } : {}),
});

describe('what an admin may not see', () => {
  it('changes no word, count, order or cursor of access.viewers and access.explain', async () => {
    const look = async () => {
      const said = new Map<string, string>();
      const truth: boolean[] = [];
      const verdicts: (boolean | null)[] = [];
      for (const [j, recordId] of jobs.entries()) {
        const previews = [{}, preview(), preview(BOSS), preview(idOf('open')), preview(ALL)];
        for (const [h, headers] of previews.entries()) {
          let cursor: string | null = null;
          for (let page = 0; page < 9; page += 1) {
            const input = { typeId: JOB, recordId, limit: 7, ...(cursor ? { cursor } : {}) };
            const res = await call('access.viewers', input, headers);
            said.set(`viewers ${j} ${h} ${page}`, JSON.stringify(res));
            if (res.status !== 200) break;
            const { members, nextCursor } = res.data as Page;
            for (const m of h === 0 ? members : []) {
              if (!people.includes(m.userId)) continue;
              const reads = await readableBy(m.userId, recordId);
              truth.push(reads);
              verdicts.push(m.visible);
              // Whatever is said is true.
              if (m.visible !== null) expect(m.visible, `${j} ${m.userId}`).toBe(reads);
              if (m.visible === false) expect(m.roleIds).toEqual([]);
            }
            cursor = nextCursor;
            if (cursor === null) break;
          }
        }
        for (const userId of people) {
          const res = await call('access.explain', { userId, typeId: JOB, recordId });
          said.set(`explain ${j} ${userId}`, JSON.stringify(res));
        }
      }
      return { said, truth, verdicts };
    };
    await world(false);
    const low = await look();
    await world(true);
    const high = await look();
    expect([...high.said.keys()]).toEqual([...low.said.keys()]);
    for (const [key, text] of low.said) expect(high.said.get(key), key).toBe(text);
    // Worth something only when the members' own requests differ and every verdict came up.
    expect(low.truth.filter((t, i) => t !== high.truth[i]).length).toBeGreaterThan(20);
    for (const verdict of [true, false, null]) {
      expect(low.verdicts.filter((v) => v === verdict).length).toBeGreaterThan(10);
    }
    const text = [...low.said.values()].join();
    for (const id of [F.secret, F.double, F.rated, F.rating, F.hiddenClient, clients.unseen]) {
      expect(text).not.toContain(id);
    }
    // The control: who sees everything is told all of it, computed fields and links included.
    for (const recordId of jobs) {
      let cursor: string | null = null;
      do {
        const input = { typeId: JOB, recordId, ...(cursor ? { cursor } : {}) };
        const res = await call('access.viewers', input, {}, all());
        const page = res.data as Page;
        for (const m of page.members.filter((x) => people.includes(x.userId))) {
          expect(m.visible).toBe(await readableBy(m.userId, recordId));
        }
        cursor = page.nextCursor;
      } while (cursor !== null);
    }
  }, 240_000);

  it('says the same of a client the admin cannot read once it is in the trash', async () => {
    const [, , , job] = jobs as [string, string, string, string];
    const looks: string[] = [];
    const truths: boolean[][] = [];
    for (const deleted of [false, true]) {
      if (deleted) {
        const row = await system.get(CLIENT, clients.unseen);
        await system.remove(CLIENT, clients.unseen, { expectedVersion: row?.version } as never);
      }
      const page = await call('access.viewers', { typeId: JOB, recordId: job });
      expect(page.status).toBe(200);
      looks.push(JSON.stringify(page));
      truths.push(await Promise.all(people.map((id) => readableBy(id, job))));
    }
    expect(looks[1]).toBe(looks[0]);
    expect(truths[1]).not.toEqual(truths[0]);
    const row = await system.create(CLIENT, {
      values: { [F.clientName]: 'Unseen', [F.rating]: 5 },
    });
    clients.unseen = row.id;
    await change(JOB, job, { [F.client]: row.id });
  }, 60_000);
});

describe('a record that changes while it is judged', () => {
  const holderOf = (key: string) => people[HELD.findIndex((h) => h.join() === key)] as string;
  /** Runs `during` each time the members are listed, which is after the admin's look at the record. */
  const whileListed = async (during: (time: number) => Promise<void>) => {
    const { adapter } = await instanceOf(createAuth()).$context;
    const findMany = adapter.findMany.bind(adapter);
    let times = 0;
    vi.spyOn(adapter, 'findMany').mockImplementation((async (query: {
      model: string;
      sortBy?: { field: string };
    }) => {
      const rows = await findMany(query as never);
      if (query.model === 'member' && query.sortBy?.field === 'id') await during(++times);
      return rows;
    }) as never);
  };
  /** Every member's entry, over all pages. */
  const entries = async (recordId: string): Promise<Map<string, Viewer>> => {
    const found = new Map<string, Viewer>();
    let cursor: string | null = null;
    do {
      const input = { typeId: JOB, recordId, ...(cursor ? { cursor } : {}) };
      const res = await call('access.viewers', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as Page;
      for (const m of page.members) found.set(m.userId, m);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return found;
  };
  const job = () => jobs[1] as string;

  it('is judged anew when its link moves to a record the admin cannot see', async () => {
    const userId = holderOf('linkedOthers');
    await change(JOB, job(), { [F.client]: clients.acme });
    expect((await entries(job())).get(userId)).toMatchObject({ visible: false, roleIds: [] });
    await whileListed(async (time) => {
      if (time === 1) await change(JOB, job(), { [F.client]: clients.unseen });
    });
    // The member reads it now, by what is in a client the admin does not see.
    const now = (await entries(job())).get(userId);
    expect(await readableBy(userId, job())).toBe(true);
    expect(now).toMatchObject({ visible: null, roleIds: [] });
  }, 60_000);

  it('is judged anew when the linked record itself is taken out of the admin’s sight', async () => {
    const userId = holderOf('linkedOthers');
    await change(JOB, job(), { [F.client]: clients.acme });
    await whileListed(async (time) => {
      if (time === 2) await change(CLIENT, clients.acme, { [F.clientName]: 'Unseen' });
    });
    const now = (await entries(job())).get(userId);
    await change(CLIENT, clients.acme, { [F.clientName]: 'Acme' });
    expect(now).toMatchObject({ visible: null, roleIds: [] });
  }, 60_000);

  it('is not found when it leaves the admin’s sight, as one that never was', async () => {
    await whileListed(async (time) => {
      if (time === 1) await change(JOB, job(), { [F.state]: 'sealed' });
    });
    const gone = await call('access.viewers', { typeId: JOB, recordId: job() });
    vi.restoreAllMocks();
    expect(gone).toEqual(await call('access.viewers', { typeId: JOB, recordId: newId() }));
    expect(gone.status).toBe(404);
    await change(JOB, job(), { [F.state]: 'waiting' });
  }, 60_000);

  it('gives no answer while it keeps changing', async () => {
    await whileListed((time) => change(JOB, job(), { [F.name]: `name ${time}` }));
    const res = await call('access.viewers', { typeId: JOB, recordId: job() });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.data)).not.toContain('visible');
  }, 60_000);

  it('is judged anew by access.explain too', async () => {
    const userId = holderOf('linkedOthers');
    await change(JOB, job(), { [F.client]: clients.acme });
    const asker = await accessOf(boss().userId);
    let looks = 0;
    // The link moves right after the admin's first look at the linked client.
    const store: RecordStore = {
      ...asker.store,
      getMany: async (typeId, ids) => {
        const rows = await asker.store.getMany(typeId, ids);
        looks += 1;
        if (looks === 1) await change(JOB, job(), { [F.client]: clients.unseen });
        return rows;
      },
    };
    const said = await explainAccess({
      tenantId: ws.tenantId,
      db: ws.db,
      features: [],
      requestId: actor.requestId,
      asker: { ...asker, store },
      userId,
      typeId: JOB,
      recordId: job(),
    });
    expect(looks).toBeGreaterThan(1);
    expect(said?.record?.visible).toBeNull();
    for (const r of [...(said?.roles ?? []), said?.total]) {
      expect(r?.actions.find((a) => a.action === 'read')?.holds).toBeNull();
    }
  }, 60_000);
});
