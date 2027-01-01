// A field that is hidden from who publishes it may not come to be one that answers for its values
// (configuration.md §7.14; repairs 20 of chain F): `unique`, a default, or a link that refuses a
// deletion or goes with it, whether the write makes the field or hides it. The tests run in order.
import type { ConfigObject } from '@erp/config';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { add, en, ok, publishDesk, refusals, unseen, update } from './publish-desk.ts';
import { COMPANY, crmWorkspace, DEAL, type Member, type Workspace } from './support.ts';

const id = (n: number) => `0190f300-0000-7000-8000-0000000c2${String(n).padStart(3, '0')}`;
const EDITOR = id(1);
const ALLOW = { allow: true };
const WORKS = { read: ALLOW, create: ALLOW, update: ALLOW };
const roleOf = (rules: object) => ({
  name: en('Data editor'),
  grants: { 'config.edit.data': true, 'config.edit.roles': true, 'config.publish': true },
  rules,
});
// May delete every deal too: without that a link that deletes them along is not theirs to make at all
// (`field_cascades`, `publish-along-held.test.ts`), and here only what is hidden is asked.
const DEALS = { [DEAL]: { ...WORKS, delete: ALLOW, tags: { secret: 'hidden' } } };
const extra = [
  { id: EDITOR, kind: 'role', key: 'x_editor', rev: 1, body: roleOf(DEALS) },
] as ConfigObject[];
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const text = { type: 'text' };
const link = { type: 'reference', targetTypeId: COMPANY };
const secret = { tags: ['secret'] };
const answers: [string, object][] = [
  ['is unique', { ...text, unique: true }],
  ['has a default', { ...text, defaultValue: { formula: '"new"' } }],
  ['refuses the deletion of its target', { ...link, onDelete: 'block' }],
  ['is deleted with its target', { ...link, onDelete: 'cascade' }],
];

describe('a field that comes to be hidden from who publishes it', () => {
  let ws: Workspace;
  let admin: Member;
  let editor: Member;
  let desk: ReturnType<typeof publishDesk>;
  let count = 100;
  const next = () => ({ fieldId: id(++count), key: `x_f${count}` });
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    await overrideFeatures(ws.tenantId, { 'records.formulas': true, 'access.tags': true });
    admin = ws.members.admin;
    editor = ws.members.limited;
    desk = publishDesk(app, ws);
    const seed = { userId: null, staffId: null, requestId: 'publish-hidden-new' };
    await setUserRoles(ws.db, seed, editor.userId, [EDITOR]);
  }, 120_000);
  beforeEach(() => desk.clear());

  it.each(answers)('one that %s is not made, by whoever does not see it', async (_, body) => {
    const { fieldId, key } = next();
    const op = add(fieldId, key, { ...body, ...secret });
    expect(refusals(await desk.publishAs(editor, [op]))).toEqual([unseen(fieldId)]);
    // Who sees it can publish the same draft.
    ok(await desk.publish(admin));
  });
  it.each(answers)('one that %s is made in the open, and not hidden then', async (_, body) => {
    const { fieldId, key } = next();
    ok(await desk.publishAs(editor, [add(fieldId, key, body)]));
    const op = update(fieldId, key, { ...body, ...secret });
    expect(refusals(await desk.publishAs(editor, [op]))).toEqual([unseen(fieldId)]);
  });
  const plain: [string, object][] = [
    ['a text', text],
    ['a link', link],
  ];
  it.each(plain)('%s that answers for nothing is made hidden', async (_, body) => {
    const { fieldId, key } = next();
    ok(await desk.publishAs(editor, [add(fieldId, key, { ...body, ...secret })]));
  });
  it.each(plain)('%s that answers for nothing is hidden later', async (_, body) => {
    const { fieldId, key } = next();
    ok(await desk.publishAs(editor, [add(fieldId, key, body)]));
    ok(await desk.publishAs(editor, [update(fieldId, key, { ...body, ...secret })]));
  });

  const typeOps = (typeId: string, rules?: (fieldIds: string[]) => object) => {
    const made = answers.map(([, body]) => ({ ...next(), body: { ...body, typeId } }));
    const name = { name: en('Log'), pluralName: en('Logs'), storage: 'json' };
    const object = { id: typeId, kind: 'record_type', key: `x_t${typeId.slice(-3)}`, body: name };
    const ops: object[] = [
      { op: 'add', object },
      ...made.map((f) => add(f.fieldId, f.key, f.body)),
    ];
    const ids = made.map((f) => f.fieldId);
    if (rules) ops.push({ op: 'update', id: EDITOR, body: roleOf(rules(ids)) });
    return { ops, ids };
  };
  it('a record type that no role works with yet is made with such fields', async () => {
    ok(await desk.publishAs(editor, typeOps(id(20)).ops));
  });
  it('a record type given to a role is made with those its maker sees', async () => {
    const typeId = id(21);
    const hiding = (ids: string[]) => ({
      ...DEALS,
      [typeId]: { ...WORKS, fields: Object.fromEntries(ids.map((f) => [f, 'hidden'])) },
    });
    const { ops, ids } = typeOps(typeId, hiding);
    expect(refusals(await desk.publishAs(editor, ops))).toEqual(ids.map(unseen));
    await desk.clear();
    ok(await desk.publishAs(editor, typeOps(typeId, () => hiding([])).ops));
  });
  it('a record type given only to others is not made with such fields', async () => {
    const typeId = id(22);
    const { ops, ids } = typeOps(typeId);
    const others = { ...roleOf({ [typeId]: WORKS }), grants: {} };
    const role = { id: id(23), kind: 'role', key: 'x_others', body: others };
    const res = await desk.publishAs(editor, [...ops, { op: 'add', object: role }]);
    // What only fills a field tells nothing to who does not work with its record type.
    expect(refusals(res)).toEqual(ids.filter((_, i) => i !== 1).map(unseen));
  });
});
