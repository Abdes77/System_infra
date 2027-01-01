// A workspace whose inbox is bound, with leads and people of several roles, for the tests of the view
// `inbox.leads`: one role reads only some leads, one only those of its unit, three have fields of a
// lead hidden from them, one the text of messages, and one may read no message.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import { type InboxBindings, readBinding } from '../../src/inbox/binding.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { type Ask, prng } from './support.ts';

export const LEAD = objectOf('record_type', 'lead').id;
const field = (key: string) => objectOf('field', key, LEAD).id;
/** The status of a lead, no column of the view; it is hidden from `blind`. */
export const STATUS = field('status');
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const MESSAGE_TEXT = objectOf('field', 'body', MESSAGE).id;
export const FIELD = {
  name: field('name'),
  channels: field('channels'),
  lastChannel: field('last_channel'),
  lastMessagePreview: field('last_message_preview'),
  lastMessageAt: field('last_message_at'),
  assignee: field('assignee'),
} as const;
export type FieldColumn = keyof typeof FIELD;
export const CHANNELS = ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test'];

/** The tenant's own field: the unit a lead belongs to. */
const BRANCH = newId();
/** What a role may do with messages: read them whole, or without their text; none by a rule absent. */
const MESSAGES = { [MESSAGE]: { read: { allow: true } } };
const NO_TEXT = { [MESSAGE]: { read: { allow: true }, fields: { [MESSAGE_TEXT]: 'hidden' } } };
const role = (
  key: string,
  read: object,
  hidden: (FieldColumn | 'status')[] = [],
  messages: object = MESSAGES,
) =>
  ({
    id: newId(),
    kind: 'role',
    key: `x_${key}`,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: {
        [LEAD]: {
          read: { allow: true, ...read },
          fields: Object.fromEntries(
            hidden.map((name) => [name === 'status' ? STATUS : FIELD[name], 'hidden']),
          ),
        },
        ...messages,
      },
    },
  }) as ConfigObject;
const when = (root: object) => ({ when: { v: 1, root } });
const ROLES = {
  desk: role(
    'desk',
    when({ op: 'eq', left: { field: FIELD.lastChannel }, right: { value: 'email' } }),
    ['lastMessagePreview'],
  ),
  branch: role(
    'branch',
    when({ op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] }),
  ),
  blind: role('blind', {}, ['name', 'channels', 'assignee', 'status']),
  timeless: role('timeless', {}, ['lastMessageAt']),
  textless: role('textless', {}, [], NO_TEXT),
  messageless: role('messageless', {}, [], {}),
};

export interface Lead {
  id: string;
  version: number;
  /** By column, null for none, as the record holds them. */
  values: Record<FieldColumn, unknown>;
  unit: string | null;
  state: { unreadCount: number; lastInboundAt: string | null };
}
export interface InboxPerson {
  name: string;
  userId: string;
  ask: Ask;
  /** The columns hidden from them, in the order of the view. */
  hidden: (FieldColumn | 'unreadCount' | 'lastInboundAt')[];
  /** Whether a lead is theirs to read; absent for somebody who may read none. */
  reads?: (lead: Lead) => boolean;
}
export type PersonName = 'admin' | 'sales' | 'limited' | keyof typeof ROLES | 'support' | 'preview';

export interface InboxPlace {
  workspace: Workspace;
  people: Record<PersonName, InboxPerson>;
  leads: Lead[];
  bindings: InboxBindings;
  /** Runs a statement as the owner of the tables; `$1` is the tenant. */
  asOwner: (text: string, params?: unknown[]) => Promise<unknown[]>;
  /** The inbox bound to `bindings`; `{}` for one that is not set up. */
  bindTo: (bindings: object) => Promise<unknown>;
}

const actor = { userId: null, staffId: null, requestId: 'inbox-view-seed' };
const FIRST = ['Ann', 'ann', 'Åsa', 'Örjan', 'Zoë', 'محمد', 'Γιώργος', '100% "x"'];

/**
 * `count` random leads: often of the same time, of none, of nobody, or never written to. Some have a
 * `lastInboundAt` and no `lastMessageAt`: what arrives writes both, but the second is a field of the
 * record, which a person may empty, and the inbox may be bound to another field.
 */
export async function inboxPlace(seed: number, count: number): Promise<InboxPlace> {
  const app = testApp();
  const branch = {
    id: BRANCH,
    kind: 'field',
    key: 'x_branch',
    rev: 1,
    body: { typeId: LEAD, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
  } as ConfigObject;
  const workspace = await crmWorkspace('standard', [branch, ...Object.values(ROLES)]);
  const { db, tenantId, host, members } = workspace;
  await overrideFeatures(tenantId, { 'inbox.core': true, 'builder.role_preview': true });

  const unit = async (parentId: string | null, code: string) =>
    (await saveOrgUnit(db, actor, { parentId, kind: 'team', code, name: { en: code } })).id;
  const north = await unit(null, 'north');
  const city = await unit(north, 'city');
  const south = await unit(null, 'south');

  const asking =
    (session: TestSession, headers: Record<string, string> = {}): Ask =>
    async (procedure, input) => {
      const res = await app.fetch(
        new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${host}`,
            cookie: session.cookie,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      return { status: res.status, data: ((await res.json()) as { json: unknown }).json };
    };
  const join = async (name: keyof typeof ROLES) => {
    const email = `${unique(name)}@example.test`;
    const userId = await findOrCreateUser(email);
    await addOrganizationMember(tenantId, userId);
    await setUserRoles(db, actor, userId, [ROLES[name].id]);
    return { name, userId, email };
  };
  const made = {
    desk: await join('desk'),
    branch: await join('branch'),
    blind: await join('blind'),
    timeless: await join('timeless'),
    textless: await join('textless'),
    messageless: await join('messageless'),
  };
  await setMembership(db, actor, made.branch.userId, [{ orgUnitId: north, isPrimary: true }], {
    groupIds: [],
  });
  const person = async (
    name: keyof typeof ROLES,
    hidden: InboxPerson['hidden'],
    reads: (lead: Lead) => boolean,
  ): Promise<InboxPerson> => ({
    name,
    userId: made[name].userId,
    ask: asking(await signInAs(made[name].email, host)),
    hidden,
    reads,
  });
  const all = () => true;
  const byEmail = (lead: Lead) => lead.values.lastChannel === 'email';
  const { admin, sales, limited } = members;
  const support = (await supportSession(app, admin.userId, workspace)) as TestSession;
  const preview = { [PREVIEW_HEADER]: '1', [PREVIEW_ROLES_HEADER]: ROLES.desk.id };
  const people: InboxPlace['people'] = {
    admin: {
      name: 'admin',
      userId: admin.userId,
      ask: asking(admin.session),
      hidden: [],
      reads: all,
    },
    sales: {
      name: 'sales',
      userId: sales.userId,
      ask: asking(sales.session),
      hidden: [],
      reads: all,
    },
    limited: {
      name: 'limited',
      userId: limited.userId,
      ask: asking(limited.session),
      hidden: [],
    },
    desk: await person('desk', ['lastMessagePreview'], byEmail),
    branch: await person('branch', [], (lead) => lead.unit === north || lead.unit === city),
    blind: await person('blind', ['name', 'channels', 'assignee'], all),
    // The time the customer last wrote is often that of the last message, so it goes with it; the
    // unread count too, because the twin gives them no list at all.
    timeless: await person('timeless', ['lastMessageAt', 'unreadCount', 'lastInboundAt'], all),
    // It is the time of a message, so it goes with their text and with the right to read them.
    textless: await person('textless', ['lastInboundAt'], all),
    messageless: await person('messageless', ['lastInboundAt'], all),
    support: {
      name: 'support',
      userId: admin.userId,
      ask: asking(support),
      hidden: [],
      reads: all,
    },
    preview: {
      name: 'preview',
      userId: admin.userId,
      ask: asking(admin.session, preview),
      hidden: ['lastMessagePreview'],
      reads: byEmail,
    },
  };

  const bound = await people.admin.ask('inbox.settings.bind', undefined as never);
  if (bound.status !== 200) throw new Error(`bind: ${JSON.stringify(bound.data)}`);
  const { bindings } = await readBinding(db);
  if (!bindings) throw new Error('the inbox is not bound');

  const asOwner: InboxPlace['asOwner'] = (text, params = []) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(text, [tenantId, ...params]);
      await c.query('commit');
      return rows;
    });

  const rnd = prng(seed);
  const START = Date.parse('2026-03-01T08:00:00.000Z');
  const { store } = await inboxRecords(tenantId, { requestId: actor.requestId });
  const leads: Lead[] = [];
  const states: unknown[][] = [];
  for (let i = 0; i < count; i++) {
    const at = (chance: number) =>
      rnd.next() < chance
        ? null
        : new Date(START + rnd.int(9) * 86_400_000 + rnd.int(3)).toISOString();
    const some = CHANNELS.filter(() => rnd.next() < 0.3);
    const values: Lead['values'] = {
      name: `${rnd.pick(FIRST)} ${rnd.pick(['', 'Berg', 'Öst', i])}`.trim(),
      channels: some.length > 0 ? some : null,
      lastChannel: rnd.pick(['email', 'email', 'test', 'whatsapp', null]),
      lastMessagePreview: rnd.next() < 0.2 ? null : `secret words ${i}`,
      lastMessageAt: at(0.15),
      assignee: rnd.pick([null, admin.userId, sales.userId, made.desk.userId]),
    };
    const branchId = rnd.pick([null, north, city, south]);
    const given = Object.entries(values).filter(([, value]) => value !== null);
    const { id, version } = await store.create(LEAD, {
      values: {
        ...Object.fromEntries(given.map(([name, value]) => [FIELD[name as FieldColumn], value])),
        ...(branchId !== null && { [BRANCH]: branchId }),
      },
    } as never);
    const state = { unreadCount: 0, lastInboundAt: null as string | null };
    if (rnd.next() < 0.6) {
      Object.assign(state, { unreadCount: rnd.int(4), lastInboundAt: at(0.2) });
      states.push([id, state.unreadCount, state.lastInboundAt]);
    }
    leads.push({ id, version, values, unit: branchId, state });
  }
  await asOwner(
    `insert into tenant.inbox_lead_state
       (tenant_id, type_id, lead_id, unread_count, last_inbound_at, last_message_at)
     select $1::uuid, $2::uuid, s.id, s.unread, s.at, s.at
       from unnest($3::uuid[], $4::int[], $5::timestamptz[]) as s(id, unread, at)`,
    [LEAD, ...[0, 1, 2].map((i) => states.map((state) => state[i]))],
  );
  return {
    workspace,
    people,
    leads,
    bindings,
    asOwner,
    bindTo: (to) =>
      asOwner(
        'update tenant.inbox_settings set bindings = $2::jsonb where tenant_id = $1::uuid returning 1',
        [JSON.stringify(to)],
      ),
  };
}

/** The values the view gives a person for a lead. */
export const shownTo = ({ hidden }: InboxPerson, { values, state }: Lead) =>
  Object.fromEntries(
    Object.entries({ ...values, ...state }).filter(
      ([name]) => !(hidden as string[]).includes(name),
    ),
  );
