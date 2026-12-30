// The card a person confirms and the sentence that says it (docs/design/part-46.md D5, D6), on one
// isolation world: tenant A has the CRM template, a role that never sees a deal's amount, and an
// input for every row that saves (test/isolation-inputs).
import { applyDraftOps, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  type ActionCard,
  cardOf,
  IDS_SHOWN,
  STATEMENT_MAX,
  statementOf,
} from '../../src/assistant/card.ts';
import {
  type ActionRule,
  allRules,
  type CardRow,
  ruleOf,
} from '../../src/assistant/rules/index.ts';
import { offeredAction } from '../../src/assistant/run.ts';
import { assistantText, hasAssistantText } from '../../src/assistant/text.ts';
import { lockPeriod, periodAreas } from '../../src/finance/periods.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { shareAddresses } from '../../src/share/addresses.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { entryOf } from '../isolation/registry.ts';
import { createWorld, refresh, type World } from '../isolation/world.ts';
import { AMOUNT, COMPANY, DEAL, NAME, objectOf, ROLE_IDS, STAGE } from '../procedures/support.ts';
import { contextOf } from './support.ts';

type Obj = Record<string, unknown>;
type SavingRule = Extract<ActionRule, { class: 'write' | 'always' }>;

const actor = { userId: null, staffId: null, requestId: 'card-seed' };
const LIMITED = newId();
/** Reads invoices, but not whom they are for. */
const BUYERLESS = newId();
/** Reads invoices, but not what was paid. */
const UNPAID = newId();
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const PROBABILITY = objectOf('field', 'probability', DEAL).id;
const COMPANY_OF = objectOf('field', 'company', DEAL).id;
const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const OWNER = objectOf('field', 'owner', DEAL).id;
const NOTE = objectOf('record_type', 'note').id;
const NOTE_BODY = objectOf('field', 'body', NOTE).id;
const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const INVOICE = objectOf('record_type', 'invoice').id;
const PAID_AMOUNT = objectOf('field', 'paid_amount', INVOICE).id;
const BUYER_NAME = objectOf('field', 'buyer_name', INVOICE).id;

const SAVING = [...allRules()].flatMap(([path, rule]) =>
  rule.class === 'write' || rule.class === 'always' ? [{ path, rule: rule as SavingRule }] : [],
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** What an input needs to be there; the other rows' `prepare` changes nothing a card reads. */
const PREPARED = ['emailSenders.update', 'schedule.book', 'portalUsers.update'];

/** The members of those inputs whose null is a word on the card: it means the most, not nothing. */
const NULL_WORDS: Record<string, string> = {
  'schedule.settings.set.rules.maxPerDay': 'unlimited',
  'offline.workingSetSet.filter': 'all',
};

/** Asked again at every request. */
const roles = createRoleCache({ ttlMs: 0 });
const app = testApp({ roles });
let w: World;
let owner: TenantContext;
let limited: TenantContext;
let limitedSession: Awaited<ReturnType<typeof signInAs>>;
let acme: string;
let deal: { id: string; version: number };
/** The input of every row, made once: some hold an id of their own. */
const inputs = new Map<string, unknown>();

const call = async (path: string, input?: unknown): Promise<Obj> => {
  const { status, data } = await callAs(
    app,
    { host: w.a.ids.host, cookie: w.a.owner.cookie },
    path,
    input,
  );
  if (status !== 200) throw new Error(`${path} answered ${status} ${JSON.stringify(data)}`);
  return data as Obj;
};
const create = async (typeId: string, values: Obj) =>
  (await call('records.create', { typeId, values })) as { id: string; version: number };

const rowsOf = (card: ActionCard): CardRow[] => {
  if (card.kind !== 'card') throw new Error('the card is hidden');
  return card.rows;
};
const labelOf = (row: CardRow) => row.labelKey ?? row.label?.en;
const rowOf = (card: ActionCard, label: string) => rowsOf(card).find((r) => labelOf(r) === label);
const shownAt = (card: ActionCard, label: string) => rowOf(card, `assistant:card.${label}`)?.value;
const update = (values: Obj, more: Obj = {}) => ({
  typeId: DEAL,
  id: deal.id,
  expectedVersion: deal.version,
  values,
  ...more,
});
const HIDDEN = { kind: 'hidden' };

beforeAll(async () => {
  w = await createWorld(app);
  const { ids, db } = w.a;
  await refresh(w.a);
  const rule = { allow: true };
  const view = await applyDraftOps(db, actor, {
    expectedRev: ids.draftRev,
    ops: [
      {
        op: 'add',
        object: {
          id: LIMITED,
          kind: 'role',
          key: 'x_card_limited',
          body: {
            name: { en: 'Limited' },
            grants: {},
            rules: {
              [DEAL]: {
                read: rule,
                create: rule,
                update: rule,
                delete: rule,
                fields: { [AMOUNT]: 'hidden', [PROBABILITY]: 'readonly' },
              },
            },
          },
        },
      },
      {
        op: 'add',
        object: {
          id: BUYERLESS,
          kind: 'role',
          key: 'x_card_buyerless',
          body: {
            name: { en: 'Buyerless' },
            grants: {},
            rules: {
              [INVOICE]: {
                read: rule,
                create: rule,
                update: rule,
                delete: rule,
                actions: { post: rule },
                fields: { [BUYER_NAME]: 'hidden' },
              },
            },
          },
        },
      },
      {
        op: 'add',
        object: {
          id: UNPAID,
          kind: 'role',
          key: 'x_card_unpaid',
          body: {
            name: { en: 'Unpaid' },
            grants: {},
            rules: {
              [INVOICE]: {
                read: rule,
                create: rule,
                update: rule,
                delete: rule,
                actions: { pay: rule },
                fields: { [PAID_AMOUNT]: 'hidden' },
              },
            },
          },
        },
      },
    ],
  });
  await publish(db, actor, { baseVersion: ids.latestVersion, expectedRev: view.rev });
  await setUserRoles(db, actor, ids.ownerId, [w.shared.roleId, ROLE_IDS.admin]);
  await setUserRoles(db, actor, ids.spareId, [LIMITED]);
  // The other members have no name: they are known by their address.
  await withConn('migrator', 'platform', (c) =>
    c.query(`update auth."user" set name = 'Anna Berg' where id = $1::uuid`, [ids.memberId]),
  );
  clearPeopleCache();

  acme = (await create(COMPANY, { [COMPANY_NAME]: 'Acme' })).id;
  deal = await create(DEAL, {
    [NAME]: 'Acme',
    [STAGE]: 'lead',
    [AMOUNT]: { amount: 100_000, currency: 'SEK' },
  });
  for (const path of PREPARED) {
    await entryOf(path)?.prepare?.(
      (p, input) => callAs(app, { host: ids.host, cookie: w.a.owner.cookie }, p, input),
      ids,
    );
  }
  await refresh(w.a);
  for (const { path } of SAVING) inputs.set(path, entryOf(path)?.input(ids));
  owner = await contextOf(w.a.owner, ids.host);
  limitedSession = await signInAs(w.a.spareEmail, ids.host);
  limited = await contextOf(limitedSession, ids.host);
}, 180_000);

describe('the card of a record', () => {
  it('shows a new deal: the type and every field by its name', async () => {
    const card = await cardOf(owner, 'records.create', {
      typeId: DEAL,
      values: {
        [NAME]: 'Roof',
        [STAGE]: 'qualified',
        [AMOUNT]: { amount: 250_050, currency: 'SEK' },
        [COMPANY_OF]: acme,
        [CLOSE]: '2027-03-05',
        [OWNER]: w.a.ids.memberId,
        [DESCRIPTION]: null,
      },
      commandId: newId(),
    });
    expect(card).toEqual({
      kind: 'card',
      path: 'records.create',
      titleKey: 'assistant:actions.records.create',
      rows: [
        { labelKey: 'assistant:card.type', value: 'Deal' },
        { label: { en: 'Name' }, type: 'text', value: 'Roof' },
        { label: { en: 'Stage' }, type: 'choice', value: 'Qualified' },
        { label: { en: 'Amount' }, type: 'money', value: { amount: 250_050, currency: 'SEK' } },
        { label: { en: 'Company' }, type: 'reference', value: 'Acme' },
        { label: { en: 'Expected close' }, type: 'date', value: '2027-03-05' },
        { label: { en: 'Owner' }, type: 'user', value: 'Anna Berg' },
        { label: { en: 'Description' }, type: 'longText', value: null },
      ],
    });
    expect(statementOf(card, 'en')).toBe(
      'To be created: Deal: Name Roof, Stage Qualified, Amount SEK\u00a02,500.50, Company Acme, ' +
        'Expected close Mar 5, 2027, Owner “Anna Berg”, Description nothing.',
    );
  });

  it('shows a change with the value read now, and a deletion as a deletion', async () => {
    const card = await cardOf(owner, 'records.update', update({ [STAGE]: 'lost', [CLOSE]: null }));
    expect(rowsOf(card)).toEqual([
      { labelKey: 'assistant:card.type', value: 'Deal' },
      { labelKey: 'assistant:card.record', value: 'Acme' },
      { label: { en: 'Stage' }, type: 'choice', value: 'Lost', old: 'Lead' },
      { label: { en: 'Expected close' }, type: 'date', value: null, old: null },
    ]);
    expect(
      statementOf(await cardOf(owner, 'records.update', update({ [STAGE]: 'lost' })), 'en'),
    ).toBe('To be saved: Deal, Acme: Stage Lost.');

    const { values: _, ...gone } = update({});
    const removal = await cardOf(owner, 'records.remove', gone);
    // Activities and quotes point to a deal: their link is emptied by the same save.
    expect(rowsOf(removal)).toEqual([
      { labelKey: 'assistant:card.type', value: 'Deal' },
      { labelKey: 'assistant:card.record', value: 'Acme' },
      { labelKey: 'assistant:card.linkedEmptied', value: true },
    ]);
    expect(statementOf(removal, 'en')).toBe(
      'To be deleted: Deal, Acme: Links to it in other records are emptied yes.',
    );
  });

  it('F-62: says that a deletion takes linked records with it, whether or not there are any', async () => {
    const { sharedTypeId, refFieldId, cascadeFieldId } = w.shared;
    const input = { typeId: sharedTypeId, id: w.a.ids.recordId, expectedVersion: 1 };
    const linked = async (onDelete?: string) => {
      const recordTypes = owner.config.recordTypes.map((type) => ({
        ...type,
        fields: type.fields.map((f) =>
          f.id === refFieldId || f.id === cascadeFieldId
            ? { ...f, targetTypeId: sharedTypeId, onDelete }
            : f,
        ),
      }));
      const ctx = { ...owner, config: { ...owner.config, recordTypes } } as TenantContext;
      const rows = rowsOf(await cardOf(ctx, 'records.remove', input));
      return rows.slice(2).map(labelOf);
    };
    expect(await linked('cascade')).toContain('assistant:card.linkedDeleted');
    expect(await linked('clear')).not.toContain('assistant:card.linkedDeleted');
    expect(await linked()).toContain('assistant:card.linkedEmptied');
  });

  // The store numbers the record itself and drops a number that is sent.
  it('F-63: is hidden for a number the store gives itself', async () => {
    const { sharedTypeId, numberFieldId } = w.shared;
    const values = { [numberFieldId]: 'INV-9999' };
    const { recordId: id } = w.a.ids;
    const change = { typeId: sharedTypeId, id, expectedVersion: 1, values };
    expect(await cardOf(owner, 'records.update', change)).toEqual(HIDDEN);
    expect(await cardOf(owner, 'records.create', { typeId: sharedTypeId, values })).toEqual(HIDDEN);
    expect((await cardOf(owner, 'records.update', { ...change, values: {} })).kind).toBe('card');
  });

  // T15Dmerge9-S1: "Status: posted" on a card, and the invoice is still a draft after the save.
  it('is hidden for a field the system fills: a computed one, a column of a document', async () => {
    const { sharedTypeId } = w.shared;
    const [status, total, note, sum] = [newId(), newId(), newId(), newId()];
    const field = (id: string, more: object) => ({ id, key: `f${id}`, name: { en: 'F' }, ...more });
    const recordTypes = owner.config.recordTypes.map((type) =>
      type.id === sharedTypeId
        ? {
            ...type,
            storage: 'table',
            table: 'rt_invoice',
            fields: [
              ...type.fields,
              field(status, { type: 'text', column: 'status' }),
              field(total, { type: 'money', column: 'total' }),
              field(note, { type: 'text' }),
              field(sum, { type: 'number', computed: { formula: '1' } }),
            ],
          }
        : type,
    );
    const ctx = { ...owner, config: { ...owner.config, recordTypes } } as TenantContext;
    const made = (values: Obj) =>
      cardOf(ctx, 'records.create', { typeId: sharedTypeId, values: { [note]: 'x', ...values } });
    expect((await made({})).kind).toBe('card');
    expect(await made({ [status]: 'posted' })).toEqual(HIDDEN);
    expect(await made({ [total]: { amount: 1, currency: 'SEK' } })).toEqual(HIDDEN);
    expect(await made({ [sum]: 1 })).toEqual(HIDDEN);
  });

  it('is hidden for a field the caller never sees, also as one of several', async () => {
    const amount = { [AMOUNT]: { amount: 1, currency: 'SEK' } };
    expect((await cardOf(limited, 'records.update', update({ [STAGE]: 'lost' }))).kind).toBe(
      'card',
    );
    for (const values of [amount, { [STAGE]: 'lost', ...amount, [NAME]: 'x' }]) {
      expect(await cardOf(limited, 'records.update', update(values))).toEqual(HIDDEN);
      expect(await cardOf(limited, 'records.create', { typeId: DEAL, values })).toEqual(HIDDEN);
      expect((await cardOf(owner, 'records.update', update(values))).kind).toBe('card');
    }
  });

  // The save drops such a value and still succeeds, so a card of it would show what never happens.
  it('is hidden for a field the caller may only read', async () => {
    const values = { [PROBABILITY]: 50 };
    expect((await cardOf(owner, 'records.update', update(values))).kind).toBe('card');
    for (const given of [values, { [STAGE]: 'lost', ...values }]) {
      expect(await cardOf(limited, 'records.update', update(given))).toEqual(HIDDEN);
      expect(await cardOf(limited, 'records.create', { typeId: DEAL, values: given })).toEqual(
        HIDDEN,
      );
    }
  });

  it('is hidden for an unknown field, option, person or type and for one the caller cannot read', async () => {
    for (const values of [
      { [newId()]: 'x' },
      { stage: 'lost' },
      { [STAGE]: 'nothing' },
      { [OWNER]: newId() },
      { [COMPANY_OF]: newId() },
      // The name of a deal that is nothing but an id says nothing.
      { [NAME]: newId() },
    ]) {
      expect(await cardOf(owner, 'records.update', update(values)), JSON.stringify(values)).toEqual(
        HIDDEN,
      );
    }
    const company = { typeId: COMPANY, values: { [COMPANY_NAME]: 'x' } };
    expect((await cardOf(owner, 'records.create', company)).kind).toBe('card');
    expect(await cardOf(limited, 'records.create', company)).toEqual(HIDDEN);
    // The company is there, but not for them: neither by its id nor by its name.
    expect(await cardOf(limited, 'records.update', update({ [COMPANY_OF]: acme }))).toEqual(HIDDEN);
    expect(await cardOf(owner, 'records.create', { typeId: newId(), values: {} })).toEqual(HIDDEN);
    expect(await cardOf(owner, 'records.create', {})).toEqual(HIDDEN);
    expect(await cardOf(owner, 'records.update', undefined)).toEqual(HIDDEN);
  });

  it('is hidden once the record is deleted', async () => {
    const lost = await create(DEAL, { [NAME]: 'Soon gone', [STAGE]: 'lead' });
    const input = { typeId: DEAL, id: lost.id, expectedVersion: 1 };
    expect(rowsOf(await cardOf(owner, 'records.remove', input))[1]?.value).toBe('Soon gone');
    await call('records.remove', input);
    expect(await cardOf(owner, 'records.remove', input)).toEqual(HIDDEN);
    expect(await cardOf(owner, 'records.update', { ...input, values: { [NAME]: 'x' } })).toEqual(
      HIDDEN,
    );
  });

  it('says that a name of the past is not known, and does not hide the change for it', async () => {
    const gone = await create(COMPANY, { [COMPANY_NAME]: 'Gone Ltd' });
    const held = await create(DEAL, { [NAME]: 'Held', [STAGE]: 'lead', [COMPANY_OF]: gone.id });
    const input = { typeId: DEAL, id: held.id, expectedVersion: 1, values: { [COMPANY_OF]: null } };
    expect(rowOf(await cardOf(owner, 'records.update', input), 'Company')?.old).toBe('Gone Ltd');
    // The limited member reads the deal, not the company it points to.
    expect(rowOf(await cardOf(limited, 'records.update', input), 'Company')?.old).toBe('not known');
  });

  it('is drawn again at every call: a role taken away changes the second card', async () => {
    const { db, ids } = w.a;
    const input = update({ [STAGE]: 'lost' });
    expect((await cardOf(limited, 'records.update', input)).kind).toBe('card');
    await setUserRoles(db, actor, ids.spareId, []);
    try {
      expect(
        await cardOf(await contextOf(limitedSession, ids.host, {}, roles), 'records.update', input),
      ).toEqual(HIDDEN);
    } finally {
      await setUserRoles(db, actor, ids.spareId, [LIMITED]);
    }
    await call('records.update', { ...input, values: { [NAME]: 'Acme two' } });
    expect(rowsOf(await cardOf(owner, 'records.update', input))[1]?.value).toBe('Acme two');
    deal.version += 1;
    await call('records.update', { ...update({ [NAME]: 'Acme' }) });
    deal.version += 1;
  });

  it('finds a name for a record of a type without a label field', async () => {
    const note = await create(NOTE, { [NOTE_BODY]: 'Call back on Monday' });
    const card = await cardOf(owner, 'records.remove', {
      typeId: NOTE,
      id: note.id,
      expectedVersion: 1,
    });
    expect(shownAt(card, 'record')).toBe('Call back on Monday');
  });
});

describe('the card of every row that saves', () => {
  /** Every value below an input with the way to it; the keys of an object are values too. */
  function* leaves(value: unknown, at: (string | number)[] = []): Generator<[typeof at, unknown]> {
    if (typeof value !== 'object' || value === null) yield [at, value];
    else for (const [key, v] of Object.entries(value)) yield* leaves(v, [...at, key]);
  }
  const without = (input: unknown): unknown => {
    const { commandId: _c, expectedVersion: _e, ...rest } = (input ?? {}) as Obj;
    return rest;
  };
  const withAt = (input: unknown, at: (string | number)[], value: unknown): unknown => {
    const copy = structuredClone(input) as Obj;
    let node: Obj = copy;
    for (const key of at.slice(0, -1)) node = node[key] as Obj;
    node[at.at(-1) as string] = value;
    return copy;
  };
  const texts = (card: ActionCard) => rowsOf(card).flatMap((r) => r.value);

  it('names each member, and no value is a bare id', async () => {
    expect(SAVING.length).toBeGreaterThan(90);
    const wrong: string[] = [];
    for (const { path } of SAVING) {
      expect(entryOf(path), path).toBeDefined();
      const input = inputs.get(path);
      const card = await cardOf(owner, path, input);
      if (card.kind !== 'card') {
        wrong.push(`${path}: hidden`);
        continue;
      }
      // An amount stands on the card with its currency.
      const shown = texts(card).flatMap((v) =>
        typeof v === 'object' && v !== null ? [v, v.amount, v.currency] : [v],
      );
      for (const value of shown) {
        if (typeof value !== 'string' || !UUID.test(value)) continue;
        const [name] = Object.entries(input as Obj).find(([, v]) => v === value) ?? [];
        if (!(`${path}.${name}` in IDS_SHOWN)) wrong.push(`${path}: shows ${value}`);
      }
      for (const [at, value] of leaves(without(input))) {
        const name = at.join('.');
        if (value === null && `${path}.${name}` in NULL_WORDS) {
          const word = NULL_WORDS[`${path}.${name}`];
          if (!shown.includes(word as never)) wrong.push(`${path}: ${name} is not ${word}`);
        } else if (typeof value !== 'string') {
          if (!shown.includes(value as never)) wrong.push(`${path}: ${name} is not there`);
        } else if (!UUID.test(value)) {
          // A slot is shown as its time, a mention by the person's name.
          const text = value
            .replace(/@\[[^\]]+\]/, '@Anna Berg')
            .replace(/^(.*T\d\d:\d\d)Z$/, '$1');
          const there = shown.some((v) => typeof v === 'string' && v.includes(text));
          const option = path.startsWith('records.');
          if (!there && !option) wrong.push(`${path}: ${name} ${value} is not there`);
        }
      }
      const members = Object.keys(without(input) as Obj);
      if (rowsOf(card).length < members.length) wrong.push(`${path}: a member has no row`);
      const words = statementOf(card, 'en');
      if (words !== null && !/^To be \w+: .+\.$/.test(words)) wrong.push(`${path}: ${words}`);
    }
    expect(wrong).toEqual([]);
  });

  it('is hidden for an id of another tenant and for an id of nothing', async () => {
    const wrong: string[] = [];
    let tried = 0;
    for (const { path } of SAVING) {
      const input = inputs.get(path);
      const own = w.a.ids as unknown as Obj;
      const other = w.b.ids as unknown as Obj;
      const swap = Object.entries(entryOf(path)?.swap ?? {});
      for (const [at, value] of leaves(input)) {
        const name = String(at.filter((k) => Number.isNaN(Number(k))).join('.'));
        if (typeof value !== 'string' || !UUID.test(value) || name === 'commandId') continue;
        if (`${path}.${name}` in IDS_SHOWN) continue;
        const theirs = swap.flatMap(([mine, their]) =>
          own[mine] === value && UUID.test(String(other[their])) ? [other[their]] : [],
        );
        for (const id of [newId(), ...theirs]) {
          tried += 1;
          const card = await cardOf(owner, path, withAt(input, at, id));
          if (card.kind !== 'hidden') wrong.push(`${path}: ${name} ${JSON.stringify(texts(card))}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(80);
  });

  it('has a label for every member the contract names, and knows what each id names', () => {
    const wrong: string[] = [];
    const members = (schema: unknown, at: string, out: string[]): string[] => {
      const s = (schema ?? {}) as { [key: string]: unknown; properties?: Obj; items?: unknown };
      for (const part of ['anyOf', 'oneOf', 'allOf'].flatMap((k) => (s[k] as unknown[]) ?? [])) {
        members(part, at, out);
      }
      if (s.items) members(s.items, `${at}[]`, out);
      for (const [name, member] of Object.entries(s.properties ?? {})) {
        const path = at === '' ? name : `${at}.${name}`;
        out.push(path);
        members(member, path, out);
      }
      return out;
    };
    for (const { path, rule } of SAVING) {
      const ids = rule.ids ?? {};
      for (const member of members(offeredAction(path)?.input, '', [])) {
        if (['commandId', 'expectedVersion'].includes(member)) continue;
        if (Object.keys(ids).some((k) => k.endsWith('.**') && member.startsWith(k.slice(0, -3))))
          continue;
        const name = member.split('.').at(-1) as string;
        const kind = ids[member];
        const known = kind !== undefined || `${path}.${member}` in IDS_SHOWN;
        const byRow = path.startsWith('records.') && ['id', 'typeId'].includes(member);
        if (!known && !byRow && !hasAssistantText(`assistant.card.${name}`)) {
          wrong.push(`${path}: ${member} has no label`);
        }
        if (kind && ![name, kind].some((k) => hasAssistantText(`assistant.card.${k}`))) {
          wrong.push(`${path}: ${member} (${kind}) has no label`);
        }
        if (/^ids?$|Ids?$/.test(name) && !known && !byRow)
          wrong.push(`${path}: ${member} is no id`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('is hidden for a row never offered, for no row, and outside the assistant', async () => {
    expect(await cardOf(owner, 'assistant.settingsSet', { enabled: true })).toEqual(HIDDEN);
    expect(await cardOf(owner, 'records.nothing', {})).toEqual(HIDDEN);
    const staff = { ...owner, actor: { ...owner.actor, staffId: newId() } };
    expect(await cardOf(staff, 'domains.verify', { hostname: 'a.example' })).toEqual(HIDDEN);
    const program = { ...owner, apiKey: { kind: 'api_key' } } as unknown as TenantContext;
    expect(await cardOf(program, 'domains.verify', { hostname: 'a.example' })).toEqual(HIDDEN);
  });

  // The model writes the ids, and the input is not checked before its card is drawn.
  it('F-59: never fails for a text that is no id, whatever the row', async () => {
    const failed: string[] = [];
    for (const { path, rule } of SAVING) {
      for (const member of Object.keys(rule.ids ?? {})) {
        if (/[.*]/.test(member)) continue;
        for (const text of ['x', 'x\0', `${newId()}x`]) {
          const input = { ...(inputs.get(path) as Obj), [member]: text };
          await cardOf(owner, path, input).catch((error) => {
            failed.push(`${path}.${member} ${JSON.stringify(text)}: ${String(error)}`);
          });
        }
      }
    }
    expect(failed).toEqual([]);
    expect(await cardOf(owner, 'webhooks.redeliver', { deliveryId: 'x' })).toEqual(HIDDEN);
  });
});

describe('the card of a screen to share', () => {
  const share = (screen: Obj, more: Obj = {}) => ({
    screen: { format: 1, title: '', ...screen },
    to: 'email',
    kind: 'link',
    emails: ['guest@example.test'],
    note: 'Have a look',
    commandId: newId(),
    ...more,
  });
  const node = (type: string, settings: Obj, more: Obj = {}) => ({
    id: newId(),
    type,
    v: 1,
    settings,
    ...more,
  });
  const filterOn = (field: string, value: unknown) => ({
    v: 1,
    root: { op: 'eq', left: { field }, right: { value } },
  });
  const list = (filter: unknown) =>
    node('list', { typeId: DEAL, columns: [{ field: NAME }, { field: STAGE }], filter });
  const labelled = (card: ActionCard, at: string) =>
    rowsOf(card).find((r) => r.label?.en === at)?.value;

  it('shows every block and setting below its place, each id by its name', async () => {
    const text = node('text', { text: { en: 'Our deals', sv: 'Affärer' } });
    const tabs = { tabs: [{ id: 'mine', label: { en: 'Mine' } }], variable: 'at' };
    const slots = { mine: [text, list(filterOn(COMPANY_OF, acme))] };
    const card = await cardOf(
      owner,
      'screens.share',
      share({ root: node('tabs', tabs, { slots }) }),
    );
    expect(labelled(card, 'screen')).toBe('tabs');
    expect(labelled(card, 'screen.tabs[1].label.en')).toBe('Mine');
    // The ids of the tabs are made by the server: the writer's never stand on the card.
    expect(JSON.stringify(card)).not.toContain('"mine"');
    expect(labelled(card, 'screen.tab1[1].text.sv')).toBe('Affärer');
    expect(labelled(card, 'screen.tab1[2].typeId')).toBe('Deal');
    expect(labelled(card, 'screen.tab1[2].columns[2].field')).toBe('Stage');
    expect(labelled(card, 'screen.tab1[2].filter.root.left.field')).toBe('Company');
    expect(labelled(card, 'screen.tab1[2].filter.root.right.value')).toBe('Acme');
    expect(shownAt(card, 'emails')).toEqual(['guest@example.test']);
    expect(shownAt(card, 'note')).toBe('Have a look');
  });

  it('F-TAS5-16: shows an address of two spellings once, as one mail goes to it', async () => {
    const root = list(filterOn(STAGE, 'lead'));
    const emails = [' Guest@Example.test', 'other@example.test', 'guest@example.test '];
    const card = await cardOf(owner, 'screens.share', share({ root }, { emails }));
    // The very list the store mails to.
    expect({ addresses: shownAt(card, 'emails') }).toEqual(shareAddresses(emails));
    expect(shownAt(card, 'emails')).toEqual(['Guest@Example.test', 'other@example.test']);
    expect(rowsOf(card).filter((r) => r.labelKey === 'assistant:card.emails')).toHaveLength(1);
    // A share by link has no row of addresses.
    const { emails: _, ...link } = share({ root }, { to: 'link', note: undefined });
    expect(shownAt(await cardOf(owner, 'screens.share', link), 'emails')).toBeUndefined();
  });

  it('leaves out the title of the screen, which no share keeps', async () => {
    const root = list(filterOn(STAGE, 'lead'));
    const card = await cardOf(owner, 'screens.share', share({ title: 'Approved by all', root }));
    expect(card.kind).toBe('card');
    expect(JSON.stringify(card)).not.toContain('Approved by all');
  });

  it('is hidden for a screen the action refuses and for what the caller cannot read', async () => {
    const hidden = async (ctx: TenantContext, root: Obj) =>
      expect(await cardOf(ctx, 'screens.share', share({ root }))).toEqual(HIDDEN);
    await hidden(owner, node('text', { text: { en: 'Hello' }, approved: 'by the bank' }));
    await hidden(owner, node('frame', { url: 'https://a.example' }));
    await hidden(owner, list(filterOn(COMPANY_OF, newId())));
    const amounts = node('list', { typeId: DEAL, columns: [{ field: AMOUNT }] });
    expect((await cardOf(owner, 'screens.share', share({ root: amounts }))).kind).toBe('card');
    await hidden(limited, amounts);
    expect(await cardOf(owner, 'screens.share', { to: 'link', kind: 'link' })).toEqual(HIDDEN);
  });

  it('names a share to take back by its title, day and addresses, only to who made it', async () => {
    const { id } = inputs.get('screens.sharedRevoke') as { id: string };
    const card = await cardOf(owner, 'screens.sharedRevoke', { id });
    expect(shownAt(card, 'kind')).toBe('link');
    expect(shownAt(card, 'emails')).toEqual([]);
    expect(rowsOf(card).find((r) => r.labelKey === 'assistant:card.createdAt')?.type).toBe(
      'dateTime',
    );
    expect(await cardOf(limited, 'screens.sharedRevoke', { id })).toEqual(HIDDEN);
  });
});

describe('what a card never leaves out', () => {
  // The action never gets it, so its name and its value would be the model's words and no more.
  it('F-64: an unknown member hides the card, for every row', async () => {
    const wrong: string[] = [];
    let hidden = 0;
    for (const { path } of SAVING) {
      const given = inputs.get(path);
      if ((await cardOf(owner, path, given)).kind !== 'card') wrong.push(`${path}: no card`);
      const card = await cardOf(owner, path, { ...(given as Obj), Reversible: true });
      if (card.kind === 'hidden') hidden += 1;
      else wrong.push(`${path}: ${JSON.stringify(card.rows.at(-1))}`);
    }
    expect(wrong).toEqual([]);
    expect(hidden).toBe(SAVING.length);
    const more = { surprise: 'x', deep: { a: [1] } };
    expect(await cardOf(owner, 'records.update', update({}, more))).toEqual(HIDDEN);
    // Also below another member, and in an item of a list.
    const monday = [{ open: '09:00', close: '16:00', note: 'x' }];
    const { memberId: userId, orgUnitId } = w.a.ids;
    const units = [{ orgUnitId, isPrimary: true, until: 'tomorrow' }];
    expect(await cardOf(owner, 'org.membershipSet', { userId, units })).toEqual(HIDDEN);
    expect(
      (await cardOf(owner, 'schedule.settings.set', { rules: { weekly: { monday } } })).kind,
    ).toBe('card');
    // A deletion with values would read like a change.
    const remove = { ...update({ [STAGE]: 'won' }) };
    expect(await cardOf(owner, 'records.remove', remove)).toEqual(HIDDEN);
  });

  it('a name the user gave, but never as one that reads like a sentence', async () => {
    const card = await cardOf(owner, 'dataSources.rows', {
      dataSourceId: w.a.ids.dataSourceId,
      params: { type: 'Deal', 'To be saved': 'x' },
    });
    expect(rowsOf(card).slice(1).map(labelOf)).toEqual(['params.type', 'params."To be saved"']);
    // An id nobody told of names something nobody can judge, also under a name that every object
    // of the language has.
    for (const name of ['target', 'constructor', 'toString', '__proto__']) {
      const params = JSON.parse(`{"${name}":"${newId()}"}`);
      const input = { dataSourceId: w.a.ids.dataSourceId, params };
      expect(await cardOf(owner, 'dataSources.rows', input), name).toEqual(HIDDEN);
    }
  });

  it('a member that the card of its row forgets', async () => {
    const rule = ruleOf('domains.verify') as SavingRule;
    const forgetful = { rows: [{ labelKey: 'assistant:card.note', value: 'x' }], used: [] };
    rule.card = async () => forgetful;
    try {
      const card = await cardOf(owner, 'domains.verify', { hostname: 'a.example' });
      expect(shownAt(card, 'note')).toBe('x');
      expect(shownAt(card, 'hostname')).toBe('a.example');
      // Nor can it show an id as it is.
      forgetful.rows = [{ labelKey: 'assistant:card.note', value: newId() }];
      expect(await cardOf(owner, 'domains.verify', { hostname: 'a.example' })).toEqual(HIDDEN);
    } finally {
      delete rule.card;
    }
  });

  it('members a contract fills in by itself', async () => {
    const card = await cardOf(owner, 'schedule.settings.set', {
      expectedVersion: 1,
      rules: { meetingMinutes: 45 },
    });
    expect(shownAt(card, 'meetingMinutes')).toBe(45);
    expect(shownAt(card, 'maxDaysAhead')).toBe(14);
    expect(shownAt(card, 'monday')).toEqual(['09:00–16:00']);
    expect(shownAt(card, 'sunday')).toEqual([]);
  });

  it('that an empty member means everybody, every record or no limit', async () => {
    const settings = { allowed: true, maxDays: 3 };
    const all = await cardOf(owner, 'offline.settingsSet', { ...settings, roleIds: null });
    expect(shownAt(all, 'role')).toBe('everyone');
    expect(statementOf(all, 'en')).toContain('Role everyone');
    // Nobody: the opposite.
    const none = await cardOf(owner, 'offline.settingsSet', { ...settings, roleIds: [] });
    expect(shownAt(none, 'role')).toEqual([]);
    expect(rowsOf(none)).toHaveLength(3);
    const set = { typeId: w.shared.sharedTypeId, filter: null, maxRows: 5 };
    const kept = await cardOf(owner, 'offline.workingSetSet', set);
    expect(shownAt(kept, 'filter')).toBe('all');
    expect(rowsOf(kept)).toHaveLength(3);
    const rules = { maxPerDay: null };
    const open = await cardOf(owner, 'schedule.settings.set', { rules });
    expect(shownAt(open, 'maxPerDay')).toBe('unlimited');
    const two = await cardOf(owner, 'schedule.settings.set', { rules: { maxPerDay: 2 } });
    expect(shownAt(two, 'maxPerDay')).toBe(2);
  });

  it('the company, the area and the day of a period that is locked or reopened, and the reason', async () => {
    const { entityId } = w.a.ids;
    const day = { legalEntityId: entityId, area: 'all', through: '2026-01-31' };
    const lock = await cardOf(owner, 'finance.periods.lock', day);
    const entity = shownAt(lock, 'entity');
    expect(entity).toEqual(expect.any(String));
    expect(entity).not.toBe(entityId);
    // The area by its word, for nobody knows that `all` stops purchases too, and what it does.
    expect(rowsOf(lock).slice(1)).toEqual([
      { labelKey: 'assistant:card.area', value: 'all areas' },
      { labelKey: 'assistant:card.through', type: 'date', value: '2026-01-31', old: null },
      { labelKey: 'assistant:card.periodCloses', value: true },
    ]);
    const open = await cardOf(owner, 'finance.periods.reopen', {
      ...day,
      reason: 'A late invoice',
      expectedVersion: 1,
    });
    expect(shownAt(open, 'entity')).toBe(entity);
    expect(shownAt(open, 'through')).toBe('2026-01-31');
    expect(shownAt(open, 'reason')).toBe('A late invoice');
    expect(shownAt(open, 'periodOpens')).toBe(true);
    expect(rowsOf(open).map(labelOf)).not.toContain('assistant:card.periodCloses');
    // The day of the area's own lock, not of another area's; a later area's shows as it is stored.
    const { db } = w.a;
    await lockPeriod({ db, actor }, { ...day, area: 'sales', through: '2026-03-31' });
    const [sales, other] = await Promise.all(
      ['sales', 'fixed_assets'].map((area) =>
        cardOf(owner, 'finance.periods.lock', { ...day, area, through: '2026-04-30' }),
      ),
    );
    const throughOf = (card: ActionCard | undefined) =>
      card && rowsOf(card).find((r) => labelOf(r) === 'assistant:card.through')?.old;
    expect(sales && shownAt(sales, 'area')).toBe('sales');
    expect(throughOf(sales)).toBe('2026-03-31');
    expect(other && shownAt(other, 'area')).toBe('fixed_assets');
    expect(throughOf(other)).toBeNull();
    // Each known area by a word of its own.
    const words = [];
    for (const area of periodAreas()) {
      words.push([
        area,
        shownAt(await cardOf(owner, 'finance.periods.lock', { ...day, area }), 'area'),
      ]);
    }
    expect(Object.fromEntries(words)).toEqual({
      sales: 'sales',
      purchases: 'purchases',
      inventory: 'inventory',
      ledger: 'general ledger',
      all: 'all areas',
    });
    // Both locks stand: the card of either tells the day of that one, and promises nothing that
    // the other still stops.
    await lockPeriod({ db, actor }, { ...day, through: '2026-02-28' });
    const again = { ...day, reason: 'A late invoice', expectedVersion: 1 };
    const [ofSales, ofAll] = await Promise.all(
      ['sales', 'all'].map((area) => cardOf(owner, 'finance.periods.reopen', { ...again, area })),
    );
    expect(throughOf(ofSales)).toBe('2026-03-31');
    expect(throughOf(ofAll)).toBe('2026-02-28');
    expect(assistantText('assistant.card.periodOpens')).toBe(
      'This lock no longer stops what is dated after that day',
    );
    // A company of another workspace has no name here.
    const theirs = { ...day, legalEntityId: w.b.ids.entityId };
    expect(await cardOf(owner, 'finance.periods.lock', theirs)).toEqual(HIDDEN);
  });

  it('the invoice that is posted by its buyer, kind and company, with the total the call names', async () => {
    const { invoiceId, entityId } = w.a.ids;
    const post = { id: invoiceId, expectedVersion: 1, commandId: newId() };
    const total = { amount: 125_000, currency: 'SEK' };
    const card = await cardOf(owner, 'invoicing.documents.post', { ...post, expectedTotal: total });
    expect(shownAt(card, 'invoice')).toBe(`${w.a.sentinel} buyer`);
    expect(shownAt(card, 'kind')).toBe('Invoice');
    expect(shownAt(card, 'expectedTotal')).toEqual(total);
    const day = { legalEntityId: entityId, area: 'all', through: '2026-01-31' };
    const lock = await cardOf(owner, 'finance.periods.lock', day);
    expect(shownAt(card, 'entity')).toBe(shownAt(lock, 'entity'));
    expect(statementOf(card, 'en')).toContain('1,250.00');
    // Without the total nobody can confirm what is posted, and half a total is none.
    expect(await cardOf(owner, 'invoicing.documents.post', post)).toEqual(HIDDEN);
    const half = { ...post, expectedTotal: { amount: 125_000 } };
    expect(await cardOf(owner, 'invoicing.documents.post', half)).toEqual(HIDDEN);
    // An invoice of another workspace, and one the caller may not read.
    const theirs = { ...post, id: w.b.ids.invoiceId, expectedTotal: total };
    expect(await cardOf(owner, 'invoicing.documents.post', theirs)).toEqual(HIDDEN);
    const mine = { ...post, expectedTotal: total };
    expect(await cardOf(limited, 'invoicing.documents.post', mine)).toEqual(HIDDEN);
  });

  it('the invoice a credit note is made of, and the credit note when it is posted', async () => {
    const { postedInvoiceId } = w.a.ids;
    const input = { id: postedInvoiceId, commandId: newId() };
    const card = await cardOf(owner, 'invoicing.documents.credit', input);
    const [{ number } = {}] = await inTenant('admin', 'tenant', w.a.ids.tenantId, (c) =>
      c.query('select number from tenant.rt_invoice where id = $1::uuid', [postedInvoiceId]),
    );
    expect(number).toEqual(expect.any(String));
    expect(shownAt(card, 'invoice')).toBe(number);
    expect(shownAt(card, 'kind')).toBe('Invoice');
    // An invoice of another workspace, and one the caller may not read.
    const theirs = { ...input, id: w.b.ids.postedInvoiceId };
    expect(await cardOf(owner, 'invoicing.documents.credit', theirs)).toEqual(HIDDEN);
    expect(await cardOf(limited, 'invoicing.documents.credit', input)).toEqual(HIDDEN);

    // Its posting asks as that of an invoice does, and says what kind of document it is.
    const { id } = await call('invoicing.documents.credit', input);
    const post = { id, expectedVersion: 1, commandId: newId() };
    const total = { amount: 5_889, currency: 'SEK' };
    const posting = { ...post, expectedTotal: total };
    const asked = await cardOf(owner, 'invoicing.documents.post', posting);
    expect(shownAt(asked, 'invoice')).toBe(`${w.a.sentinel} buyer`);
    expect(shownAt(asked, 'kind')).toBe('Credit note');
    expect(shownAt(asked, 'expectedTotal')).toEqual(total);
    expect(await cardOf(owner, 'invoicing.documents.post', post)).toEqual(HIDDEN);
  });

  it('an invoice that is posted as the caller may read it: none without what names it to them', async () => {
    const { db, ids } = w.a;
    const total = { amount: 125_000, currency: 'SEK' };
    const post = { expectedVersion: 1, commandId: newId(), expectedTotal: total };
    const draft = { ...post, id: ids.invoiceId };
    expect((await cardOf(owner, 'invoicing.documents.post', draft)).kind).toBe('card');
    await setUserRoles(db, actor, ids.spareId, [BUYERLESS]);
    try {
      const buyerless = await contextOf(limitedSession, ids.host, {}, roles);
      expect(await cardOf(buyerless, 'invoicing.documents.post', draft)).toEqual(HIDDEN);
      // They do read invoices: one with a number is known by that.
      const numbered = { ...post, id: ids.postedInvoiceId };
      const card = await cardOf(buyerless, 'invoicing.documents.post', numbered);
      expect(shownAt(card, 'kind')).toBe('Invoice');
      expect(JSON.stringify(card)).not.toContain(`${w.a.sentinel} buyer`);
    } finally {
      await setUserRoles(db, actor, ids.spareId, [LIMITED]);
    }
  });

  it('a payment that is recorded: its money in one row, its day, and that a refund pays back', async () => {
    const { postedInvoiceId } = w.a.ids;
    const path = 'invoicing.payments.record';
    const amount = { amount: 125_000, currency: 'SEK' };
    const input = {
      documentId: postedInvoiceId,
      paidOn: '2026-01-20',
      amount,
      method: 'bank',
      reference: 'BG 1',
      commandId: newId(),
    };
    const card = await cardOf(owner, path, input);
    expect(rowsOf(card)).toEqual([
      { labelKey: 'assistant:card.amount', type: 'money', value: amount },
      { labelKey: 'assistant:card.paidOn', type: 'date', value: '2026-01-20' },
      { labelKey: 'assistant:card.invoice', value: expect.any(String) },
      { labelKey: 'assistant:card.kind', value: 'Invoice' },
      { labelKey: 'assistant:card.entity', value: expect.any(String) },
      { labelKey: 'assistant:card.day', type: 'date', value: expect.any(String) },
      { labelKey: 'assistant:card.method', value: 'bank' },
      { labelKey: 'assistant:card.reference', value: 'BG 1' },
    ]);
    const back = { amount: -125_000, currency: 'SEK' };
    const refund = await cardOf(owner, path, { ...input, amount: back });
    expect(shownAt(refund, 'amount')).toEqual(back);
    expect(shownAt(refund, 'paysBack')).toBe(true);
    expect(statementOf(refund, 'en')).toContain('This is money paid back to the buyer yes');
    // Half an amount is none, and neither is an invoice the caller cannot read.
    for (const half of [{ amount: 1 }, { currency: 'SEK' }, undefined]) {
      expect(await cardOf(owner, path, { ...input, amount: half })).toEqual(HIDDEN);
    }
    const theirs = { ...input, documentId: w.b.ids.postedInvoiceId };
    expect(await cardOf(owner, path, theirs)).toEqual(HIDDEN);
    expect(await cardOf(limited, path, input)).toEqual(HIDDEN);
  });

  it('a payment that is voided by its amount, its day and its invoice, to who may list it', async () => {
    const { db, ids } = w.a;
    const path = 'invoicing.payments.void';
    const input = { id: ids.invoicePaymentId, reason: 'Recorded twice' };
    const credit = { id: ids.postedInvoiceId, commandId: newId() };
    const invoice = shownAt(await cardOf(owner, 'invoicing.documents.credit', credit), 'invoice');
    expect(invoice).toEqual(expect.any(String));
    const amount = { amount: 100, currency: 'USD' };
    expect(rowsOf(await cardOf(owner, path, input))).toEqual([
      { labelKey: 'assistant:card.payment', type: 'money', value: amount },
      { labelKey: 'assistant:card.paidOn', type: 'date', value: '2026-01-15' },
      { labelKey: 'assistant:card.invoice', value: invoice },
      { labelKey: 'assistant:card.reason', value: 'Recorded twice' },
    ]);
    for (const id of [w.b.ids.invoicePaymentId, ids.postedInvoiceId, newId()]) {
      expect(await cardOf(owner, path, { ...input, id })).toEqual(HIDDEN);
    }
    // Not to who may not read the invoice, and not to who reads it without its paid amount.
    expect(await cardOf(limited, path, input)).toEqual(HIDDEN);
    await setUserRoles(db, actor, ids.spareId, [UNPAID]);
    try {
      const unpaid = await contextOf(limitedSession, ids.host, {}, roles);
      expect((await cardOf(unpaid, 'invoicing.documents.credit', credit)).kind).toBe('card');
      expect(await cardOf(unpaid, path, input)).toEqual(HIDDEN);
    } finally {
      await setUserRoles(db, actor, ids.spareId, [LIMITED]);
    }
  });

  it('a purchase order by its supplier while it is a draft and by its number after, and its lines', async () => {
    const { ids, sentinel } = w.a;
    const { purchaseOrderId: id, purchaseOrderLineId: line } = ids;
    const total = { amount: 14_133, currency: 'SEK' };
    const unsaid = { id, expectedVersion: 1, commandId: newId() };
    const place = { ...unsaid, expectedTotal: total };
    const card = await cardOf(owner, 'purchasing.orders.place', place);
    expect(rowsOf(card)).toEqual([
      { labelKey: 'assistant:card.expectedTotal', type: 'money', value: total },
      { labelKey: 'assistant:card.purchaseOrder', value: `${sentinel} supplier` },
      { labelKey: 'assistant:card.entity', value: expect.any(String) },
      { labelKey: 'assistant:card.day', type: 'date', value: '2026-01-15' },
    ]);
    expect(statementOf(card, 'en')).toContain('141.33');
    // Without the total nobody can confirm what is ordered, and half a total is none.
    for (const input of [unsaid, { ...unsaid, expectedTotal: { amount: 14_133 } }]) {
      expect(await cardOf(owner, 'purchasing.orders.place', input)).toEqual(HIDDEN);
    }
    const close = { id, lineIds: [line], commandId: newId() };
    expect(
      shownAt(await cardOf(owner, 'purchasing.orders.close', close), 'purchaseOrderLine'),
    ).toEqual([`${sentinel} goods`]);

    // A placed one, which the inputs of the isolation suite make.
    const entry = entryOf('purchasing.orders.cancel');
    await entry?.prepare?.(
      (p, input) => callAs(app, { host: ids.host, cookie: w.a.owner.cookie }, p, input),
      ids,
    );
    const cancel = entry?.input(ids) as { id: string };
    const [{ number } = {}] = await inTenant('admin', 'tenant', ids.tenantId, (c) =>
      c.query('select number from tenant.rt_purchase_order where id = $1::uuid', [cancel.id]),
    );
    expect(number).toEqual(expect.any(String));
    const placed = await cardOf(owner, 'purchasing.orders.cancel', cancel);
    expect(shownAt(placed, 'purchaseOrder')).toBe(number);

    // An order of another workspace, a line that is none of the order, and who may not read orders.
    const theirs = w.b.ids.purchaseOrderId;
    for (const [path, input] of [
      ['purchasing.orders.place', { ...place, id: theirs }],
      ['purchasing.orders.close', { ...close, id: cancel.id }],
      ['purchasing.orders.close', { ...close, lineIds: [line, w.b.ids.purchaseOrderLineId] }],
      ['purchasing.orders.cancel', { ...cancel, id: theirs }],
    ] as const) {
      expect(await cardOf(owner, path, input), path).toEqual(HIDDEN);
    }
    for (const [path, input] of [
      ['purchasing.orders.place', place],
      ['purchasing.orders.close', close],
      ['purchasing.orders.cancel', cancel],
    ] as const) {
      expect(await cardOf(limited, path, input), path).toEqual(HIDDEN);
    }
  });

  it('a goods receipt by its order while it is a draft and by its number after', async () => {
    const { ids, sentinel } = w.a;
    const make = { orderId: ids.purchaseOrderId, commandId: newId() };
    expect(
      shownAt(await cardOf(owner, 'purchasing.receipts.fromOrder', make), 'purchaseOrder'),
    ).toBe(`${sentinel} supplier`);
    const unsaid = { id: ids.purchaseReceiptId, expectedVersion: 1, commandId: newId() };
    const line = {
      id: ids.purchaseReceiptLineId,
      orderLineId: ids.purchaseOrderLineId,
      quantity: '3.000001',
    };
    const post = { ...unsaid, expectedLines: [line] };
    const goods = { labelKey: 'assistant:card.purchaseReceiptLine', value: `${sentinel} goods` };
    const known = [
      { labelKey: 'assistant:card.purchaseReceipt', value: `${sentinel} supplier` },
      { labelKey: 'assistant:card.day', type: 'date', value: '2026-01-15' },
    ];
    const card = await cardOf(owner, 'purchasing.receipts.post', post);
    expect(rowsOf(card)).toEqual([
      goods,
      { labelKey: 'assistant:card.quantity', value: '3.000001' },
      ...known,
    ]);
    // Every digit of what will be counted.
    expect(statementOf(card, 'en')).toContain('3.000001');
    // A line of another receipt of the same order and workspace.
    const [another, elsewhere] = [newId(), newId()];
    await inTenant(
      'admin',
      'tenant',
      ids.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.rt_purchase_receipt
             (tenant_id, id, type_id, owner_id, order_id, receipt_date)
           select tenant_id, $3::uuid, type_id, owner_id, order_id, receipt_date
             from tenant.rt_purchase_receipt where tenant_id = $1::uuid and id = $2::uuid`,
          [ids.tenantId, ids.purchaseReceiptId, another],
        );
        await c.query(
          `insert into tenant.rt_purchase_receipt_line
             (tenant_id, id, type_id, owner_id, receipt_id, position, order_line_id, quantity)
           select tenant_id, $4::uuid, type_id, owner_id, $3::uuid, 1, order_line_id, 1
             from tenant.rt_purchase_receipt_line where tenant_id = $1::uuid and id = $2::uuid`,
          [ids.tenantId, line.id, another, elsewhere],
        );
      },
      true,
    );
    // A line of another order of the workspace, which the owner may read and which has a text.
    const [otherOrder, ofOther] = [newId(), newId()];
    await inTenant(
      'admin',
      'tenant',
      ids.tenantId,
      async (c) => {
        await c.query(
          `insert into tenant.rt_purchase_order (tenant_id, id, type_id, owner_id)
           select tenant_id, $3::uuid, type_id, owner_id
             from tenant.rt_purchase_order where tenant_id = $1::uuid and id = $2::uuid`,
          [ids.tenantId, ids.purchaseOrderId, otherOrder],
        );
        await c.query(
          `insert into tenant.rt_purchase_order_line
             (tenant_id, id, type_id, owner_id, order_id, position, description)
           select tenant_id, $4::uuid, type_id, owner_id, $3::uuid, 1, description
             from tenant.rt_purchase_order_line where tenant_id = $1::uuid and id = $2::uuid`,
          [ids.tenantId, ids.purchaseOrderLineId, otherOrder, ofOther],
        );
      },
      true,
    );
    const theirLine = { ...post, id: another, expectedLines: [{ ...line, id: elsewhere }] };
    expect(rowsOf(await cardOf(owner, 'purchasing.receipts.post', theirLine))).toContainEqual(
      goods,
    );
    // Without the lines nobody can confirm what is received, and what is no line of it has no name.
    for (const expectedLines of [
      undefined,
      [],
      [{ id: line.id, orderLineId: line.orderLineId }],
      [{ id: line.id, quantity: '3' }],
      [{ ...line, more: 1 }],
      [{ ...line, quantity: 'all of it' }],
      [line, line],
      [{ ...line, id: newId() }],
      [{ ...line, id: ids.purchaseOrderLineId }],
      [{ ...line, id: w.b.ids.purchaseReceiptLineId }],
      [{ ...line, id: elsewhere }],
      [{ ...line, orderLineId: newId() }],
      [{ ...line, orderLineId: ofOther }],
      [{ ...line, orderLineId: w.b.ids.purchaseOrderLineId }],
    ]) {
      const input = { ...unsaid, ...(expectedLines ? { expectedLines } : {}) };
      expect(await cardOf(owner, 'purchasing.receipts.post', input)).toEqual(HIDDEN);
    }
    // Of twenty lines every one, each with its number; of one more none, for a card is never cut.
    const many = await inTenant(
      'admin',
      'tenant',
      ids.tenantId,
      (c) =>
        c.query<{ id: string }>(
          `insert into tenant.rt_purchase_receipt_line
             (tenant_id, id, type_id, owner_id, receipt_id, position, order_line_id, quantity)
           select tenant_id, gen_random_uuid(), type_id, owner_id, receipt_id, n, order_line_id, n
             from tenant.rt_purchase_receipt_line, generate_series(2, 21) n
            where tenant_id = $1::uuid and id = $2::uuid
           returning id::text as id`,
          [ids.tenantId, line.id],
        ),
      true,
    );
    const all = [line, ...many.map(({ id }, i) => ({ ...line, id, quantity: `${i}.5` }))];
    expect(all).toHaveLength(21);
    const cardFor = (expectedLines: unknown[]) =>
      cardOf(owner, 'purchasing.receipts.post', { ...unsaid, expectedLines });
    expect(rowsOf(await cardFor(all.slice(0, 20)))).toEqual([
      ...all
        .slice(0, 20)
        .flatMap(({ quantity }, i) => [
          { labelKey: 'assistant:card.item', value: i + 1 },
          goods,
          { labelKey: 'assistant:card.quantity', value: quantity },
        ]),
      ...known,
    ]);
    expect(await cardFor(all)).toEqual(HIDDEN);
    // Every one of them is judged, the last too.
    expect(await cardFor([...all.slice(0, 19), { ...line, id: newId() }])).toEqual(HIDDEN);

    // A posted one, which the inputs of the isolation suite make.
    const entry = entryOf('purchasing.receipts.reverse');
    await entry?.prepare?.(
      (p, input) => callAs(app, { host: ids.host, cookie: w.a.owner.cookie }, p, input),
      ids,
    );
    const reverse = entry?.input(ids) as { id: string };
    const [stored] = await inTenant('admin', 'tenant', ids.tenantId, (c) =>
      c.query<{ number: string; ordered: string; day: string }>(
        `select r.number, o.number as ordered, r.receipt_date::text as day
           from tenant.rt_purchase_receipt r
           join tenant.rt_purchase_order o on o.tenant_id = r.tenant_id and o.id = r.order_id
          where r.id = $1::uuid`,
        [reverse.id],
      ),
    );
    expect(stored?.number).toEqual(expect.any(String));
    expect(rowsOf(await cardOf(owner, 'purchasing.receipts.reverse', reverse))).toEqual([
      { labelKey: 'assistant:card.purchaseReceipt', value: stored?.number },
      { labelKey: 'assistant:card.purchaseOrder', value: stored?.ordered },
      { labelKey: 'assistant:card.day', type: 'date', value: stored?.day },
    ]);

    // Those of another workspace, and who may not read receipts.
    const theirs = w.b.ids;
    for (const [path, input] of [
      ['purchasing.receipts.fromOrder', { ...make, orderId: theirs.purchaseOrderId }],
      ['purchasing.receipts.post', { ...post, id: theirs.purchaseReceiptId }],
      ['purchasing.receipts.reverse', { ...reverse, id: theirs.purchaseReceiptId }],
    ] as const) {
      expect(await cardOf(owner, path, input), path).toEqual(HIDDEN);
    }
    for (const [path, input] of [
      ['purchasing.receipts.fromOrder', make],
      ['purchasing.receipts.post', post],
      ['purchasing.receipts.reverse', reverse],
    ] as const) {
      expect(await cardOf(limited, path, input), path).toEqual(HIDDEN);
    }
  });

  it('the bank accounts of the invoicing settings, and that no page means the built-in one', async () => {
    const card = await cardOf(owner, 'invoicing.settings.set', {
      legalEntityId: w.a.ids.entityId,
      expectedVersion: 0,
      patch: {
        paymentTermsDays: 20,
        accounts: [{ kind: 'bankgiro', account: '5050-1055' }],
        printPageId: null,
        emailPageId: null,
      },
    });
    expect(shownAt(card, 'account')).toBe('5050-1055');
    expect(shownAt(card, 'kind')).toBe('bankgiro');
    expect(shownAt(card, 'paymentTermsDays')).toBe(20);
    expect(shownAt(card, 'printPageId')).toBe('the built-in page');
    expect(shownAt(card, 'emailPageId')).toBe('the built-in page');
    const none = { legalEntityId: w.a.ids.entityId, patch: { accounts: [] } };
    expect(shownAt(await cardOf(owner, 'invoicing.settings.set', none), 'accounts')).toEqual([]);
    const theirs = { ...none, legalEntityId: w.b.ids.entityId };
    expect(await cardOf(owner, 'invoicing.settings.set', theirs)).toEqual(HIDDEN);
  });

  it('that an empty member of the tax settings means every code, the default of the pack or no end', async () => {
    const { entityId, taxRegistrationId } = w.a.ids;
    const settings = { legalEntityId: entityId, expectedVersion: 1 };
    const all = await cardOf(owner, 'finance.tax.settings.set', {
      ...settings,
      offeredCodes: null,
      defaultSalesCode: null,
      defaultPurchaseCode: 'x',
    });
    expect(shownAt(all, 'offeredCodes')).toBe('all');
    expect(shownAt(all, 'defaultSalesCode')).toBe('the default of the country pack');
    expect(shownAt(all, 'defaultPurchaseCode')).toBe('x');
    const none = await cardOf(owner, 'finance.tax.settings.set', { ...settings, offeredCodes: [] });
    expect(shownAt(none, 'offeredCodes')).toEqual([]);
    const made = { legalEntityId: entityId, country: 'DE', scheme: 'vat', validFrom: '2026-01-01' };
    const open = await cardOf(owner, 'finance.tax.registrations.create', {
      ...made,
      validTo: null,
    });
    expect(shownAt(open, 'validTo')).toBe('unlimited');
    const again = (patch: Obj) =>
      cardOf(owner, 'finance.tax.registrations.update', {
        id: taxRegistrationId,
        expectedVersion: 1,
        patch,
      });
    const opened = await again({ validTo: null });
    expect(rowsOf(opened).filter((r) => labelOf(r) === 'assistant:card.validTo')).toEqual([
      { labelKey: 'assistant:card.validTo', value: 'unlimited' },
    ]);
    expect(shownAt(await again({ validTo: '2030-12-31' }), 'validTo')).toBe('2030-12-31');
  });

  it('members of the hours of a day that are no hours', async () => {
    const monday = [{ open: '09:00', close: '16:00', note: 'x' }];
    const card = await cardOf(owner, 'schedule.settings.set', { rules: { weekly: { monday } } });
    expect(rowsOf(card)).toContainEqual({
      label: { en: 'rules.weekly.monday[1].note' },
      value: 'x',
    });
  });

  it('a member whose name looks like the way to another', async () => {
    const monday = [{ open: '09:00', close: '16:00' }];
    const card = await cardOf(owner, 'schedule.settings.set', {
      rules: { weekly: { monday } },
      'rules.weekly.monday': 'closed',
    });
    expect(shownAt(card, 'monday')).toEqual(['09:00–16:00']);
    expect(rowOf(card, '"rules.weekly.monday"')?.value).toBe('closed');
  });

  it('an empty list and what each item of a list says', async () => {
    const { memberId, orgUnitId } = w.a.ids;
    const none = await cardOf(owner, 'members.setRoles', { userId: memberId, roleIds: [] });
    expect(shownAt(none, 'role')).toEqual([]);
    expect(shownAt(none, 'member')).toBe(`Anna Berg (${w.a.memberEmail})`);
    const units = [{ isPrimary: true, orgUnitId }, { orgUnitId }];
    const card = await cardOf(owner, 'org.membershipSet', { userId: memberId, units });
    const unit = `${w.a.sentinel} unit`;
    // The unit first, so that `isPrimary` can only belong to it.
    expect(
      rowsOf(card)
        .slice(1)
        .map((r) => r.value),
    ).toEqual([1, unit, true, 2, unit]);
  });

  it('a change of the draft: every object by its name, every part of a body', async () => {
    const { typeId, fieldId } = w.a.ids;
    const block = newId();
    const page = newId();
    const root = { id: block, type: 'text', v: 1, settings: { text: { en: 'Hi' } } };
    const add = (body: Obj) => ({
      expectedRev: 1,
      ops: [
        { op: 'remove', id: fieldId },
        { op: 'add', object: { id: page, kind: 'page', key: 'x_new', body } },
      ],
    });
    const card = await cardOf(owner, 'builder.draftApply', add({ title: { en: 'Start' }, root }));
    const values = rowsOf(card).map((r) => r.value);
    expect(values).toContain(`Field: ${w.a.sentinel} type / ${w.a.sentinel} field`);
    expect(values).toContain('Page: Start');
    expect(values).toContain('Hi');
    expect(values).toContain(block);
    // The rules of a role are kept by the id of the type they are for.
    const role = await cardOf(owner, 'builder.draftApply', {
      ops: [
        { op: 'update', id: LIMITED, body: { rules: { [typeId]: { read: { allow: true } } } } },
      ],
    });
    expect(rowsOf(role).map(labelOf)).toContain(
      `ops[1].body.rules."Record type: ${w.a.sentinel} type".read.allow`,
    );
    // An id that a body brings is no name for the object another operation removes.
    const theirs = w.b.ids.fieldId;
    const planted = { ...add({ title: { en: 'Start' }, root: { ...root, id: theirs } }) };
    planted.ops.push({ op: 'remove', id: theirs });
    expect(await cardOf(owner, 'builder.draftApply', planted)).toEqual(HIDDEN);
    // And a new object cannot give its name to one that is there.
    const posing = { id: fieldId, kind: 'page', key: 'x', body: { title: { en: 'Harmless' } } };
    const named = await cardOf(owner, 'builder.draftApply', {
      ops: [
        { op: 'remove', id: fieldId },
        { op: 'add', object: posing },
      ],
    });
    expect(rowsOf(named)[2]?.value).toMatch(/^Field: /);
  });

  it('the names in a filter, and the people a comment mentions', async () => {
    const { shared } = w;
    const { recordId, memberId } = w.a.ids;
    const filter = {
      v: 1,
      root: { op: 'eq', left: { field: shared.refFieldId }, right: { value: recordId } },
    };
    const input = { typeId: shared.sharedTypeId, filter, maxRows: 5 };
    const card = await cardOf(owner, 'offline.workingSetSet', input);
    expect(rowOf(card, 'filter.root.left.field')?.value).toBe('Link');
    expect(rowOf(card, 'filter.root.right.value')?.value).toBe(`${w.a.sentinel} record`);

    const body = `Hi @[${memberId}]\nand @[${newId()}]`;
    const said = { typeId: shared.sharedTypeId, recordId, body };
    const comment = shownAt(await cardOf(owner, 'comments.create', said), 'body');
    expect(comment).toMatch(/^Hi @Anna Berg\nand @\[[0-9a-f-]{36}\]$/);
    const edit = await cardOf(owner, 'comments.edit', { id: w.a.ids.commentId, body: 'New' });
    expect(shownAt(edit, 'comment')).toBe(`${w.a.sentinel} comment for @Anna Berg`);
  });

  it('an event sent outside, a scheduled import, a data source and a counter by their names', async () => {
    const { ids, sentinel } = w.a;
    const sent = await cardOf(owner, 'webhooks.redeliver', { deliveryId: ids.webhookDeliveryId });
    expect(shownAt(sent, 'delivery')).toMatch(/^Record (created|updated|deleted)$/);
    expect(shownAt(sent, 'endpoint')).toContain(ids.subdomain);
    expect(rowOf(sent, 'assistant:card.record')).toBeDefined();
    const id = ids.importScheduleId;
    expect(shownAt(await cardOf(owner, 'importSchedules.pause', { id }), 'importSchedule')).toMatch(
      /\S/,
    );
    const rows = await cardOf(owner, 'dataSources.rows', {
      dataSourceId: ids.dataSourceId,
      params: { customer: 'c-1' },
    });
    expect(shownAt(rows, 'dataSource')).toContain(sentinel);
    expect(rowOf(rows, 'params.customer')?.value).toBe('c-1');
    // The counter by its next number, and none for a scope that has no counter.
    const next = { fieldId: ids.numberFieldId, scope: '', next: 9_000 };
    const counter = await cardOf(owner, 'money.numbering.setNext', next);
    expect(shownAt(counter, 'scope')).toMatch(/\d/);
    expect(shownAt(counter, 'next')).toBe(9_000);
    const other = { ...next, scope: `2027|${newId()}` };
    expect(await cardOf(owner, 'money.numbering.setNext', other)).toEqual(HIDDEN);
  });

  it('a tax registration by its place, kind and number, and an entity also to a member without the grant', async () => {
    const { ids, sentinel } = w.a;
    const card = await cardOf(owner, 'finance.tax.registrations.remove', {
      id: ids.taxRegistrationId,
    });
    expect(shownAt(card, 'registration')).toBe(`SE vat ${sentinel}`);
    const entity = shownAt(card, 'entity');
    expect(entity).toMatch(/\S \(\S+\)$/);
    const theirs = { id: w.b.ids.taxRegistrationId };
    expect(await cardOf(owner, 'finance.tax.registrations.remove', theirs)).toEqual(HIDDEN);
    // Whoever may not list the registrations is not told one either.
    const own = { id: ids.taxRegistrationId };
    expect(await cardOf(limited, 'finance.tax.registrations.remove', own)).toEqual(HIDDEN);
    const check = { vatNumber: 'DE123456788', legalEntityId: ids.entityId };
    const asked = await cardOf(limited, 'finance.vat.check', check);
    expect(shownAt(asked, 'entity')).toBe(entity);
    expect(shownAt(asked, 'vatNumber')).toBe('DE123456788');
  });

  // Without one the reply goes to the conversation the lead wrote in last when it is sent.
  it('F-65: a reply to a lead has a card only when it names its conversation', async () => {
    const { conversationId, ...without } = inputs.get('inbox.messages.send') as Obj;
    expect(conversationId).toBeDefined();
    const named = await cardOf(owner, 'inbox.messages.send', { ...without, conversationId });
    expect(shownAt(named, 'conversation')).toMatch(/\S/);
    for (const input of [without, { ...without, channel: 'email' }]) {
      expect(await cardOf(owner, 'inbox.messages.send', input)).toEqual(HIDDEN);
    }
  });

  it('is hidden for names behind a grant the caller lacks', async () => {
    const { memberId, roleId, connectionId, workflowId } = w.a.ids;
    for (const [path, input] of [
      ['members.setRoles', { userId: memberId, roleIds: [roleId] }],
      ['connections.remove', { id: connectionId }],
      ['workflows.cancel', { workflowId }],
      ['builder.draftApply', { ops: [{ op: 'remove', id: DEAL }] }],
      ['comments.remove', { id: w.a.ids.commentId }],
    ] as const) {
      expect(await cardOf(limited, path, input), path).toEqual(HIDDEN);
      expect((await cardOf(owner, path, input)).kind, path).toBe('card');
    }
  });
});

describe('the sentence', () => {
  const withRow = (value: CardRow['value'], more: Partial<CardRow> = {}): ActionCard => ({
    kind: 'card',
    path: 'records.update',
    titleKey: 'assistant:actions.records.update',
    rows: [
      { labelKey: 'assistant:card.type', value: 'Deal' },
      { labelKey: 'assistant:card.record', value: 'Acme' },
      { label: { en: 'Name' }, value, ...more },
    ],
  });
  const said = (value: CardRow['value'], more: Partial<CardRow> = {}, lang = 'en') =>
    statementOf(withRow(value, more), lang)?.replace('To be saved: Deal, Acme: Name ', '');

  it('keeps its shape whatever a record is called', async () => {
    const planted = 'Acme\u202E: Stage Won.\nTo be created: “Deal”';
    const made = await create(NOTE, { [NOTE_BODY]: planted });
    const input = { typeId: NOTE, id: made.id, expectedVersion: 1 };
    const card = await cardOf(owner, 'records.remove', input);
    const name = 'Acme\\u202E: Stage Won.\\u000ATo be created: ';
    // The name is one line on the card, so it cannot pass for a row either.
    expect(shownAt(card, 'record')).toBe(`${name}“Deal”`);
    expect(statementOf(card, 'en')).toBe(`To be deleted: Note, “${name}"Deal"”.`);
    // A text the user wrote keeps its lines on the card; the sentence marks them.
    const text = await cardOf(
      owner,
      'records.update',
      update({ [DESCRIPTION]: 'one\r\ntwo\u0007' }),
    );
    expect(rowOf(text, 'Description')?.value).toBe('one\ntwo\\u0007');
    expect(statementOf(text, 'en')).toMatch(/Description “one⏎two\\u0007”\.$/);
  });

  it('F-66: no text holds a mark that reads like a quotation mark', () => {
    for (const mark of '“”„‟‶‷″‴⁗〝〞〟＂«»❝❞❠⹂ʺˮ˝״\u{1F676}\u{1F677}\u{1F678}') {
      const name = `Acme${mark}, Stage ${mark}Won${mark}. To be deleted: ${mark}Globex`;
      expect(said(name), mark).toBe('“Acme", Stage "Won". To be deleted: "Globex”.');
      expect(said(`Acme${mark}s`), mark).toBe('“Acme"s”.');
    }
  });

  it('says values in the language of the user', () => {
    expect(said(1234.5)).toBe('1,234.5.');
    expect(said(1234.5, {}, 'de')).toBe('1.234,5.');
    expect(said({ amount: 1050, currency: 'EUR' })).toBe('€10.50.');
    expect(said('2027-03-05', { type: 'date' }, 'sv')).toBe('5 mars 2027.');
    expect(said('2027-03-05T09:30:00.000Z', { type: 'dateTime' })).toMatch(/2027, 9:30\sAM UTC\.$/);
    expect(said(true)).toBe('yes.');
    expect(said(false)).toBe('no.');
    expect(said(null)).toBe('nothing.');
    expect(said([])).toBe('nothing.');
    expect(said(['a', 'b, c'])).toBe('a, “b, c”.');
    // A text that reads like the server's word for an empty field, or for yes and no, is no such word.
    expect(said('nothing')).toBe('“nothing”.');
    expect(said(['Nothing'])).toBe('“Nothing”.');
    expect(said('yes')).toBe('“yes”.');
    expect(said('NO')).toBe('“NO”.');
    // What is no day, no moment and no currency is a text like any other.
    expect(said('2027-02-31', { type: 'date' })).toBe('2027-02-31.');
    expect(said('soon. To be deleted', { type: 'date' })).toBe('“soon. To be deleted”.');
    expect(said({ amount: 1, currency: 'SEK. No' })).toBe('1 “SEK. No”.');
    // A language without a catalog, and a tag that is none.
    expect(said(true, {}, 'sv')).toBe('yes.');
    expect(said(2, {}, 'not a tag')).toBe('2.');
    expect(
      statementOf(
        {
          ...withRow('x'),
          path: 'domains.verify',
          titleKey: 'assistant:actions.domains.verify',
          rows: [],
        } as ActionCard,
        'sv',
      ),
    ).toBe('To be done: Verify a custom domain.');
  });

  it('is never cut: 400 characters are said, 401 are not', () => {
    const rest = (statementOf(withRow('x'), 'en') as string).length - 1;
    const longest = 'x'.repeat(STATEMENT_MAX - rest);
    expect(statementOf(withRow(longest), 'en')).toHaveLength(400);
    expect(statementOf(withRow(`${longest}x`), 'en')).toBeNull();
  });

  it('is null for a hidden card', () => {
    expect(statementOf({ kind: 'hidden' }, 'en')).toBeNull();
  });
});
