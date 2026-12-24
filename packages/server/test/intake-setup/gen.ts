// Generated set-ups for KIMP40: a workspace and the wishes of an old system, from a seed. The names
// are drawn so that they meet what exists, and each other, far more often than real ones do. No
// database.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigDoc, DraftOp, FieldBody, FieldOption, LiveObject, RoleBody } from '@erp/config';
import { FIELD_TYPE_KEYS } from '@erp/records/model';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { deepFreeze, Rng } from '../../../config/test/gen.ts';
import { objectKey } from '../../src/intake-setup/names.ts';
import { parseTemplateHints } from '../../src/intake-setup/template.ts';
import type {
  TemplateHints,
  Wishes,
  WishField,
  WishOption,
  WishType,
} from '../../src/intake-setup/types.ts';
import { applyBatches, CRM, EMPTY, ids, type Layer, liveOf, SMALL } from './support.ts';

export interface SetupCase {
  layer: Layer;
  doc: ConfigDoc;
  wishes: Wishes;
}

/** Ids of what a set-up makes: higher than all in the workspace, as those of `newId()` are. */
export const NEW_IDS = 0x100000;

const read = parseTemplateHints(
  JSON.parse(readFileSync(join(templatesDir, 'crm/intake/setup.json'), 'utf8')),
);
if (!read.ok) throw new Error(read.issues.join('; '));
const HINTS: ReadonlyMap<Layer, TemplateHints> = new Map([
  [CRM, read.hints],
  [SMALL, { types: { thing: { stage: { field: 'state', won: 'closed', lost: 'open' } } } }],
]);
/** What the template of a workspace says about its stages and tags. */
export const hintsOf = (layer: Layer): TemplateHints => HINTS.get(layer) ?? { types: {} };

deepFreeze([CRM, SMALL, EMPTY]);
const BASE = new Map([CRM, SMALL].map((layer) => [layer, deepFreeze(liveOf(layer, EMPTY))]));

// ---------- names ----------

const WORDS = {
  plain: ['Name', 'Phone', 'Email', 'Notes', 'Source', 'Region', 'Budget', 'Website', 'Serial no'],
  swedish: ['Förnamn', 'Åtgärd', 'Öppen fråga', 'Kundnummer', 'Säljare', 'Önskemål'],
  cyrillic: ['Телефон', 'Адрес', 'Имя', 'Телефон (SMS)', 'Адрес (SMS)', 'Город'],
  japanese: ['電話', '住所', '名前', 'ハス', 'バス', '電話 1', '住所 1'],
} as const;
/** Names of which `slug` leaves the same, or nothing. */
const SAME_SLUG = [
  ['Телефон (SMS)', 'Адрес (SMS)'],
  ['電話 1', '住所 1'],
  ['Телефон', 'Адрес'],
  ['ハス', 'バス'],
  ['Имя ID', '名前 ID'],
] as const;
/** The length of the longest names. */
export const LONG = 10_000;
const HOSTILE = [
  '\u0000\u0007\u001b',
  'Pay\u0000roll\u202e',
  'x'.repeat(LONG),
  `Notes ${'long'.repeat(LONG / 4)}`,
  '$ % &',
  '☎️',
  '✉️',
  '',
  '__proto__',
  'constructor',
  '=1+1',
  '=HYPERLINK("http://e.se")',
] as const;
const TYPE_WORDS = ['Boat', 'Vessel', 'Project', 'Båt', 'Ärende', 'Лодка', 'Проект', '船', '案件'];
const STAGES = [
  'New',
  'Demo booked',
  'Offer sent',
  'Closed won',
  'Closed lost',
  'Förhandling',
  'Сделка',
  '商談',
];
const TAGS = ['VIP', 'Hot', 'cold', 'Återförsäljare', 'Партнёр', '重要', 'C', 'C++'];
const LANGUAGES = ['en', 'en', 'sv', 'ru', 'ja', 'pt-br', '__proto__'];

const ACCENTS: Readonly<Record<string, string>> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü' };

/** The name of something that exists, as another system may write it. */
function alike(rng: Rng, o: LiveObject<'field'> | LiveObject<'record_type'>): string {
  const name = rng.pick(Object.values(o.body.name));
  switch (rng.int(6)) {
    case 0:
      return o.key.replace(/^x_/, '');
    case 1:
      return rng.chance(0.5) ? name.toUpperCase() : name.toLowerCase();
    case 2:
      return name.replace(/[aeiou]/g, (c) => ACCENTS[c] as string);
    case 3:
      return ` ${name.replaceAll(' ', '-')}: `;
    default:
      return name;
  }
}

const word = (rng: Rng): string =>
  rng.chance(0.07)
    ? rng.pick(HOSTILE)
    : rng.pick(WORDS[rng.pick(['plain', 'plain', 'swedish', 'cyrillic', 'japanese'] as const)]);

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

// ---------- the workspace ----------

const ALLOW = { allow: true as const };

/** A role that may change the workspace, with a condition and field rules of its own. */
function ownRole(rng: Rng, n: number, live: readonly LiveObject[]): RoleBody {
  const types = live.filter((o) => o.kind === 'record_type');
  const rules: RoleBody['rules'] = {};
  for (const { id } of types.filter(() => rng.chance(0.3))) {
    const fields = live.filter((o) => o.kind === 'field' && o.body.typeId === id);
    const root = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
    rules[id] = {
      read: rng.chance(0.5) ? { allow: true, when: { v: 1, root } } : ALLOW,
      ...(rng.chance(0.5) ? { update: ALLOW } : {}),
      ...(rng.chance(0.2) ? { delete: { allow: false } } : {}),
      ...(fields.length > 0
        ? { fields: { [rng.pick(fields).id]: rng.pick(['hidden', 'readonly'] as const) } }
        : {}),
    } as RoleBody['rules'][string];
  }
  return { name: { en: `Manager ${n}` }, grants: { customize: true }, rules, order: n };
}

function ownOptions(rng: Rng, prefix: string): FieldOption[] {
  const count = rng.chance(0.1) ? rng.pick([150, 199, 200]) : rng.pick([0, 1, 2, 4, 8]);
  const names = [...rng.pick([STAGES, TAGS]), ...range(200).map((i) => `Option ${i}`)];
  return names.slice(0, count).map((label, i) => ({
    id: `${prefix}_${i}`,
    label: { en: label, ...(rng.chance(0.1) ? { sv: `${label} (sv)` } : {}) },
  }));
}

/** The changed body of an object of the template. */
function override(rng: Rng, o: LiveObject): unknown {
  if (o.kind === 'field') {
    const options = o.body.options;
    if (options && rng.chance(0.7)) {
      const more = rng.pick([1, 3, 190, 200 - options.length]);
      const added = range(Math.min(more, 200 - options.length)).map((i) => ({
        id: `own_${i}`,
        label: { en: STAGES[i] ?? `Step ${i}` },
      }));
      return { ...o.body, options: [...options, ...added] };
    }
    return { ...o.body, name: { ...o.body.name, sv: rng.pick(WORDS.swedish) } };
  }
  if (o.kind === 'record_type') {
    return { ...o.body, name: { ...o.body.name, sv: rng.pick(TYPE_WORDS) } };
  }
  if (o.kind === 'role') return { ...o.body, name: { en: `${o.body.name.en} (own)` } };
  return undefined;
}

function workspace(rng: Rng, layer: Layer): ConfigDoc {
  const base = BASE.get(layer) as readonly LiveObject[];
  if (rng.chance(0.25)) return EMPTY;
  const newId = ids();
  const ops: DraftOp[] = [];
  const live: LiveObject[] = [...base];
  const add = (kind: LiveObject['kind'], key: string, body: unknown): void => {
    const object = { id: newId(), kind, key, body };
    ops.push({ op: 'add', object } as DraftOp);
    live.push({ ...object, rev: 1 } as LiveObject);
  };
  const keysOf = (typeId?: string): Set<string> =>
    new Set(
      live
        .filter((o) => (typeId ? o.kind === 'field' && o.body.typeId === typeId : true))
        .map((o) => o.key),
    );

  const changed = new Set<string>();
  for (const _ of range(rng.int(4))) {
    const o = rng.pick(base.filter((b) => ['field', 'record_type', 'role'].includes(b.kind)));
    const body = changed.has(o.id) ? undefined : override(rng, o);
    if (body === undefined) continue;
    changed.add(o.id);
    ops.push({ op: 'update', id: o.id, body } as DraftOp);
    live[live.findIndex((l) => l.id === o.id)] = { ...o, body } as LiveObject;
  }
  for (const _ of range(rng.int(4))) {
    const name = rng.pick(TYPE_WORDS);
    add('record_type', objectKey(name, newId(), keysOf(), 'type'), {
      name: { en: name, ...(rng.chance(0.2) ? { sv: rng.pick(TYPE_WORDS) } : {}) },
      pluralName: { en: rng.chance(0.5) ? `${name}s` : name },
      storage: 'json',
    });
  }
  const types = live.filter((o) => o.kind === 'record_type').map((o) => o.id);
  // Most of them on few types, so that names meet.
  const some = [rng.pick(types), rng.pick(types), rng.pick(types)];
  for (const i of range(rng.int(16))) {
    const typeId = rng.pick(some);
    const there = live.filter((o) => o.kind === 'field' && o.body.typeId === typeId);
    const field = there.length > 0 && rng.chance(0.3) ? rng.pick(there) : undefined;
    const name = (field?.kind === 'field' && field.body.name.en) || word(rng).slice(0, 200);
    const label = /[^\p{Cc}\s]/u.test(name) ? name : `Field ${i}`;
    const type = rng.pick([...FIELD_TYPE_KEYS, 'text', 'choice', 'choice', 'multiChoice'] as const);
    const body: FieldBody = { typeId, type, name: { en: label }, order: 100 + rng.int(20) };
    if (rng.chance(0.2)) body.name.sv = rng.pick(WORDS.swedish);
    if (type === 'choice' || type === 'multiChoice') body.options = ownOptions(rng, `f${i}`);
    if (type === 'reference' || type === 'multiReference') body.targetTypeId = rng.pick(types);
    add('field', objectKey(label, newId(), keysOf(typeId), 'field'), body);
  }
  if (rng.chance(0.7)) {
    for (const n of range(1 + rng.int(3))) add('role', `x_manager_${n}`, ownRole(rng, n, live));
  }
  if (rng.chance(0.4)) {
    add('theme', 'x_theme', { appName: 'Old name', colors: { primary: '#112233' } });
  }
  return ops.length === 0 ? EMPTY : applyBatches(layer, EMPTY, [ops]);
}

// ---------- the wishes ----------

type Ref = WishField['owner'];
type Pool = readonly LiveObject<'field'>[];

function outcomeOf(rng: Rng, label: string): WishOption['outcome'] {
  if (rng.chance(0.15)) return rng.pick(['open', 'won', 'lost'] as const);
  if (label === 'Closed won') return 'won';
  if (label === 'Closed lost') return 'lost';
  return rng.chance(0.3) ? 'open' : undefined;
}

const toOptions = (labels: readonly string[]): WishOption[] =>
  labels.map((label, i) => ({ key: `${i + 1}`, label, order: i }));

/** Labels for a choice: some of the field it may meet, some of its own, and the counts at the limit. */
function wishedOptions(rng: Rng, met?: FieldBody): WishOption[] {
  const have = (met?.options ?? []).slice(0, 5).map((o) => rng.pick(Object.values(o.label)));
  const labels = [
    ...have.filter(() => rng.chance(0.6)).map((l) => (rng.chance(0.3) ? l.toUpperCase() : l)),
    ...rng.pick([STAGES, TAGS]).filter(() => rng.chance(0.4)),
    ...(rng.chance(0.1) ? [rng.pick(HOSTILE), rng.pick(HOSTILE)] : []),
  ];
  const count = rng.chance(0.12) ? rng.pick([0, 1, 200, 201]) : undefined;
  if (count === undefined) return toOptions(labels);
  const most = [...new Set(labels), ...range(count).map((i) => `Value ${i}`)];
  return toOptions(most.slice(0, count));
}

function wishType(rng: Rng, n: number, types: readonly LiveObject<'record_type'>[]): WishType {
  const key = rng.chance(0.05) ? '__proto__' : `t${n}`;
  const label = rng.chance(0.4)
    ? alike(rng, rng.pick(types))
    : rng.chance(0.1)
      ? rng.pick(HOSTILE)
      : rng.pick(TYPE_WORDS);
  return { key, label, pluralLabel: rng.pick(['', label, `${label}s`]) };
}

/** The stages of one to three pipelines of an owner, with the field that names the pipeline. */
function pipelines(rng: Rng, owner: Ref, prefix: string): WishField[] {
  const count = 1 + rng.int(3);
  const label = rng.pick(['Stage', 'Deal stage', 'State', 'Status', '商談']);
  const stages = range(count).map((n): WishField => {
    const labels = STAGES.filter(() => rng.chance(0.6));
    const options = toOptions(labels).map((o): WishOption => {
      const outcome = outcomeOf(rng, o.label);
      return outcome === undefined ? o : { ...o, outcome };
    });
    const type = rng.pick(['choice', 'choice', 'text'] as const);
    const key = `${prefix}stage${n}`;
    const name = rng.chance(0.8) ? label : `${label} ${n + 1}`;
    return { key, owner, label: name, type, role: 'stage', options };
  });
  const names = range(count).map((n) => `Pipeline ${n + 1}`);
  const field = { key: `${prefix}pipeline`, owner, label: 'Pipeline', type: 'choice' as const };
  return [...stages, { ...field, role: 'pipeline', options: toOptions(names) }];
}

function wishField(
  rng: Rng,
  n: number,
  owner: Ref,
  there: Pool,
  before: readonly WishField[],
  refs: readonly Ref[],
): WishField {
  const met = there.length > 0 && rng.chance(0.6) ? rng.pick(there) : undefined;
  const twin =
    met === undefined && before.length > 0 && rng.chance(0.4) ? rng.pick(before) : undefined;
  const label = met ? alike(rng, met) : (twin?.label ?? word(rng));
  const type =
    met && rng.chance(0.6)
      ? met.body.type
      : twin && rng.chance(0.6)
        ? twin.type
        : rng.pick([...FIELD_TYPE_KEYS, 'other', 'text', 'text', 'choice', 'choice'] as const);
  const wish: WishField = { key: rng.chance(0.03) ? 'f0' : `f${n}`, owner, label, type };
  if (type === 'choice' || type === 'multiChoice') {
    wish.options = twin?.options && rng.chance(0.5) ? twin.options : wishedOptions(rng, met?.body);
  }
  if (type === 'reference' || type === 'multiReference') {
    const target = met?.body.targetTypeId;
    wish.target = target && rng.chance(0.6) ? { typeId: target } : (twin?.target ?? rng.pick(refs));
  }
  return wish;
}

const UNKNOWN: readonly Ref[] = [
  { newType: 'nowhere' },
  { typeId: '0190f5a0-0000-7000-8000-00000000dead' },
];

const filler = (rng: Rng, n: number, owner: Ref): WishField => ({
  key: `n${n}`,
  owner,
  label: `Column ${n}`,
  type: rng.pick(['number', 'date', 'text', 'boolean', 'url'] as const),
});

/** Every ninth seed gives more operations than one batch takes, every third of these by types. */
const EVERY = 9;

function wishesOf(rng: Rng, seed: number, live: readonly LiveObject[]): Wishes {
  const big = seed % EVERY === 0;
  const bigTypes = seed % (3 * EVERY) === 0;
  const types = live.filter((o) => o.kind === 'record_type');
  const fields = live.filter((o) => o.kind === 'field');
  const newTypes = range(rng.int(7)).map((n) => wishType(rng, n, types));
  const made = newTypes.map(({ key }): Ref => ({ newType: key }));
  const few = [rng.pick(types), rng.pick(types)].map(({ id }): Ref => ({ typeId: id }));
  const refs: Ref[] = [...few, ...made, rng.pick(UNKNOWN), { typeId: rng.pick(types).id }];
  // Most wishes stand on a few owners: only there can their names meet.
  const owners: Ref[] = [
    ...few,
    ...few,
    ...made.slice(0, 2),
    ...(made.length > 2 ? [rng.pick(made)] : []),
  ];
  const poolOf = (owner: Ref): Pool =>
    'typeId' in owner
      ? fields.filter((f) => f.body.typeId === owner.typeId)
      : // It may be mapped to a type of its name.
        fields.filter((f) =>
          types.some(
            (t) =>
              t.id === f.body.typeId &&
              newTypes.some((n) => n.key === owner.newType && n.label.trim() === t.body.name.en),
          ),
        );
  const pools = new Map(owners.map((o) => [o, poolOf(o)]));

  const wished: WishField[] = [];
  const count = rng.chance(0.08) ? 0 : rng.int(rng.pick([10, 20, 60]));
  for (const n of range(count)) {
    const owner = rng.chance(0.03) ? rng.pick(UNKNOWN) : rng.pick(owners);
    wished.push(wishField(rng, n, owner, pools.get(owner) ?? [], wished, refs));
  }
  if (count > 0 && rng.chance(0.35)) {
    const key = rng.pick(newTypes.length > 0 ? newTypes.map((t) => t.key) : ['']);
    const deal = types.find((t) => t.key === 'deal' || t.key === 'thing') as LiveObject;
    const owner = key !== '' && rng.chance(0.5) ? { newType: key } : { typeId: deal.id };
    wished.splice(rng.int(wished.length + 1), 0, ...pipelines(rng, owner, 'a'));
    if (rng.chance(0.3)) wished.push(...pipelines(rng, rng.pick(owners), 'b'));
  }
  if (count > 0 && rng.chance(0.25)) {
    const contact = types.find((t) => t.key === 'contact' || t.key === 'thing') as LiveObject;
    const owner = rng.chance(0.5) ? { typeId: contact.id } : rng.pick(owners);
    const options = toOptions(TAGS.filter(() => rng.chance(0.6)));
    const label = rng.pick(['Tags', 'Labels', 'Метки']);
    wished.push({ key: 'tags', owner, label, type: 'text', role: 'tags', options });
  }
  if (count > 0 && rng.chance(0.2)) {
    const owner = rng.pick(owners);
    for (const [i, label] of rng.pick(SAME_SLUG).entries()) {
      wished.push({ key: `same${i}`, owner, label, type: 'text' });
    }
  }
  if (bigTypes) {
    for (const n of range(202 + rng.int(20))) {
      newTypes.push({ key: `n${n}`, label: `Table ${n}`, pluralLabel: '' });
      if (rng.chance(0.4)) wished.push(filler(rng, n, { newType: `n${n}` }));
    }
  } else if (big) {
    const many = 202 + rng.int(rng.pick([20, 20, 20, 300]));
    for (const n of range(many)) wished.push(filler(rng, n, rng.pick(owners)));
  }

  const choices = fields.filter((f) => f.body.options !== undefined);
  const options = range(rng.int(4)).map((n) => {
    const field = rng.pick(rng.chance(0.9) && choices.length > 0 ? choices : fields);
    const wanted = wishedOptions(rng, field.body);
    return { key: `o${n}`, typeId: field.body.typeId, fieldId: field.id, options: wanted };
  });
  const look = {
    ...(rng.chance(0.7) ? { appName: rng.pick(['Nordic Boats', 'Old name', ...HOSTILE]) } : {}),
    ...(rng.chance(0.4) ? { logoFileId: rng.chance(0.8) ? ids(0xf000)() : 'no id' } : {}),
  };
  return {
    language: rng.pick(LANGUAGES),
    types: newTypes,
    fields: wished,
    options,
    ...(rng.chance(0.4) ? { look } : {}),
  };
}

/** The same workspace and wishes for the same seed. */
export function setupCase(seed: number): SetupCase {
  const rng = new Rng(seed);
  // The CRM template takes three times as long to check.
  const layer = rng.chance(0.13) ? CRM : SMALL;
  const doc = workspace(rng, layer);
  return { layer, doc, wishes: wishesOf(rng, seed, liveOf(layer, doc)) };
}
