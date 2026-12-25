// `formulaPublishIssues` (review findings F2a and F2b; configuration.md §7.14): the cases of the
// rule that need no request. Tickets have a secret hidden from the holder; what a write makes a
// default, a show-when condition or a rule read of it is refused, however it gets there, and what
// it leaves as it was is not. Through the API: `publish-hidden-fields.test.ts`.
import type { ConfigStack } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { formulaPublishIssues } from '../../src/procedures/formula-publish.ts';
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
const judged = (before: ConfigStack, after: ConfigStack, newTypeIds: string[] = []) =>
  formulaPublishIssues({
    holder: publishedHolder(before, [EDITOR], id(50), null),
    before,
    after,
    newTypeIds,
  }).map((i) => `${i.path} ${i.code}`);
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
  });

  it('refuses all of it to nobody, and a formula that reads nothing to no one', () => {
    const before = stack([...BASE, ticket()]);
    const after = stack([...BASE, ticket('ISBLANK(x_subject)'), start('"a"')]);
    const nobody = publishedHolder(before, [], id(50), null);
    expect(formulaPublishIssues({ holder: nobody, before, after }).map((i) => i.path)).toEqual([
      `objects.${TICKET}`,
    ]);
  });
});
