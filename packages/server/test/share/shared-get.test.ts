// `screens.sharedGet` (step TAS5S11r) through the API: who may open a link, that each person gets
// their own view of the screen and nothing the sender wrote (docs/contracts/permissions.md §5.8),
// that whatever stands in the way is one answer, and that an opening is noted once a day. Screens
// are shared through `screens.share`; a row no call can make is written through `createShare`.
import { format } from 'node:util';
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode, ConfigObject } from '@erp/config';
import { AUDIT_LOG_SOURCE, type Json, platformApi, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { ROLE_VARS_MAX_IDS } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import type { ScreenContext } from '../../src/assistant/screens.ts';
import {
  createSsoSession,
  createSupportSession,
  removeOrganizationMember,
} from '../../src/auth/index.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { assessLead } from '../../src/inbox/leads/assess/assess.ts';
import { parseLeadSettings } from '../../src/inbox/leads/settings.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { makeScreenCopy } from '../../src/share/copy.ts';
import { openShared } from '../../src/share/open.ts';
import { createShare, type NewShare } from '../../src/share/store.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { addMembership } from '../../src/sso/membership.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { sql, unique } from '../auth/support.ts';
import { setHosting } from '../hosting/support.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { inTenant, accessOf as printAccessOf } from '../print/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import {
  auditOf,
  screenBlock as block,
  eventsOf,
  newCopy,
  newShare,
  opensOf,
  personActor,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const BRANCH = newId();
const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const allow = { allow: true };
const role = (id: string, key: string, rule: object, grants: Record<string, true> = {}) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants, rules: { [DEAL]: rule } },
  }) as ConfigObject;
/**
 * `placed` shows every field of the deals of the person's units, `everyDeal` every deal without its
 * amount. Who holds both sees the amount; from a person of more units than one condition may hold
 * the policy hides it, because it refuses `placed` for them (F-TAS10-1). `publisher` and `author`
 * may preview, each with a grant of the builder, and see no amount; `noClose` sees no closing date.
 */
const ROLE = {
  placed: newId(),
  everyDeal: newId(),
  own: newId(),
  publisher: newId(),
  author: newId(),
  noClose: newId(),
};
const noAmount = { read: allow, fields: { [AMOUNT]: 'hidden' } };
const objects = [
  {
    id: BRANCH,
    kind: 'field',
    key: 'x_open_branch',
    rev: 1,
    body: { typeId: DEAL, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
  } as ConfigObject,
  role(ROLE.placed, 'x_open_placed', {
    read: {
      allow: true,
      when: {
        v: 1,
        root: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] },
      },
    },
  }),
  role(ROLE.everyDeal, 'x_open_every', noAmount),
  role(ROLE.publisher, 'x_open_publisher', noAmount, { 'config.publish': true }),
  role(ROLE.author, 'x_open_author', noAmount, { 'config.edit.pages': true }),
  role(ROLE.noClose, 'x_open_no_close', { read: allow, fields: { [CLOSE]: 'hidden' } }),
  role(ROLE.own, 'x_open_own', {
    read: {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
    },
  }),
];

const SHARING = { 'assistant.share': true, 'assistant.screens': true };
const OWNER_NAME = 'Olive Owner';
let ws: Workspace;
let other: Workspace;
/** Whose features, stage and members a test changes. */
let changed: Workspace;
/** A role that is changed counts at the next call. */
const newApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const app = newApp();

const seed = { userId: null, staffId: null, requestId: 'shared-get-test' };
/** The access of a member, as a request of theirs has it. */
const accessOf = async (userId: string) => {
  const found = await recipientAccess(ws.db, ws.tenantId, userId, newId(), null, {
    roles: createRoleCache(),
  });
  if (!found) throw new Error('no access');
  return found.access;
};
const featuresOf = async () => (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
const hold = (userId: string, roleIds: string[]) => setUserRoles(ws.db, seed, userId, roleIds);

beforeAll(async () => {
  [ws, other, changed] = [
    await crmWorkspace('standard', objects),
    await crmWorkspace(),
    await crmWorkspace(),
  ];
  await overrideFeatures(ws.tenantId, {
    ...SHARING,
    'api.keys': true,
    'signin.sso': true,
    builder: true,
    [ROLE_PREVIEW_FEATURE]: true,
  });
  for (const w of [other, changed]) await overrideFeatures(w.tenantId, SHARING);
  // Before the first call: the names of the members are kept for 30 seconds.
  await sql('update auth."user" set name = $2 where id = $1::uuid', [
    ws.members.admin.userId,
    OWNER_NAME,
  ]);
  const { viewer } = ws.members;
  await hold(viewer.userId, [ROLE.placed, ROLE.everyDeal]);
  await inTenant(
    ws.tenantId,
    `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id)
     select $1::uuid, $2::uuid, gen_random_uuid() from generate_series(1, $3::int)`,
    [ws.tenantId, viewer.userId, ROLE_VARS_MAX_IDS + 1],
  );
}, 240_000);
afterEach(() => {
  vi.restoreAllMocks();
});

// ---------- screens ----------

/** A heading without a text and the blocks under it, so that only a block can be missing. */
const screenOf = (...children: BlockNode[]): ScreenDoc => ({
  format: 1,
  title: '',
  root: block('text', { text: {} }, { children }),
});
const list = (more: Record<string, unknown> = {}, ...fields: string[]) =>
  block('list', { typeId: DEAL, columns: [NAME, ...fields].map((field) => ({ field })), ...more });
const count = (typeId: string, more: Record<string, unknown> = {}) =>
  block('figure', { typeId, measure: { fn: 'count' }, ...more });
const sum = (field: string) => block('figure', { typeId: DEAL, measure: { fn: 'sum', field } });
const where = (op: string, field: string, value: unknown) => ({
  v: 1,
  root: { op, left: { field }, right: { value } },
});
/** Five parts: one everybody sees, three that need the amount and one that needs companies. */
const mixed = () =>
  screenOf(
    list({}, AMOUNT),
    sum(AMOUNT),
    list({ sort: [{ field: AMOUNT, dir: 'desc' }] }),
    count(COMPANY),
    count(DEAL),
  );
const partsOf = (screen: ScreenDoc | null) =>
  screen?.root.children?.map(({ type, settings }) => ({ type, settings }));
const BARE = [
  { type: 'list', settings: { typeId: DEAL, columns: [{ field: NAME }] } },
  { type: 'figure', settings: { typeId: DEAL, measure: { fn: 'count' } } },
];

// ---------- calls ----------

interface Session {
  session: { cookie: string };
}
interface Opened {
  title: string;
  owner: { id: string; name: string };
  mine: boolean;
  screen: ScreenDoc | null;
  removed: number;
  expiresAt: string;
}
interface Options {
  on?: Workspace;
  through?: ReturnType<typeof testApp>;
  headers?: Record<string, string>;
}
async function call(
  as: Session | null,
  procedure: string,
  json: unknown,
  { on = ws, through = app, headers = {} }: Options = {},
) {
  const res = await through.fetch(
    new Request(`https://${on.host}/api/rpc/${procedure.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${on.host}`,
        ...(as ? { cookie: as.session.cookie } : {}),
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json }),
    }),
  );
  const text = await res.text();
  return { status: res.status, text, data: (JSON.parse(text) as { json: unknown }).json };
}
const get = (as: Session | null, id: string, options?: Options) =>
  call(as, 'screens.sharedGet', { id }, options);
async function opened(as: Session, id: string, options?: Options) {
  const res = await get(as, id, options);
  expect(res.status, res.text).toBe(200);
  return { ...(res.data as Opened), text: res.text };
}
async function notFound(as: Session, id: string, options?: Options): Promise<string> {
  const res = await get(as, id, options);
  expect(res.status, res.text).toBe(404);
  expect(res.data).toMatchObject({ code: 'NOT_FOUND' });
  return res.text;
}
/** Shares a screen as a link through the API; its id. */
async function share(
  as: Session,
  screen: ScreenDoc,
  input: Record<string, unknown> = {},
  options?: Options,
): Promise<string> {
  const json = { screen, to: 'link', kind: 'link', commandId: newId(), ...input };
  const res = await call(as, 'screens.share', json, options);
  expect(res.status, res.text).toBe(200);
  return (res.data as { id: string }).id;
}
/** A share as it stands in the table, whatever it holds. */
const written = async (m: Member, over: Partial<NewShare>, now?: Date, on = ws) =>
  (await createShare(on.db, personActor(m.userId), newShare(over), now ? { now } : {})).id;
const stored = (screen: ScreenDoc) => screen as unknown as Json;
const revoke = (as: Session, id: string, options?: Options) =>
  call(as, 'screens.sharedRevoke', { id }, options);
const openingsOf = async (id: string, on = ws) =>
  (await auditOf(on.tenantId, id)).filter((a) => a.action === 'screen.share_open');
/** Nobody's opening of the share was noted: no row, no audit row and no event. */
const notNoted = async (id: string, on = ws) => {
  expect(await opensOf(on.tenantId, id)).toEqual([]);
  expect(await openingsOf(id, on)).toEqual([]);
  const topics = (await eventsOf(on.tenantId, id)).map((e) => e.topic);
  expect(topics).not.toContain('screen.share_open');
};
/** Who an audit row of an opening names: the member, and the staff member of a support session. */
const openersOf = (id: string) =>
  inTenant<{ user: string; staff: string | null }>(
    ws.tenantId,
    `select actor_user_id::text as user, actor_staff_id::text as staff from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and object_id = $2 and action = 'screen.share_open'`,
    [ws.tenantId, id],
  );
const supportOf = async (m: Member) => {
  const handoff = await redeemedSupportHandoff(m.userId, ws.tenantId);
  const made = await createSupportSession(m.userId, ws.tenantId, handoff.id, handoff.staffId);
  return {
    staffId: handoff.staffId,
    session: { cookie: made.setCookie.split(';')[0] as string },
  };
};
const setStage = (on: Workspace, daysLate: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [on.tenantId, daysLate === null ? null : new Date(Date.now() - daysLate * 86_400_000)],
    ),
  );

describe('screens.sharedGet', () => {
  it('gives the owner their screen with their own words, and notes no opening', async () => {
    const { admin } = ws.members;
    const screen = screenOf(count(DEAL, { label: { en: 'My caption' } }), sum(AMOUNT));
    screen.root.settings.text = { en: 'My heading' };
    const id = await share(admin, screen, { title: 'Our quarter' });
    const got = await opened(admin, id);
    expect(got).toMatchObject({ title: 'Our quarter', mine: true, removed: 0 });
    expect(got.owner).toEqual({ id: admin.userId, name: OWNER_NAME });
    expect(got.screen?.root.settings).toEqual({ text: { en: 'My heading' } });
    expect(partsOf(got.screen)).toEqual(partsOf(screen));
    expect(await opensOf(ws.tenantId, id)).toEqual([]);
    expect(await openingsOf(id)).toEqual([]);
  });

  it('gives a colleague the same parts without a word of the sender but the title', async () => {
    const { admin, sales } = ws.members;
    const screen = screenOf(count(DEAL, { label: { en: 'My caption' } }), list());
    const id = await share(admin, screen, { title: 'Our quarter', note: undefined });
    const got = await opened(sales, id);
    expect(got).toMatchObject({ title: 'Our quarter', mine: false, removed: 0 });
    expect(got.owner).toEqual({ id: admin.userId, name: OWNER_NAME });
    expect(got.screen?.title).toBe('');
    expect(partsOf(got.screen)).toEqual([...BARE].reverse());
    expect(got.text).not.toContain('My caption');
  });

  it('has no key beyond those of the contract, and never an address', async () => {
    const { admin, sales } = ws.members;
    const id = await share(admin, mixed(), {
      to: 'email',
      emails: ['ann@mail.test'],
      note: 'The secret note',
    });
    for (const m of [admin, sales]) {
      const { text, ...got } = await opened(m, id);
      const keys = ['expiresAt', 'mine', 'owner', 'removed', 'screen', 'title'];
      expect(Object.keys(got).sort()).toEqual(keys);
      expect(Object.keys(got.owner).sort()).toEqual(['id', 'name']);
      expect(Date.parse(got.expiresAt)).toBeGreaterThan(Date.now() + 89 * 86_400_000);
      for (const no of ['ann@mail.test', 'secret note', admin.email])
        expect(text).not.toContain(no);
    }
  });

  it('calls a sender without a name by none, not by their address', async () => {
    const { sales, limited } = ws.members;
    const got = await opened(limited, await share(sales, screenOf(list())));
    expect(got.owner).toEqual({ id: sales.userId, name: '' });
    expect(got.text).not.toContain(sales.email);
  });

  it('gives the catalog title for a link without a typed one', async () => {
    const { admin, sales } = ws.members;
    for (const title of [undefined, '  ']) {
      const id = await share(admin, screenOf(list()), { title });
      for (const m of [admin, sales]) expect((await opened(m, id)).title).toBe('Shared screen');
    }
  });

  it('says how many parts are missing for the person who asks', async () => {
    const { admin, limited } = ws.members;
    const id = await share(admin, mixed());
    expect(await opened(admin, id)).toMatchObject({ removed: 0 });
    const got = await opened(limited, id);
    // The column, the sum, the list in its order and the count of companies.
    expect(got.removed).toBe(4);
    expect(partsOf(got.screen)).toEqual(BARE);
  });

  it('gives null when nothing is left for the person who asks', async () => {
    const { admin, limited } = ws.members;
    const screen = screenOf(sum(AMOUNT), count(COMPANY));
    screen.root.settings.text = { en: 'My heading' };
    const id = await share(admin, screen, { title: 'All gone' });
    const got = await opened(limited, id);
    expect(got).toMatchObject({ title: 'All gone', screen: null, mine: false });
    expect(got.owner.name).toBe(OWNER_NAME);
    expect(got.removed).toBeGreaterThanOrEqual(1);
    expect(got.text).not.toContain(AMOUNT);
  });

  it('goes by the rights of the moment, for a colleague', async () => {
    const id = await share(ws.members.admin, mixed());
    await hold(ws.mover.userId, [ROLE_IDS.admin]);
    expect(await opened(ws.mover, id)).toMatchObject({ removed: 0 });
    await hold(ws.mover.userId, [LIMITED_ROLE]);
    const after = await opened(ws.mover, id);
    expect(after.removed).toBe(4);
    expect(after.text).not.toContain(AMOUNT);
  });

  it('goes by the rights of the moment for the owner too, who keeps their own words', async () => {
    await hold(ws.mover.userId, [ROLE_IDS.admin]);
    const screen = screenOf(sum(AMOUNT), count(DEAL, { label: { en: 'My caption' } }));
    const id = await share(ws.mover, screen);
    expect(await opened(ws.mover, id)).toMatchObject({ mine: true, removed: 0 });
    await hold(ws.mover.userId, [LIMITED_ROLE]);
    const after = await opened(ws.mover, id);
    expect(after).toMatchObject({ mine: true, removed: 1 });
    expect(partsOf(after.screen)).toEqual([
      {
        type: 'figure',
        settings: { typeId: DEAL, measure: { fn: 'count' }, label: { en: 'My caption' } },
      },
    ]);
    expect(after.text).not.toContain(AMOUNT);
  });

  it('notes an opening once a person and day, however often it is opened', async () => {
    const { admin, sales, limited } = ws.members;
    const id = await share(admin, screenOf(list()));
    for (const m of [sales, admin, sales, limited, sales]) await opened(m, id);
    const seen = (await opensOf(ws.tenantId, id)).map((o) => o.user_id);
    expect(seen.sort()).toEqual([sales.userId, limited.userId].sort());
    const audits = await openingsOf(id);
    expect(audits.map((a) => a.actor)).toEqual([sales.userId, limited.userId]);
    expect(audits.map((a) => a.detail)).toEqual([{ shareId: id }, { shareId: id }]);
  });

  it('answers when the opening cannot be noted, and logs the code alone', async () => {
    const { admin, sales } = ws.members;
    const id = await share(admin, screenOf(list()), { title: 'Quokka title' });
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      lines.push(format(...args));
    });
    const stop = registerPreCommitCheck(async (change) => {
      if (change.action === 'screen.share_open') {
        throw Object.assign(new Error('Quokka title in a message'), { code: 'E_TEST' });
      }
    });
    const got = await opened(sales, id).finally(stop);
    expect(got).toMatchObject({ title: 'Quokka title', removed: 0 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('screens.share_open_not_noted');
    expect(lines[0]).toContain('E_TEST');
    expect(lines[0]).not.toContain('Quokka');
    expect(await opensOf(ws.tenantId, id)).toEqual([]);
  });

  it('while the workspace moves: shown with an opening of the day, else later, and noted then', async () => {
    const { admin, sales, limited } = ws.members;
    const id = await share(limited, screenOf(list()));
    await opened(sales, id);
    await setHosting(ws.tenantId, 'read_only');
    try {
      // The second opening of the day writes nothing, and the owner's is never noted.
      for (const m of [sales, limited]) expect((await opened(m, id)).removed).toBe(0);
      const refused = await get(admin, id);
      expect(refused.status, refused.text).toBe(503);
      expect(refused.data).toMatchObject({ code: 'TENANT_MOVING' });
      expect(refused.text).not.toContain(DEAL);
    } finally {
      await setHosting(ws.tenantId, null);
    }
    expect((await openingsOf(id)).map((a) => a.actor)).toEqual([sales.userId]);
    await opened(admin, id);
    expect((await openingsOf(id)).map((a) => a.actor)).toEqual([sales.userId, admin.userId]);
    const topics = (await eventsOf(ws.tenantId, id)).map((e) => e.topic);
    expect(topics.filter((topic) => topic === 'screen.share_open')).toHaveLength(2);
  });

  it('is one NOT_FOUND, whatever stands in the way', async () => {
    const { admin, sales } = ws.members;
    const day = 86_400_000;
    const link = { screen: stored(screenOf(list())) };
    const leaver = personActor();
    const back = await share(admin, screenOf(list()));
    expect((await revoke(admin, back)).status).toBe(200);
    const foreign = await written(other.members.admin, link, undefined, other);
    const ways: Record<string, string> = {
      unknown: newId(),
      'no UUID': 'no id',
      "another tenant's": foreign,
      'a copy': await written(admin, newCopy(link)),
      expired: await written(admin, link, new Date(Date.now() - 91 * day)),
      'taken back': back,
      'an owner who is no member': (await createShare(ws.db, leaver, newShare(link))).id,
    };
    expect(Object.keys(ways)).toHaveLength(7);
    const bodies = new Set<string>();
    for (const id of Object.values(ways)) bodies.add(await notFound(sales, id));
    // The owner of a link that ended is told no more than anybody else.
    for (const id of [back, ways.expired as string]) bodies.add(await notFound(admin, id));
    expect(bodies.size).toBe(1);
    for (const [way, id] of Object.entries(ways)) if (way !== 'no UUID') await notNoted(id);
    await notNoted(foreign, other);
  });

  it('counts a revocation at the next request', async () => {
    const { admin, sales } = ws.members;
    const id = await share(admin, screenOf(list()));
    await opened(sales, id);
    expect((await revoke(admin, id)).status).toBe(200);
    expect(await notFound(sales, id)).toBe(await notFound(sales, newId()));
    expect(await openingsOf(id)).toHaveLength(1);
  });

  it('is NOT_FOUND without assistant.share and without assistant.screens, for every id', async () => {
    const { admin, sales } = changed.members;
    const id = await share(admin, screenOf(list()), {}, { on: changed, through: newApp() });
    const unknown = await notFound(sales, newId(), { on: changed, through: newApp() });
    for (const missing of Object.keys(SHARING)) {
      await overrideFeatures(changed.tenantId, { ...SHARING, [missing]: false });
      const on = { on: changed, through: newApp() };
      const answers = [await notFound(admin, id, on), await notFound(sales, id, on)];
      const never = await notFound(sales, newId(), on);
      expect(answers).toEqual([never, never]);
      if (missing === 'assistant.screens') expect(never).toBe(unknown);
    }
    await overrideFeatures(changed.tenantId, SHARING);
    await opened(sales, id, { on: changed, through: newApp() });
  });

  it('answers in the read-only stage of an unpaid workspace, and notes the opening', async () => {
    const { admin, limited } = changed.members;
    const id = await share(admin, mixed(), {}, { on: changed, through: newApp() });
    await setStage(changed, 15);
    const through = newApp();
    const made = await call(
      admin,
      'screens.share',
      { screen: mixed(), to: 'link', kind: 'link', commandId: newId() },
      { on: changed, through },
    );
    expect(made.data).toMatchObject({ code: 'TENANT_READ_ONLY' });
    const got = await opened(limited, id, { on: changed, through }).finally(() =>
      setStage(changed, null),
    );
    expect(got.removed).toBe(4);
    expect(await opensOf(changed.tenantId, id)).toHaveLength(1);
  });

  it('is null and one part missing for a stored screen that has no longer its shape', async () => {
    const { admin, sales } = ws.members;
    const broken: Json[] = [
      {},
      'a text',
      { format: 2, title: '', root: null },
      { format: 1, title: '', root: { id: newId(), type: 'figure', v: 1, settings: { a: 1 } } },
      { format: 1, title: '', root: { id: newId(), type: 'text', v: 1, settings: {} } },
      { format: 1, title: '', root: { id: newId(), type: 'gone', v: 1, settings: {} } },
    ];
    for (const screen of broken) {
      const id = await written(admin, { screen });
      for (const m of [admin, sales]) {
        const got = await opened(m, id);
        expect(got, JSON.stringify(screen)).toMatchObject({ screen: null, removed: 1 });
      }
    }
  });

  it('throws an error of the record store on, instead of an empty screen', async () => {
    const { admin } = ws.members;
    const access = await accessOf(admin.userId);
    const failing = Object.assign(Object.create(access.store), {
      getMany: () => Promise.reject(new Error('the store is away')),
    }) as ScreenContext['store'];
    const ctx = { ...access, features: await featuresOf(), store: failing };
    const names = screenOf(count(DEAL, { filter: where('eq', 'id', newId()) }));
    await expect(openShared(ctx, stored(names), false)).rejects.toThrow('the store is away');
  });

  it('opens for a support session as for its member, and notes who of the staff it was', async () => {
    const { admin, limited } = ws.members;
    const id = await share(admin, mixed());
    const support = await supportOf(limited);
    const got = await opened(support, id);
    expect(got).toMatchObject({ mine: false, removed: 4 });
    expect(partsOf(got.screen)).toEqual(BARE);
    expect(await openersOf(id)).toEqual([{ user: limited.userId, staff: support.staffId }]);
  });

  it('takes a support session of the owner for the owner, and notes no opening', async () => {
    const { admin } = ws.members;
    const id = await share(admin, screenOf(count(DEAL, { label: { en: 'My caption' } })));
    const got = await opened(await supportOf(admin), id);
    expect(got).toMatchObject({ mine: true, removed: 0 });
    expect(got.text).toContain('My caption');
    await notNoted(id);
  });

  /** Without its ids, which are made anew for each answer. */
  const seenOf = ({ screen, text: _, ...rest }: Awaited<ReturnType<typeof opened>>) => ({
    ...rest,
    parts: partsOf(screen),
  });
  /** `screens.share` refuses the caller because of the preview: so the header is honoured. */
  const previewed = async (headers: Record<string, string>) => {
    const json = { screen: screenOf(list()), to: 'link', kind: 'link', commandId: newId() };
    const res = await call(ws.mover, 'screens.share', json, { headers });
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'screen', code: 'share_preview' }] },
    });
  };

  it.each([
    ['1', 'publisher'],
    ['live', 'publisher'],
    ['1', 'author'],
    ['live', 'author'],
  ] as const)(
    'opens no more in the preview %s with the role %s, and notes it',
    async (mode, who) => {
      await hold(ws.mover.userId, [ROLE[who]]);
      const headers = { [PREVIEW_HEADER]: mode };
      await previewed(headers);
      const id = await share(ws.members.admin, mixed());
      const got = await opened(ws.mover, id, { headers });
      // Before the request without the header, which would note the day too.
      expect(await openersOf(id)).toEqual([{ user: ws.mover.userId, staff: null }]);
      expect(await opensOf(ws.tenantId, id)).toHaveLength(1);
      expect(got.removed).toBe(4);
      expect(partsOf(got.screen)).toEqual(BARE);
      expect(got.text).not.toContain(AMOUNT);
      expect(seenOf(got)).toEqual(seenOf(await opened(ws.mover, id)));
    },
  );

  it('opens no more in a preview as the roles of an admin, and notes it', async () => {
    await hold(ws.mover.userId, [ROLE.publisher]);
    const asAdmin = { [PREVIEW_ROLES_HEADER]: ROLE_IDS.admin };
    const rolesWith = async (headers: Record<string, string>) => {
      const res = await call(ws.mover, 'config.resolved', undefined, { headers });
      expect(res.status, res.text).toBe(200);
      return (res.data as { config: { heldRoleIds: string[] } }).config.heldRoleIds;
    };
    for (const mode of ['1', 'live']) {
      const headers = { [PREVIEW_HEADER]: mode, ...asAdmin };
      await previewed(headers);
      expect(await rolesWith(headers)).toEqual([ROLE_IDS.admin]);
      expect(await rolesWith({ [PREVIEW_HEADER]: mode })).toEqual([ROLE.publisher]);
      const id = await share(ws.members.admin, mixed());
      const got = await opened(ws.mover, id, { headers });
      expect(await openersOf(id)).toEqual([{ user: ws.mover.userId, staff: null }]);
      expect(got.removed).toBe(4);
      expect(partsOf(got.screen)).toEqual(BARE);
      expect(got.text).not.toContain(AMOUNT);
      expect(seenOf(got)).toEqual(seenOf(await opened(ws.mover, id)));
    }
  });

  it('gives the owner their own screen in a preview too, and notes no opening', async () => {
    const { admin } = ws.members;
    const id = await share(admin, mixed());
    for (const mode of ['1', 'live']) {
      const got = await opened(admin, id, { headers: { [PREVIEW_HEADER]: mode } });
      expect(got).toMatchObject({ mine: true, removed: 0 });
    }
    await notNoted(id);
  });

  it('is refused to a caller who is not signed in here', async () => {
    const id = await share(ws.members.admin, screenOf(list()));
    for (const as of [null, other.members.admin]) {
      const res = await get(as, id);
      expect(res.status, res.text).toBe(401);
      expect(res.text).not.toContain(id);
    }
  });

  it('who may open: no API key, however much its role may read', async () => {
    const { admin } = ws.members;
    const id = await share(admin, screenOf(list()), { title: 'Quokka title' });
    const { key } = await keyFor(ws, ROLE_IDS.admin);
    // The key is good.
    expect((await v1(app, ws.host, key, 'records/list', { typeId: DEAL })).status).toBe(200);
    const publicly = await v1(app, ws.host, key, 'screens/sharedGet', { id });
    const unknown = await v1(app, ws.host, key, 'screens/nothing', { id });
    expect(publicly.status).toBe(404);
    expect(publicly.body).toEqual(unknown.body);
    const rpc = await get(null, id, { headers: { authorization: `Bearer ${key}` } });
    expect(rpc.status).toBe(401);
    for (const text of [JSON.stringify(publicly.body), rpc.text]) {
      for (const no of ['Quokka', OWNER_NAME, admin.userId, id]) expect(text).not.toContain(no);
    }
    await notNoted(id);
  });

  it('is refused to a person who is signed in to the customer portal only', async () => {
    const id = await share(changed.members.admin, screenOf(list()), {}, { on: changed });
    const email = `${unique('customer')}@example.test`;
    await seedPortalUser({ tenantId: changed.tenantId, email });
    const portalHost = portalHostFor(changed.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, portalHost);
    // The session is good, where it belongs.
    const portal = portalApp().as({ cookie }, portalHost);
    expect((await portal.call('portal.me')).status).toBe(200);
    const res = await get({ session: { cookie } }, id, { on: changed });
    expect(res.status, res.text).toBe(401);
    expect(res.data).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect((await portal.call('screens.sharedGet', { id })).status).toBe(404);
    await notNoted(id, changed);
  });

  it('who may open: a colleague who came in by company sign-on, as after any sign-in', async () => {
    const { admin, limited } = ws.members;
    const connection = await saveSsoConnection(
      ws.db,
      seed,
      {
        protocol: 'saml',
        name: 'Company',
        status: 'active',
        saml: {
          entityId: `urn:${unique('idp')}`,
          ssoUrl: 'https://idp.test/saml',
          certificates: [samlTestCredentials().certificate],
        },
      },
      (ids) => [...ids],
    );
    const made = await createSsoSession(limited.userId, ws.tenantId, ws.host, connection);
    const id = await share(admin, mixed(), { title: 'For all' });
    const signedOn = await opened(
      { session: { cookie: made.setCookie.split(';')[0] as string } },
      id,
    );
    const usual = await opened(limited, id);
    expect(seenOf(signedOn)).toEqual(seenOf(usual));
    expect(signedOn.removed).toBe(4);
    expect((await openingsOf(id)).map((a) => a.actor)).toEqual([limited.userId]);
  });

  it('who may open: nobody once the directory took the owner out, who is out as well', async () => {
    const { sales, viewer } = changed.members;
    const on = { on: changed };
    const id = await share(sales, screenOf(list()), {}, on);
    expect((await opened(viewer, id, on)).mine).toBe(false);
    // As `scim/provision.ts` does it.
    expect(await removeOrganizationMember(changed.tenantId, sales.userId)).not.toBeNull();
    await platformApi().signin_sessions_end_in_tenant(sales.userId, changed.tenantId);
    expect(await notFound(viewer, id, on)).toBe(await notFound(viewer, newId(), on));
    expect((await get(sales, id, on)).status).toBe(401);
  });

  it('opens again once the owner is made a member again, for what is left of its days', async () => {
    const { limited, viewer } = changed.members;
    const on = { on: changed };
    const id = await share(limited, screenOf(list()), {}, on);
    const before = await opened(viewer, id, on);
    expect(await removeOrganizationMember(changed.tenantId, limited.userId)).not.toBeNull();
    await notFound(viewer, id, on);
    expect(await addMembership(changed.tenantId, limited.userId)).toBe(true);
    const after = await opened(viewer, id, on);
    expect(after.expiresAt).toBe(before.expiresAt);
    expect(partsOf(after.screen)).toEqual(partsOf(before.screen));
  });
});

describe('TAS5 case 4', () => {
  it("tenant B's member with an id of A is told nothing, on either host", async () => {
    const id = await share(ws.members.admin, screenOf(list()), { title: 'Quokka title' });
    const b = other.members.admin;
    const inB = await notFound(b, id, { on: other });
    expect(inB).toBe(await notFound(b, newId(), { on: other }));
    const onA = await get(b, id);
    expect(onA.status).toBe(401);
    for (const text of [inB, onA.text]) expect(text).not.toContain('Quokka');
    expect((await revoke(b, id, { on: other })).status).toBe(404);
    expect(await opensOf(ws.tenantId, id)).toEqual([]);
    await opened(ws.members.sales, id);
  });

  it("A's colleague gets their own view: a record only the sender reads takes its part along", async () => {
    const { admin, sales } = ws.members;
    await hold(ws.mover.userId, [ROLE.own]);
    const made = await call(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Quokka deal', [STAGE]: 'lead' },
    });
    expect(made.status, made.text).toBe(200);
    const deal = (made.data as { id: string }).id;
    const about = (recordId: string) =>
      screenOf(
        block('detail', {
          typeId: DEAL,
          recordId: { value: recordId },
          sections: [{ fields: [NAME] }],
        }),
        count(DEAL, { filter: where('eq', 'id', recordId) }),
        list(),
      );
    const id = await share(admin, about(deal));
    expect(await opened(sales, id)).toMatchObject({ removed: 0 });
    const got = await opened(ws.mover, id);
    expect(got.removed).toBe(2);
    expect(partsOf(got.screen)).toEqual([BARE[0]]);
    expect(got.text).not.toContain(deal);
    // As for a record that never was.
    const never = await opened(ws.mover, await share(admin, about(newId())));
    expect(never.removed).toBe(2);
    expect(partsOf(never.screen)).toEqual(partsOf(got.screen));
  });

  it('a colleague cannot take the link back, and it goes on opening', async () => {
    const { admin, sales, limited } = ws.members;
    const id = await share(sales, screenOf(list()));
    const refused = [];
    for (const m of [admin, limited]) refused.push(await revoke(m, id));
    refused.push(await revoke(admin, newId()));
    expect(refused.map((r) => r.status)).toEqual([404, 404, 404]);
    expect(new Set(refused.map((r) => r.text)).size).toBe(1);
    await opened(limited, id);
  });
});

describe('TAS5 case 12', () => {
  const VALUE = 731_946_285;
  const money = { amount: VALUE, currency: 'EUR' };
  /** Nothing of the field, its value or its name in the whole answer. */
  const tellsNothing = (text: string) => {
    for (const no of [AMOUNT, String(VALUE), 'amount', 'EUR']) {
      expect(text.toLowerCase()).not.toContain(no.toLowerCase());
    }
  };

  it('a colleague without the record type: the part is missing and counted', async () => {
    const { admin, limited } = ws.members;
    const companyName = objectOf('field', 'name', COMPANY).id;
    const companies = block('list', { typeId: COMPANY, columns: [{ field: companyName }] });
    const id = await share(admin, screenOf(list(), count(COMPANY), companies, count(DEAL)));
    expect((await opened(admin, id)).removed).toBe(0);
    const got = await opened(limited, id);
    expect(got.removed).toBe(2);
    expect(partsOf(got.screen)).toEqual(BARE);
    for (const no of [COMPANY, companyName, 'compan']) {
      expect(got.text.toLowerCase()).not.toContain(no);
    }
  });

  it('a colleague without a field: the column and the sum are missing and counted', async () => {
    const { admin, limited } = ws.members;
    const id = await share(admin, screenOf(list({}, AMOUNT), sum(AMOUNT), count(DEAL)));
    const got = await opened(limited, id);
    expect(got.removed).toBe(2);
    expect(partsOf(got.screen)).toEqual(BARE);
    tellsNothing(got.text);
  });

  it('a filter on a hidden field takes the whole part along', async () => {
    const { admin, limited } = ws.members;
    const dear = { filter: where('gt', AMOUNT, money) };
    const id = await share(admin, screenOf(list(), count(DEAL, dear), list(dear), count(DEAL)));
    const mine = await opened(admin, id);
    expect(mine.text).toContain(String(VALUE));
    const got = await opened(limited, id);
    expect(got.removed).toBe(2);
    expect(partsOf(got.screen)).toEqual(BARE);
    tellsNothing(got.text);
  });

  it('a field only the policy hides is missing too, also where the configuration shows it', async () => {
    const { admin, viewer } = ws.members;
    const parts = screenOf(
      list({}, AMOUNT),
      sum(AMOUNT),
      list({ sort: [{ field: AMOUNT, dir: 'asc' }] }),
      count(DEAL, { filter: where('gt', AMOUNT, money) }),
      count(DEAL),
    );
    const id = await share(admin, parts);
    // The same roles in no unit show the amount: what hides it is the policy of this one person.
    await hold(ws.mover.userId, [ROLE.placed, ROLE.everyDeal]);
    const plain = await opened(ws.mover, id);
    // The filter goes for its typed amount alone.
    expect(plain.removed).toBe(1);
    expect(plain.text).toContain(AMOUNT);
    const got = await opened(viewer, id);
    expect(got.removed).toBe(4);
    expect(partsOf(got.screen)).toEqual(BARE);
    tellsNothing(got.text);

    // A request's configuration is narrowed to the policy. The cut does not lean on that.
    const { config } = await accessOf(ws.mover.userId);
    const shown = config.recordTypes.find((t) => t.id === DEAL)?.fields.map((f) => f.id);
    expect(shown).toContain(AMOUNT);
    const access = await accessOf(viewer.userId);
    expect(access.policy.types[DEAL]?.hidden).toContain(AMOUNT);
    const ctx = { ...access, config, features: await featuresOf() };
    const cut = await openShared(ctx, stored(parts), false);
    expect(cut.removed).toBe(4);
    expect(partsOf(cut.screen)).toEqual(BARE);
    tellsNothing(JSON.stringify(cut));
  });
});

describe('a shared list of leads (TINB4S08j)', () => {
  const LEAD = objectOf('record_type', 'lead').id;
  const field = (key: string) => objectOf('field', key, LEAD).id;
  const COLUMNS = ['name', 'phone', 'budget', 'score', 'reasons'].map(field);
  const HIDDEN = ['budget', 'score', 'urgency'].map(field);
  /** Reads every lead without its budget, its score and how urgent it is. */
  const NO_FIGURES = {
    ...role(newId(), 'x_open_lead_no_figures', {}),
    body: {
      name: { en: 'Leads without figures' },
      grants: {},
      rules: {
        [LEAD]: { read: allow, fields: Object.fromEntries(HIDDEN.map((f) => [f, 'hidden'])) },
      },
    },
  } as ConfigObject;
  const PHONE = '+15125550142';
  /** The budget, the minimum it is under and the score, as a screen or a paper may write them. */
  const VALUES = ['173946', '1739.46', '1,739.46', '200005', '2000.05', '2,000.05', '73.25'];
  const leads = (more: Record<string, unknown> = {}) =>
    block('list', { typeId: LEAD, columns: COLUMNS.map((f) => ({ field: f })), ...more });
  let own: Workspace;
  let on: Options;
  let reasons: string[];
  let leadId: string;

  beforeAll(async () => {
    own = await crmWorkspace('standard', [NO_FIGURES]);
    await overrideFeatures(own.tenantId, {
      ...SHARING,
      'records.csv': true,
      'inbox.core': true,
      'inbox.ai.leads': true,
    });
    on = { on: own };
    await setUserRoles(own.db, seed, own.mover.userId, [NO_FIGURES.id]);
    const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
    ({ reasons } = assessLead({
      settings: parseLeadSettings({
        budgetFloor: usd(200_005),
        budgetFloorAction: 'contact_later',
      }),
      facts: [{ key: 'budget', value: usd(173_946), confidence: 1, quote: 'My budget.' }],
    }));
    const made = await call(
      own.members.admin,
      'records.create',
      {
        typeId: LEAD,
        values: {
          [field('name')]: 'Quokka lead',
          [field('phone')]: PHONE,
          [field('budget')]: { amount: 173_946, currency: 'USD' },
          [field('score')]: 73.25,
          [field('urgency')]: 'high',
          [field('reasons')]: reasons.join('\n'),
          [field('status')]: 'new',
        },
      },
      on,
    );
    expect(made.status, made.text).toBe(200);
    leadId = (made.data as { id: string }).id;
  }, 60_000);

  /** Nothing in the whole answer of the lead, of a hidden field (its id, its name) or of a value. */
  const tellsNothing = (text: string) => {
    const names = ['budget', 'score', 'urgen', 'high', 'quokka', leadId, PHONE];
    for (const no of [...HIDDEN, ...names, ...VALUES]) {
      expect(text.toLowerCase(), no).not.toContain(no.toLowerCase());
    }
  };
  /**
   * The whole answer when the list is gone. What the sender typed as a heading goes for a colleague and
   * `screen` is null once no part is left; a heading without a text is a part, and stays, empty
   * (docs/contracts/permissions.md §5.8, `sharedGet` of contract/screens-shared.ts). That one part is
   * missing is told, and not which.
   */
  const withoutTheList = (screen: unknown) => ({
    title: 'Shared screen',
    owner: { id: own.members.admin.userId, name: '' },
    mine: false,
    expiresAt: expect.any(String),
    removed: 1,
    screen,
    text: expect.any(String),
  });
  const EMPTY_HEADING = {
    format: 1,
    title: '',
    root: { id: expect.any(String), type: 'text', v: 1, settings: { text: {} }, children: [] },
  };
  const headed = (screen: ScreenDoc) => {
    screen.root.settings.text = { en: 'Budget and score of the Quokka lead' };
    return screen;
  };

  /** What the renderer got for a copy of the shared list, made as the member `m` sees it now. */
  async function paperOf(m: Member) {
    const found = await printAccessOf(own, m.userId);
    const title = `Leads ${newId()}`;
    const { root } = screenOf(leads());
    await makeScreenCopy({
      db: own.db,
      tenantId: own.tenantId,
      userId: m.userId,
      access: found.access,
      features: (await platformApi().tenant_runtime(own.tenantId))?.features ?? [],
      screen: { title, root },
      title,
      lang: 'en',
      timeZone: 'UTC',
      deadline: Date.now() + 30_000,
    });
    // Another file may print at the same time: the title is this copy's alone.
    const [kept, ...more] = readFakePdfs().filter((pdf) => pdf.html.includes(title));
    expect(more).toEqual([]);
    return kept?.html ?? '';
  }

  it('is whole for who sees every field, and has no hidden field for who does not', async () => {
    const id = await share(own.members.admin, screenOf(leads()), {}, on);
    const all = await opened(own.members.sales, id, on);
    expect(all.removed).toBe(0);
    for (const column of COLUMNS) expect(all.text).toContain(column);

    const less = await opened(own.mover, id, on);
    // The columns of the budget and of the score.
    expect(less.removed).toBe(2);
    expect(partsOf(less.screen)).toEqual([
      {
        type: 'list',
        settings: {
          typeId: LEAD,
          columns: ['name', 'phone', 'reasons'].map((key) => ({ field: field(key) })),
        },
      },
    ]);
    tellsNothing(less.text);
  });

  it('is gone and counted for who does not see the field it is filtered by', async () => {
    const urgent = () => screenOf(leads({ filter: where('eq', field('urgency'), 'high') }));
    const id = await share(own.members.admin, urgent(), {}, on);
    const all = await opened(own.members.sales, id, on);
    expect(all.removed).toBe(0);
    expect(all.text).toContain(field('urgency'));
    const less = await opened(own.mover, id, on);
    expect(less).toEqual(withoutTheList(EMPTY_HEADING));
    tellsNothing(less.text);
    const under = await share(own.members.admin, headed(urgent()), {}, on);
    const gone = await opened(own.mover, under, on);
    expect(gone).toEqual(withoutTheList(null));
    tellsNothing(gone.text);
  });

  it('is nothing for who may not read leads, and is not found in another workspace', async () => {
    const id = await share(own.members.admin, screenOf(leads()), {}, on);
    const under = await share(own.members.admin, headed(screenOf(leads())), {}, on);
    for (const [shared, left] of [
      [under, null],
      [id, EMPTY_HEADING],
    ] as const) {
      const none = await opened(own.members.limited, shared, on);
      expect(none).toEqual(withoutTheList(left));
      tellsNothing(none.text);
      for (const told of [LEAD, ...COLUMNS, 'phone', 'reasons']) {
        expect(none.text).not.toContain(told);
      }
    }
    const elsewhere = { on: other };
    expect(await notFound(other.members.admin, id, elsewhere)).toBe(
      await notFound(other.members.admin, newId(), elsewhere),
    );
  });

  it('has no hidden value on paper, in the reasons neither', async () => {
    const all = await paperOf(own.members.sales);
    for (const shown of ['Quokka lead', '1,739.46', '73.25']) expect(all).toContain(shown);
    const less = await paperOf(own.mover);
    expect(less).toContain('Quokka lead');
    for (const value of VALUES) expect(less.includes(value), value).toBe(false);
    // The reasons are on it, and name the criterion without its value.
    expect(reasons.join(' ')).toContain('The budget is below');
    expect(less).toContain('The budget is below');
  });
});

describe('TAS5 case 18', () => {
  /** Eight letters at most, so that it fits into a language key too. */
  const MARK = 'quokka';
  const NUMBER = 73;
  const VALUE = 918_273_645;

  it('a list sorted by a hidden field is gone, whichever way it is sorted', async () => {
    const { admin, limited } = ws.members;
    const by = (...sort: [string, string][]) =>
      list({ sort: sort.map(([field, dir]) => ({ field, dir })) });
    const orders = [
      by([AMOUNT, 'asc']),
      by([AMOUNT, 'desc']),
      by([NAME, 'asc'], [AMOUNT, 'asc']),
      by([NAME, 'asc']),
    ];
    const id = await share(admin, screenOf(...orders));
    expect((await opened(ws.members.sales, id)).removed).toBe(0);
    const got = await opened(limited, id);
    expect(got.removed).toBe(3);
    expect(partsOf(got.screen)).toEqual([{ type: 'list', settings: orders[3]?.settings }]);
    expect(got.text).not.toContain(AMOUNT);
  });

  const DATE = '2031-07-19';
  const TIME = '2024-03-05T06:07:08.000Z';

  it('a filter with a typed date, a time or an option stays for who sees the field', async () => {
    const { admin, sales } = ws.members;
    const kept = [
      count(DEAL, { filter: where('eq', CLOSE, DATE) }),
      list({ filter: where('gte', 'createdAt', TIME) }),
      count(DEAL, { filter: where('eq', STAGE, 'lead') }),
    ];
    const got = await opened(sales, await share(admin, screenOf(...kept)));
    expect(got.removed).toBe(0);
    expect(partsOf(got.screen)).toEqual(kept.map(({ type, settings }) => ({ type, settings })));
    for (const value of [DATE, TIME]) expect(got.text).toContain(value);
  });

  it('the same date in a filter on a field hidden from the viewer takes its part along', async () => {
    await hold(ws.mover.userId, [ROLE.noClose]);
    const dated = { filter: where('eq', CLOSE, DATE) };
    const id = await share(
      ws.members.admin,
      screenOf(list(), count(DEAL, dated), list(dated), count(DEAL)),
    );
    const got = await opened(ws.mover, id);
    expect(got.removed).toBe(2);
    expect(partsOf(got.screen)).toEqual(BARE);
    for (const no of [DATE, CLOSE, 'close']) expect(got.text.toLowerCase()).not.toContain(no);
  });

  it('a marker word in every text of a screen is nowhere in the answer', async () => {
    const { admin, sales } = ws.members;
    const made = await call(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'A deal', [STAGE]: 'lead' },
    });
    const deal = (made.data as { id: string }).id;
    const words = (what: string) => ({ en: `${MARK} ${what}`, [`en-${MARK}`]: `${MARK} ${what}` });
    const tabs = block(
      'tabs',
      { tabs: [{ id: 'one', label: words('tab') }], variable: 'shown' },
      { slots: { one: [count(DEAL)] } },
    );
    const screen = {
      ...screenOf(
        count(DEAL, { label: words('caption') }),
        block('detail', {
          typeId: DEAL,
          recordId: { value: deal },
          sections: [{ title: words('section'), fields: [NAME] }],
        }),
        block('text', { text: words('text') }),
        tabs,
      ),
      title: `${MARK} title`,
    };
    screen.root.settings.text = words('heading');
    // Through the API, and as a row that still has the title no share keeps.
    const ids = [
      await share(admin, screen, { title: 'Typed when sharing', note: undefined }),
      await written(admin, { screen: stored(screen), title: 'Typed when sharing' }),
    ];
    for (const id of ids) {
      expect((await opened(admin, id)).text.split(MARK).length).toBeGreaterThan(8);
      const got = await opened(sales, id);
      expect(got.text.toLowerCase()).not.toContain(MARK);
      expect(got.title).toBe('Typed when sharing');
      expect(got.screen?.title).toBe('');
      // The heading and the text; the figure, the detail and the tabs stay without their words.
      expect(got.removed).toBe(2);
      const parts = partsOf(got.screen);
      expect(parts?.map((p) => p.type)).toEqual(['figure', 'detail', 'tabs']);
      expect(parts?.[0]?.settings).toEqual({ typeId: DEAL, measure: { fn: 'count' } });
      expect(parts?.[2]?.settings).toMatchObject({ tabs: [{ label: {} }] });
    }
  });

  it('a filter with a typed text takes its part along, whoever may read the field', async () => {
    const { admin, sales } = ws.members;
    const filters = [where('contains', NAME, MARK), where('eq', NAME, `${MARK} deal`)];
    const parts = filters.map((filter) => count(DEAL, { filter }));
    const id = await share(admin, screenOf(list(), ...parts, count(DEAL)));
    expect((await opened(admin, id)).text).toContain(MARK);
    const got = await opened(sales, id);
    expect(got.removed).toBe(2);
    expect(partsOf(got.screen)).toEqual(BARE);
    expect(got.text).not.toContain(MARK);
  });

  it('a value compared with no field takes its part along, beside whatever may stay', async () => {
    const { admin, sales } = ws.members;
    const value = (v: string) => ({ value: v });
    const loose = [
      { op: 'eq', left: value('Quokka'), right: value('b') },
      { op: 'empty', arg: value('Quokka') },
      { op: 'in', left: value('Quokka'), right: [value('a'), value('b')] },
      { op: 'not', arg: { op: 'startsWith', left: value('Quokka'), right: value('Q') } },
      { op: 'eq', left: value(admin.userId), right: { var: 'user.id' } },
    ];
    const may = where('eq', CLOSE, '2026-12-10').root;
    for (const node of loose) {
      const filter = { v: 1, root: { op: 'or', args: [may, node] } };
      const id = await share(admin, screenOf(count(DEAL, { filter }), count(DEAL)));
      // The owner has what they typed, so it was stored; an id nothing says the type of goes for all.
      const removed = JSON.stringify(node).includes(admin.userId) ? 1 : 0;
      expect(await opened(admin, id), JSON.stringify(node)).toMatchObject({ removed });
      const got = await opened(sales, id);
      expect(got.removed, JSON.stringify(node)).toBe(1);
      expect(partsOf(got.screen)).toEqual([
        { type: 'figure', settings: { typeId: DEAL, measure: { fn: 'count' } } },
      ]);
      expect(got.text).not.toContain('Quokka');
      expect(got.text).not.toContain('"filter"');
      expect(JSON.stringify(got.screen)).not.toContain(admin.userId);
    }
  });

  it('a text in the place of a date, a time or a yes or no is stored by nobody', async () => {
    const { admin } = ws.members;
    for (const field of [CLOSE, 'createdAt']) {
      for (const typed of ['Quokka', '2026-12-10 Quokka', '2026-12-10Quokka']) {
        for (const root of [
          { op: 'eq', left: { field }, right: { value: typed } },
          { op: 'eq', left: { value: typed }, right: { field } },
          { op: 'in', left: { field }, right: [{ value: typed }] },
        ]) {
          const screen = screenOf(count(DEAL, { filter: { v: 1, root } }));
          const input = { screen, to: 'link', kind: 'link', commandId: newId() };
          const res = await call(admin, 'screens.share', input);
          expect(res.data, JSON.stringify(root)).toMatchObject({
            code: 'VALIDATION',
            data: { issues: [{ code: 'filter' }] },
          });
          expect(res.text).not.toContain('Quokka');
        }
      }
    }
  });

  it('a filter with a typed number or amount of money takes its part along', async () => {
    const { admin, sales } = ws.members;
    const number = where('gt', PROBABILITY, NUMBER);
    const money = where('gt', AMOUNT, { amount: VALUE, currency: 'EUR' });
    const id = await share(
      admin,
      screenOf(list(), count(DEAL, { filter: number }), list({ filter: money }), count(DEAL)),
    );
    const mine = await opened(admin, id);
    expect(mine.text).toContain(String(VALUE));
    expect(JSON.stringify(partsOf(mine.screen))).toContain(`{"value":${NUMBER}}`);
    const got = await opened(sales, id);
    expect(got.removed).toBe(2);
    // The whole of what is left: no filter, so no number of it.
    expect(partsOf(got.screen)).toEqual(BARE);
    expect(got.text).not.toContain(String(VALUE));
  });
});
