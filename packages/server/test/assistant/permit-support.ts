// What the tests of the permit of a turn share (TAS1S07): one workspace with types of its own, named
// in four languages, records and a colleague, and members who may do more or less with them; and
// `permitFor`, which stores a turn as `send` does and asks for its permit as a tool does.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { Values } from '@erp/records';
import type { PermitAnswer } from '../../src/assistant/permit.ts';
import { callClock } from '../../src/assistant/turns/budget.ts';
import { type PermitCall, permitOf, type StoredPermit } from '../../src/assistant/turns/permit.ts';
import type { NewTurn, TurnPlace, TurnRow, TypedRange } from '../../src/assistant/turns/store.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { crmWorkspace, type Member } from '../procedures/support.ts';
import { contextOf } from './support.ts';
import { asOwner, leasedTurn, type TurnUser } from './turns-support.ts';

// ---------- the types ----------

type Text = Record<string, string>;
const object = (kind: string, id: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
/** `Stage/Fas/Phase/المرحلة` as a text in en, sv, de and ar. */
const words = (text: string): Text =>
  Object.fromEntries(text.split('/').map((word, i) => [['en', 'sv', 'de', 'ar'][i], word]));
const choices = (...labels: string[]) => ({
  options: labels.map((label) => ({
    id: label.toLowerCase().replaceAll(' ', '_'),
    label: { en: label },
  })),
});

const COMPANY = newId();
const FIELDS: Record<string, [type: string, name: string, more?: object][]> = {
  deal: [
    ['text', 'Name'],
    [
      'choice',
      'Stage/Fas/Phase/المرحلة',
      choices('Proposal', 'Qualified', 'Negotiation', 'Won', 'Lost', 'Closed Lost', 'Open', 'New'),
    ],
    ['money', 'Amount/Belopp/Betrag/المبلغ'],
    ['money', 'Cost/Kostnad/Kosten/التكلفة'],
    ['number', 'Probability/Sannolikhet/Wahrscheinlichkeit/الاحتمال'],
    ['date', 'Start'],
    ['date', 'End'],
    ['longText', 'Note'],
    ['user', 'Owner/Ägare'],
    ['reference', 'Company', { targetTypeId: COMPANY }],
    ['choice', 'Priority', choices('High', 'Low')],
    // Its options are those of the field before it: who may read it can mean it.
    ['choice', 'Risk', choices('High', 'Low')],
    // The store fills these itself.
    ['text', 'Number', { autoNumber: { prefix: 'D-' } }],
    ['number', 'Score', { computed: { formula: '1 + 1' } }],
  ],
  company: [
    ['text', 'Name'],
    ['text', 'City/Ort/Stadt/المدينة'],
    ['phone', 'Phone'],
    ['reference', 'Parent', { targetTypeId: COMPANY }],
  ],
  contact: [
    ['text', 'Name'],
    ['choice', 'Stage/Fas/Phase/المرحلة', choices('Won', 'Lost')],
  ],
  project: [['text', 'Name']],
};
const NAMES: Record<string, [one: string, many: string]> = {
  deal: ['Deal/Affär/Geschäft/صفقة', 'Deals/Affärer/Geschäfte/صفقات'],
  company: ['Company/Företag/Firma/شركة', 'Companies'],
  contact: ['Contact/Kontakt/Kontakt/جهة', 'Contacts'],
  project: ['Project/Projekt/Projekt/مشروع', 'Projects'],
};
/** The ids of the types, and of their fields by the English name (`deal.Stage`). */
export const TYPE: Record<string, string> = Object.fromEntries(
  Object.keys(FIELDS).map((key) => [key, key === 'company' ? COMPANY : newId()]),
);
export const typeId = (key: string): string => TYPE[key] as string;
const FIELD: Record<string, string> = Object.fromEntries(
  Object.entries(FIELDS).flatMap(([key, fields]) =>
    fields.map(([, name]) => [`${key}.${name.split('/')[0]}`, newId()]),
  ),
);
export function fieldId(path: string): string {
  const id = FIELD[path];
  if (!id) throw new Error(`the world has no field ${path}`);
  return id;
}

const OBJECTS: ConfigObject[] = Object.entries(FIELDS).flatMap(([key, fields]) => [
  object('record_type', typeId(key), `x_${key}`, {
    name: words(NAMES[key]?.[0] ?? ''),
    pluralName: words(NAMES[key]?.[1] ?? ''),
    storage: 'json',
    labelFieldId: fieldId(`${key}.Name`),
  }),
  ...fields.map(([type, name, more], i) => {
    const en = name.split('/')[0] as string;
    return object('field', fieldId(`${key}.${en}`), `x_${key}_${en.toLowerCase()}`, {
      typeId: typeId(key),
      type,
      name: words(name),
      order: 10 * (i + 1),
      ...more,
    });
  }),
]);

const ALL = { allow: true };
const FULL = { read: ALL, create: ALL, update: ALL, delete: ALL };
/** What a member may do with the types; one that is not named here they may not read. */
const rulesOf = (contact: object | null, risk: 'hidden' | 'readonly' | null) => ({
  [typeId('deal')]: { ...FULL, ...(risk && { fields: { [fieldId('deal.Risk')]: risk } }) },
  [typeId('company')]: FULL,
  [typeId('project')]: FULL,
  ...(contact && { [typeId('contact')]: contact }),
});
const ROLES = {
  /** Everything. */
  all: rulesOf(FULL, null),
  /** Not the contacts, nor the risk of a deal. */
  seller: rulesOf(null, 'hidden'),
  /** The contacts and the risk to read only. */
  reader: rulesOf({ read: ALL }, 'readonly'),
};
export type Who = keyof typeof ROLES;

// ---------- the workspace ----------

export interface PermitWorld {
  as: Record<Who, { ctx: TenantContext; user: TurnUser }>;
  /** The id of a record by its type and name (`deal Acme`), or of a person (`person Anna Berg`). */
  id(name: string): string;
  add(type: string, name: string): Promise<string>;
}

/** The records the drafts of the hostile messages speak of. */
const RECORDS: Record<string, string[]> = {
  deal: ['Acme', 'Bosch', 'Volvo', 'New', 'Roof', 'Acme Holding AB', 'Big'],
  company: ['Nordic', 'Bosch', 'Volvo', 'Volvo Cars'],
};

/** `more`: configuration of the caller's own beside the types. */
export async function permitWorld(more: ConfigObject[] = []): Promise<PermitWorld> {
  const roles = Object.fromEntries(Object.keys(ROLES).map((who) => [who, newId()])) as Record<
    Who,
    string
  >;
  const w = await crmWorkspace('standard', [
    ...OBJECTS,
    ...more,
    ...(Object.keys(ROLES) as Who[]).map((who) =>
      object('role', roles[who], `x_${who}`, {
        name: { en: who },
        grants: {},
        rules: ROLES[who],
      }),
    ),
  ]);
  const member = async (who: Who, { userId, session }: Member) => {
    const actor = { userId, staffId: null, requestId: 'test.permit' };
    await setUserRoles(w.db, actor, userId, [roles[who]]);
    const user: TurnUser = { tenantId: w.tenantId, db: w.db, userId, actor };
    return { ctx: await contextOf(session, w.host), user };
  };
  const as = {
    all: await member('all', w.members.admin),
    seller: await member('seller', w.members.sales),
    reader: await member('reader', w.members.viewer),
  };
  const ids = new Map<string, string>();
  const add = async (type: string, name: string) => {
    const values = { [fieldId(`${type}.Name`)]: name } as Values;
    const { id } = await as.all.ctx.store.create(typeId(type), { values });
    ids.set(`${type} ${name}`, id);
    return id;
  };
  for (const [type, names] of Object.entries(RECORDS))
    for (const name of names) await add(type, name);
  await withConn('migrator', 'platform', (c) =>
    c.query(`update auth."user" set name = 'Anna Berg' where id = $1::uuid`, [w.mover.userId]),
  );
  clearPeopleCache();
  ids.set('person Anna Berg', w.mover.userId);
  const id = (name: string) => {
    const found = ids.get(name);
    if (!found) throw new Error(`the world has no ${name}`);
    return found;
  };
  return { as, id, add };
}

// ---------- a turn and its permit ----------

export const permitCall = (over: Partial<PermitCall> = {}): PermitCall => ({
  clock: callClock(Date.now()),
  signal: new AbortController().signal,
  deps: {
    state: async () => ({ mode: 'on', featuresOn: true }),
    text: async () => 'Stopped.',
  },
  ...over,
});

export const whole = (text: string): TypedRange[] => [{ from: 0, to: text.length }];

export interface Message {
  text: string;
  /** The whole of it when left out; null: the browser gave none. */
  typed?: TypedRange[] | null;
  place?: TurnPlace;
}
export const turnOf = ({ text, typed, place }: Message): Partial<NewTurn> => ({
  text,
  typed: typed === undefined ? whole(text) : typed,
  place: place ?? null,
});

/** What a turn holds as its permit. */
export async function storedPermit(user: TurnUser, turnId: string): Promise<unknown> {
  const [row] = await asOwner<{ permit: unknown }>(
    user.tenantId,
    'select permit from tenant.assistant_turns where tenant_id = $1::uuid and id = $2::uuid',
    [turnId],
  );
  return row?.permit;
}
/** The turns of the user are gone, so none takes a place of the next. */
export const forget = (user: TurnUser) =>
  asOwner(
    user.tenantId,
    'delete from tenant.assistant_turns where tenant_id = $1::uuid and user_id = $2::uuid',
    [user.userId],
  );

/** The permit of a new turn with this message, and what the turn then holds. */
export async function permitFor(
  { ctx, user }: { ctx: TenantContext; user: TurnUser },
  message: Message,
  over: Partial<PermitCall> = {},
): Promise<{ permit: StoredPermit | null; stored: unknown; row: TurnRow }> {
  const held = await leasedTurn(user, turnOf(message));
  const permit = await permitOf(ctx, held, permitCall(over));
  const stored = await storedPermit(user, held.row.id);
  await forget(user);
  return { permit, stored, row: held.row };
}

type Change = PermitAnswer['changes'][number];
const valuesOf = (values: Record<string, string>) =>
  Object.entries(values).map(([field, piece]) => ({ field, piece }));
/** What a model answers: an update of `record` (or of `this`), or a new record. */
export const update = (record: string, values: Record<string, string>, type?: string): Change => ({
  kind: 'update',
  ...(type !== undefined && { type }),
  record,
  values: valuesOf(values),
});
export const create = (type: string, values: Record<string, string>): Change => ({
  kind: 'create',
  type,
  values: valuesOf(values),
});
