// `formulaPublishIssues` (review findings F2a and F2b; configuration.md §7.14): the cases of the
// rule that need no request. Tickets have a secret hidden from the holder; what a write makes a
// default, a show-when condition or a rule read of it is refused, however it gets there, and what
// it leaves as it was is not. Through the API: `publish-hidden-fields.test.ts`.
import { type ConfigStack, effectiveConfig, rolesOf, toSchemaView } from '@erp/config';
import { buildAccessPolicy } from '@erp/permissions';
import type { SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  type FieldsFilledInput,
  fieldsFilled,
  fieldsShown,
  formulaPublishIssues,
  heldBy,
} from '../../src/procedures/formula-publish.ts';
import { publishedHolder } from '../../src/workflows/publish-check.ts';

const id = (n: number): string => `0190f810-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TICKET = id(10);
const VAULT = id(11);
const F = { subject: id(20), secret: id(21), calc: id(22), start: id(23), other: id(24) };
const VAULT_CODE = id(25);
const RULE = id(30);
const EDITOR = id(40);
type Obj = Record<string, unknown>;

const type = (typeId: string, key: string, rules?: Obj[]): Obj => ({
  id: typeId,
  kind: 'record_type',
  key,
  rev: 1,
  body: {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
    ...(rules ? { rules } : {}),
  },
});
const field = (fieldId: string, key: string, more: Obj = {}, typeId = TICKET): Obj => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type: 'text', name: { en: key }, order: 1, ...more },
});
const calc = (formula: string) => field(F.calc, 'x_calc', { computed: { formula } });
const start = (formula: string, name = 'Start') =>
  field(F.start, 'x_start', { name: { en: name }, defaultValue: { formula } });
const ticket = (check?: string, message = 'No') =>
  type(TICKET, 'x_ticket', check ? [{ id: RULE, check, message: { en: message } }] : undefined);
const role: Obj = {
  id: EDITOR,
  kind: 'role',
  key: 'x_editor',
  rev: 1,
  body: {
    name: { en: 'Editor' },
    grants: { 'config.publish': true },
    rules: { [TICKET]: { read: { allow: true }, fields: { [F.secret]: 'hidden' } } },
  },
};
const BASE: Obj[] = [
  role,
  field(F.subject, 'x_subject'),
  field(F.secret, 'x_secret'),
  type(VAULT, 'x_vault'),
  field(VAULT_CODE, 'x_code', {}, VAULT),
];
const stack = (objects: Obj[], layer?: Obj[]): ConfigStack => ({
  layers: layer
    ? [{ templateId: id(1), version: 1, doc: { schemaVersion: 1, objects: layer } }]
    : [],
  doc: { schemaVersion: 1, objects },
});
const rightsOf = (side: ConfigStack) => (schema: SchemaView) =>
  buildAccessPolicy(
    rolesOf(effectiveConfig(side), [EDITOR], () => schema),
    { id: id(50) },
  );
const schemaOf = (side: ConfigStack) => toSchemaView(effectiveConfig(side));
const shown = (before: ConfigStack, after: ConfigStack, earlier?: [string, ConfigStack][]) =>
  fieldsShown({
    prev: schemaOf(before),
    next: schemaOf(after),
    rights: { was: rightsOf(before), now: rightsOf(after) },
    ...(earlier
      ? {
          earlier: new Map(
            earlier.map(([f, s]) => [f, [heldBy(schemaOf(s), [rightsOf(s), rightsOf(before)])]]),
          ),
        }
      : {}),
  });
/** Both checks of a write, as `publishCheck` asks them. */
const judged = (before: ConfigStack, after: ConfigStack, newTypeIds: string[] = []) =>
  [
    ...formulaPublishIssues({
      holder: publishedHolder(before, [EDITOR], id(50), null),
      before,
      after,
      newTypeIds,
    }),
    ...shown(before, after),
  ]
    .map((i) => `${i.path} ${i.code}`)
    .sort();
const invalid = (objectId: string) => `objects.${objectId} invalid_formula`;
const opened = (objectId: string) => `objects.${objectId} exceeds_own_rights`;

describe('formulaPublishIssues', () => {
  it('refuses a new or changed formula over the secret, itself or calculated from it', () => {
    const before = stack([...BASE, ticket(), calc('x_secret & "!"')]);
    const after = (...more: Obj[]) => stack([...BASE, calc('x_secret & "!"'), ...more]);
    expect(judged(before, after(ticket(), start('x_secret')))).toEqual([invalid(F.start)]);
    expect(judged(before, after(ticket(), start('x_calc')))).toEqual([invalid(F.start)]);
    expect(judged(before, after(ticket(), start('x_subject')))).toEqual([]);
    expect(judged(before, after(ticket('ISBLANK(x_secret)')))).toEqual([invalid(TICKET)]);
    expect(judged(before, after(ticket('ISBLANK(x_subject)')))).toEqual([]);
    const shown = field(F.other, 'x_other', { showWhen: { formula: 'ISBLANK(x_secret)' } });
    expect(judged(before, after(ticket(), shown))).toEqual([invalid(F.other)]);
  });

  it('leaves what stands: another label, another message, another object', () => {
    const before = stack([...BASE, ticket('ISBLANK(x_secret)'), start('x_secret')]);
    const after = stack([
      ...BASE,
      ticket('ISBLANK(x_secret)', 'Another message'),
      start('x_secret', 'Another label'),
      field(F.other, 'x_other'),
    ]);
    expect(judged(before, after)).toEqual([]);
    // Taking such a rule away asks nothing.
    expect(judged(before, stack([...BASE, ticket(), start('x_secret')]))).toEqual([]);
  });

  it('refuses a formula that stays and comes to mean the secret', () => {
    // The field the rule names gets another formula.
    const at = (formula: string) => stack([...BASE, ticket('ISBLANK(x_calc)'), calc(formula)]);
    expect(judged(at('x_subject'), at('x_secret'))).toEqual([invalid(TICKET)]);
    // Another field takes the key it names.
    const named = (other: Obj) => stack([...BASE, ticket('ISBLANK(x_other)'), other]);
    const plain = field(F.other, 'x_other');
    const secret = field(id(26), 'x_other', { computed: { formula: 'x_secret' } });
    expect(judged(named(plain), named(secret))).toEqual([invalid(TICKET)]);
  });

  it('refuses to open a field that its formula, default or number pattern kept hidden', () => {
    const before = stack([...BASE, ticket(), calc('x_secret'), start('x_secret')]);
    const without = (...more: Obj[]) => stack([...BASE, ticket(), ...more]);
    const plain = [field(F.calc, 'x_calc'), field(F.start, 'x_start')];
    expect(judged(before, without(...plain))).toEqual([opened(F.calc), opened(F.start)]);
    expect(judged(before, without(calc('x_subject'), start('x_secret')))).toEqual([opened(F.calc)]);
    expect(judged(before, without(calc('x_secret & "?"'), start('x_secret')))).toEqual([]);
    expect(judged(before, without())).toEqual([]);
  });

  it('a formula opened in the same write stays what it was: hidden where it is published', () => {
    const before = stack([...BASE, ticket(), calc('x_secret')]);
    const after = stack([...BASE, ticket('ISBLANK(x_calc)'), calc('x_subject')]);
    expect(judged(before, after)).toEqual([opened(F.calc), invalid(TICKET)].sort());
  });

  it('counts a type the holder cannot read as hidden, unless the write creates it', () => {
    const before = stack([...BASE, ticket()]);
    const onVault = (typeId: string, ...more: Obj[]) =>
      stack([
        ...BASE,
        ticket(),
        ...more,
        field(F.start, 'x_start', { defaultValue: { formula: 'x_code' } }, typeId),
      ]);
    expect(judged(before, onVault(VAULT))).toEqual([invalid(F.start)]);
    const NEW = id(12);
    const created = onVault(NEW, type(NEW, 'x_new'), field(F.other, 'x_code', {}, NEW));
    expect(judged(before, created, [NEW])).toEqual([]);
    // Not proven new: judged as any type the holder cannot read.
    expect(judged(before, created)).toEqual([invalid(F.start)]);
  });

  it("does not judge what the template gives as it is, and judges the workspace's own change", () => {
    const secret = field(F.secret, 'secret');
    const templated = (formula: string): Obj[] => [
      type(TICKET, 'ticket'),
      secret,
      field(F.subject, 'subject'),
      field(F.start, 'start', { defaultValue: { formula } }),
    ];
    const old = { ...stack([role], templated('subject')) };
    const next = stack([role], templated('secret'));
    expect(judged(old, next)).toEqual([]);
    const own = {
      ...field(F.start, 'start', { defaultValue: { formula: 'secret & "!"' } }),
      base: { layer: id(1), rev: 1 },
    };
    expect(judged(old, stack([role, own], templated('subject')))).toEqual([invalid(F.start)]);

    // What the workspace took out of the template's is not the template's to bring back.
    const plain = { ...field(F.start, 'start'), base: { layer: id(1), rev: 1 } };
    const without = stack([role, plain], templated('secret'));
    expect(judged(without, next)).toEqual([invalid(F.start)]);
    const rule = { id: RULE, check: 'ISBLANK(secret)', message: { en: 'No' } };
    const ruled = [type(TICKET, 'ticket', [rule]), ...templated('subject').slice(1)];
    const unruled = { ...type(TICKET, 'ticket'), base: { layer: id(1), rev: 1 } };
    expect(judged(stack([role, unruled], ruled), stack([role], ruled))).toEqual([invalid(TICKET)]);
    // Nor what a field it reads means there.
    const over = (formula: string): Obj[] => [
      ...templated('calc'),
      field(F.calc, 'calc', { computed: { formula } }),
    ];
    const ownCalc = {
      ...field(F.calc, 'calc', { computed: { formula: 'subject' } }),
      base: { layer: id(1), rev: 1 },
    };
    expect(judged(stack([role, ownCalc], over('secret')), stack([role], over('secret')))).toEqual([
      invalid(F.start),
    ]);
  });

  it('refuses all of it to nobody, and a formula that reads nothing to no one', () => {
    const before = stack([...BASE, ticket()]);
    const after = stack([...BASE, ticket('ISBLANK(x_subject)'), start('"a"')]);
    const nobody = publishedHolder(before, [], id(50), null);
    expect(formulaPublishIssues({ holder: nobody, before, after }).map((i) => i.path)).toEqual([
      `objects.${TICKET}`,
    ]);
  });

  it('compares the whole of both definitions: a field read, a tag, a role, a field brought back', () => {
    const over = field(F.other, 'x_other', { computed: { formula: 'x_calc' } });
    const before = stack([...BASE, ticket(), calc('x_secret'), over]);
    // The field itself is not touched: what it reads is.
    const after = stack([...BASE, ticket(), calc('x_subject'), over]);
    expect(shown(before, after).map((i) => i.path)).toEqual([
      `objects.${F.calc}`,
      `objects.${F.other}`,
    ]);
    expect(shown(before, after)[0]?.message).toBe('field_shown');

    const roleWith = (rule: Obj, more: Obj = {}): Obj => ({
      ...role,
      body: {
        ...(role.body as Obj),
        rules: { [TICKET]: { read: { allow: true }, ...rule } },
        ...more,
      },
    });
    const rest = BASE.filter((o) => o !== role);
    const tagged = (tags: string[]) => field(F.other, 'x_other', tags.length > 0 ? { tags } : {});
    const byTag = roleWith({}, { tagRules: { pii: 'hidden' } });
    const withTag = (tags: string[]) => stack([...rest, byTag, ticket(), tagged(tags)]);
    expect(shown(withTag(['pii']), withTag([])).map((i) => i.path)).toEqual([`objects.${F.other}`]);
    expect(shown(withTag([]), withTag(['pii']))).toEqual([]);

    const open = stack([...rest, roleWith({}), ticket()]);
    expect(shown(stack([...BASE, ticket()]), open).map((i) => i.path)).toEqual([
      `objects.${F.secret}`,
    ]);

    // Gone in between: judged by the version that last held it.
    const gone = stack([...BASE, ticket()]);
    const back = stack([...BASE, ticket(), field(F.calc, 'x_calc')]);
    expect(shown(gone, back)).toEqual([]);
    expect(shown(gone, back, [[F.calc, before]])).toMatchObject([
      { path: `objects.${F.calc}`, message: 'field_returning' },
    ]);
    expect(shown(gone, back, [[F.calc, back]])).toEqual([]);
    // Hidden by its tag then and now: not opened.
    const [had, none] = [withTag(['pii']), stack([...rest, byTag, ticket()])];
    expect(shown(none, had, [[F.other, had]])).toEqual([]);
    expect(shown(none, withTag([]), [[F.other, had]])).toHaveLength(1);
    // Judged by the roles of the version that held it: the field took its rule along.
    const held = stack([...BASE, ticket()]);
    const cleaned = stack([...rest.filter((o) => o.id !== F.secret), roleWith({}), ticket()]);
    const again = stack([...rest, roleWith({}), ticket()]);
    expect(shown(cleaned, again)).toEqual([]);
    expect(shown(cleaned, again, [[F.secret, held]]).map((i) => i.path)).toEqual([
      `objects.${F.secret}`,
    ]);
    // A version without the role shows nothing of it.
    const without = stack([...rest, ticket()]);
    expect(shown(cleaned, again, [[F.secret, without]])).toHaveLength(1);
  });

  it('fieldsFilled: what fills a field hidden from the publisher stays as it is', () => {
    const filled = (
      before: ConfigStack,
      after: ConfigStack,
      more: Partial<FieldsFilledInput> = {},
    ) =>
      fieldsFilled({
        ...more,
        prev: schemaOf(before),
        next: schemaOf(after),
        policy: rightsOf(before)(schemaOf(before)),
        below: () => ({
          prev: schemaOf(stack([], before.layers[0]?.doc.objects as Obj[] | undefined)),
          next: schemaOf(stack([], after.layers[0]?.doc.objects as Obj[] | undefined)),
        }),
      }).map((i) => `${i.path} ${i.message}`);
    const rest = BASE.filter((o) => o.id !== F.secret && o.id !== VAULT_CODE);
    const at = (secret: Obj = {}, subject: Obj = {}, code: Obj = {}) =>
      stack([
        ...rest.filter((o) => o.id !== F.subject),
        ticket(),
        field(F.secret, 'x_secret', secret),
        field(F.subject, 'x_subject', subject),
        field(VAULT_CODE, 'x_code', code, VAULT),
      ]);
    const said = [`objects.${F.secret} field_hidden`];
    const day = { defaultValue: { formula: 'x_subject' } };
    expect(filled(at(), at({ unique: true }))).toEqual(said);
    expect(filled(at({ unique: true }), at())).toEqual(said);
    expect(filled(at(day), at({ defaultValue: { formula: '"a"' } }))).toEqual(said);
    expect(filled(at({ showWhen: day.defaultValue }), at())).toEqual(said);
    // Not changed, or not hidden, or on a type they can neither read nor write records of.
    expect(filled(at({ ...day, unique: false }), at({ ...day, order: 7 }))).toEqual([]);
    expect(filled(at(), at({}, { unique: true }))).toEqual([]);
    expect(filled(at(), at({}, {}, day))).toEqual([]);
    // Unique tells by the count of its check, and a link by the deletion of its target, to people
    // with no right on the type itself.
    const code = [`objects.${VAULT_CODE} field_hidden`];
    expect(filled(at(), at({}, {}, { unique: true }))).toEqual(code);
    const alone = { ownTypeIds: new Set([VAULT]) };
    expect(filled(at(), at({}, {}, { unique: true }), alone)).toEqual([]);
    // What a formula put into their own records may be somebody else's.
    expect(filled(at({}, {}, day), at({}, {}, { ...day, unique: true }), alone)).toEqual(code);
    // A calculated field over the secret is hidden with it.
    const over = (formula: string) => stack([...BASE, ticket(), calc(formula)]);
    expect(filled(over('x_secret'), over('x_secret & "?"'))).toEqual([
      `objects.${F.calc} field_hidden`,
    ]);

    // What was hidden in the version that held it, and comes back hidden or not.
    const gone = stack([...rest, ticket()]);
    const held = at({ tags: ['pii'] });
    const earlier = new Map([[F.secret, [heldBy(schemaOf(held), [rightsOf(held)])]]]);
    expect(filled(gone, at({ unique: true }))).toEqual([]);
    expect(filled(gone, at({ unique: true }), { earlier })).toEqual(said);
    expect(filled(gone, at(), { earlier })).toEqual([]);

    // The template's own change is staff's; the workspace's change over it is not.
    const layered = (body: Obj, own: Obj[] = []) =>
      stack([role, ...own], [type(TICKET, 'ticket'), field(F.secret, 'secret', body)]);
    const own = { ...field(F.secret, 'secret', { unique: true }), base: { layer: id(1), rev: 1 } };
    expect(filled(layered({}), layered({ unique: true }))).toEqual([]);
    expect(filled(layered({}), layered({}, [own]))).toEqual(said);
    expect(filled(layered({}, [own]), layered({}))).toEqual(said);
  });

  it('fieldsFilled: a new field of the template alone is not judged, one of the workspace is', () => {
    const FRESH = id(28);
    const fresh = field(FRESH, 'x_fresh', { unique: true });
    const holder = {
      ...role,
      body: {
        ...(role.body as Obj),
        rules: { [TICKET]: { read: { allow: true }, fields: { [FRESH]: 'hidden' } } },
      },
    };
    const next = schemaOf(stack([holder, ticket(), fresh]));
    const prev = schemaOf(stack([holder, ticket()]));
    const filled = (template: SchemaView) =>
      fieldsFilled({
        prev,
        next,
        policy: rightsOf(stack([holder, ticket()]))(prev),
        after: rightsOf(stack([holder, ticket(), fresh]))(next),
        below: () => ({ prev, next: template }),
      }).map((i) => i.path);
    expect(filled(next)).toEqual([]);
    expect(filled(prev)).toEqual([`objects.${FRESH}`]);
    expect(filled(schemaOf(stack([ticket(), field(FRESH, 'x_fresh')])))).toEqual([
      `objects.${FRESH}`,
    ]);
  });

  it('fieldsFilled: every member that fills or answers, and for whom', () => {
    const LINKED = id(27);
    const only = (allowed: string, more: Obj = {}): Obj => ({
      ...role,
      body: {
        ...(role.body as Obj),
        rules: {
          [TICKET]: { [allowed]: { allow: true }, fields: { [LINKED]: 'hidden' }, ...more },
        },
      },
    });
    const filled = (holder: Obj, was: Obj, is: Obj) => {
      const [before, after] = [was, is].map((body) =>
        stack([holder, ticket(), type(VAULT, 'x_vault'), field(LINKED, 'x_linked', body)]),
      ) as [ConfigStack, ConfigStack];
      const [prev, next] = [schemaOf(before), schemaOf(after)];
      const none = { types: [] };
      const below = () => ({ prev: none, next: none });
      return fieldsFilled({ prev, next, policy: rightsOf(before)(prev), below }).length;
    };
    const day = { defaultValue: { formula: '"a"' } };
    // Any of the three rights on the type gets an answer of what fills it.
    for (const right of ['read', 'create', 'update']) {
      expect(filled(only(right), {}, day), right).toBe(1);
    }
    expect(filled(only('delete'), {}, day)).toBe(0);
    const link = { type: 'reference', targetTypeId: VAULT };
    const holder = only('read');
    expect(filled(holder, link, { ...link, onDelete: 'block' })).toBe(1);
    expect(filled(holder, link, { ...link, onDelete: 'cascade' })).toBe(1);
    expect(filled(holder, { ...link, onDelete: 'block' }, link)).toBe(1);
    expect(filled(holder, link, { ...link, onDelete: 'clear' })).toBe(0);
    expect(filled(holder, link, { ...link, targetTypeId: TICKET })).toBe(1);
    expect(filled(holder, { type: 'reference' }, link)).toBe(1);
    const unit = { type: 'orgUnit' };
    expect(filled(holder, unit, { ...unit, orgUnitDefault: 'creator' })).toBe(1);
    const entity = { type: 'legalEntity' };
    expect(filled(holder, entity, { ...entity, required: true })).toBe(1);
    // Neither fills it nor answers for it.
    expect(filled(holder, {}, { required: true, indexed: true, tags: ['pii'], order: 4 })).toBe(0);
  });
});
