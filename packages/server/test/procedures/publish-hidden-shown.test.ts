// Review findings F2c, F2d and the suspicion S5 (configuration.md §7.14): who does not see a field
// neither makes it visible to themselves nor changes what fills it. The stored values of a
// calculated field, and the numbers given by a date, outlive the formula that hid them; a unique
// field with a default answers a create with whether a hidden value exists. The publisher here edits
// record types and publishes, and does not see the amount, the due date and a code of a deal; the
// administrator sees all of it and is never refused. The tests run in order.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from './support.ts';

const id = (n: number) => `0190f300-0000-7000-8000-0000000b5${String(n).padStart(3, '0')}`;
const EDITOR = id(1);
const CODE = id(2);
const DUE = id(3);
const en = (text: string) => ({ en: text });
const field = (fieldId: string, key: string, body: object) => ({
  id: fieldId,
  kind: 'field',
  key,
  body: { typeId: DEAL, name: en(key), order: 95, ...body },
});
const extra = [
  field(CODE, 'x_code', { type: 'text' }),
  field(DUE, 'x_due', { type: 'date' }),
  {
    id: EDITOR,
    kind: 'role',
    key: 'x_editor',
    body: {
      name: en('Data editor'),
      grants: { 'config.edit.data': true, 'config.publish': true },
      rules: {
        [DEAL]: {
          read: { allow: true },
          create: { allow: true },
          update: { allow: true },
          fields: { [AMOUNT]: 'hidden', [CODE]: 'hidden', [DUE]: 'hidden' },
        },
      },
    },
  },
].map((o) => ({ ...o, rev: 1 })) as ConfigObject[];
const seedActor = { userId: null, staffId: null, requestId: 'publish-hidden-shown' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
// biome-ignore lint/suspicious/noExplicitAny: the answers of many procedures
type Res = { status: number; data: any };

describe('a write that would show the publisher what is hidden from them', () => {
  let ws: Workspace;
  let admin: Member;
  let editor: Member;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    admin = ws.members.admin;
    editor = ws.members.limited;
    await setUserRoles(ws.db, seedActor, editor.userId, [EDITOR]);
  }, 120_000);

  const call = (who: Member, path: string, input?: unknown): Promise<Res> =>
    answer(app.as(who.session, ws.host).call(path, input));
  const ok = (res: Res) => {
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  const draftOf = async () => ok(await call(admin, 'builder.draftGet')).draft;
  const apply = async (who: Member, ops: unknown[]) =>
    ok(await call(who, 'builder.draftApply', { expectedRev: (await draftOf()).rev, ops }));
  const publish = async (who: Member) => {
    const { baseVersion, rev } = await draftOf();
    return call(who, 'builder.publish', { baseVersion, expectedRev: rev });
  };
  const publishAs = async (who: Member, ops: unknown[]) => {
    await apply(who, ops);
    return publish(who);
  };
  /** The issues of a refusal, as `path code message`. */
  const refusals = (res: Res): string[] => {
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    return res.data.data.issues.map((i: { path: string; code: string; message?: string }) =>
      [i.path, i.code, i.message].join(' '),
    );
  };
  const shown = (fieldId: string) => `objects.${fieldId} exceeds_own_rights field_shown`;
  const unseen = (fieldId: string) => `objects.${fieldId} exceeds_own_rights field_hidden`;
  const add = (fieldId: string, key: string, body: object) => ({
    op: 'add',
    object: field(fieldId, key, body),
  });
  const update = (fieldId: string, key: string, body: object) => ({
    op: 'update',
    id: fieldId,
    body: field(fieldId, key, body).body,
  });
  beforeEach(async () => {
    const draft = await draftOf();
    if (draft.open) ok(await call(admin, 'builder.draftDiscard', { expectedRev: draft.rev }));
  });

  const TOTAL = id(10);
  const NUMBER = id(11);
  const plain = { type: 'money' };
  const total = { ...plain, computed: { formula: 'amount' } };
  const numbered = { pattern: 'D-{YYYY}-{seq:4}', dateFieldId: DUE };
  let deal = '';
  const editorSees = async () =>
    Object.keys(ok(await call(editor, 'records.get', { typeId: DEAL, id: deal })).values);

  it('F2c: not by taking the formula off a calculated field', async () => {
    ok(await publishAs(editor, [add(TOTAL, 'x_total', total)]));
    const values = {
      [NAME]: 'Secret',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 4242, currency: 'EUR' },
      [DUE]: '2031-05-06',
    };
    deal = ok(await call(admin, 'records.create', { typeId: DEAL, values })).id;
    expect(await editorSees()).not.toContain(TOTAL);
    const res = await publishAs(editor, [update(TOTAL, 'x_total', plain)]);
    expect(refusals(res)).toContain(shown(TOTAL));
    expect(await editorSees()).not.toContain(TOTAL);
  });

  it('F2c: not in two steps, removed and added again under its id without the formula', async () => {
    ok(await publishAs(editor, [{ op: 'remove', id: TOTAL }]));
    const res = await publishAs(editor, [add(TOTAL, 'x_total', plain)]);
    expect(refusals(res)).toEqual([shown(TOTAL)]);
    expect(await editorSees()).not.toContain(TOTAL);
    // With its formula it comes back hidden, and one that was visible comes back as it was.
    ok(await publishAs(editor, [update(TOTAL, 'x_total', total)]));
    const NOTE = id(12);
    ok(await publishAs(editor, [add(NOTE, 'x_note', { type: 'text' })]));
    ok(await publishAs(editor, [{ op: 'remove', id: NOTE }]));
    ok(await publishAs(editor, [add(NOTE, 'x_note', { type: 'text' })]));
  });

  it('S5: not by taking the hidden date off a number pattern', async () => {
    ok(await publishAs(admin, [add(NUMBER, 'x_number', { type: 'text', autoNumber: numbered })]));
    expect(await editorSees()).not.toContain(NUMBER);
    const { dateFieldId: _date, ...undated } = numbered;
    const res = await publishAs(editor, [
      update(NUMBER, 'x_number', { type: 'text', autoNumber: undated }),
    ]);
    expect(refusals(res)).toContain(shown(NUMBER));
  });

  it('nor by publishing the draft another person made; who sees the field publishes it', async () => {
    await apply(admin, [update(TOTAL, 'x_total', plain)]);
    expect(refusals(await publish(editor))).toContain(shown(TOTAL));
    ok(await publish(admin));
  });

  it.each([
    ['unique', { unique: true }],
    ['a default over what they see', { defaultValue: { formula: 'name' } }],
    ['both', { unique: true, defaultValue: { formula: 'name' } }],
    ['a show-when condition', { showWhen: { formula: 'ISBLANK(name)' } }],
    ['a formula', { computed: { formula: 'name' } }],
    ['a number pattern', { autoNumber: { pattern: 'C-{seq:4}' } }],
  ])('F2d: refuses %s on a field hidden from the publisher', async (_, more) => {
    const op = update(CODE, 'x_code', { type: 'text', ...more });
    expect(refusals(await publishAs(editor, [op]))).toEqual([unseen(CODE)]);
  });

  it('F2d: a new name of it is no such change; who sees it may change all', async () => {
    const renamed = { type: 'text', name: en('Another name') };
    ok(await publishAs(editor, [update(CODE, 'x_code', renamed)]));
    const before = (await draftOf()).baseVersion;
    const both = { ...renamed, unique: true, defaultValue: { formula: 'name' } };
    ok(await publishAs(admin, [update(CODE, 'x_code', both)]));
    // The editor's own work goes on beside it, and a rollback is judged like a publish.
    ok(await publishAs(editor, [add(id(13), 'x_more', { type: 'text' })]));
    expect(refusals(await call(editor, 'builder.rollback', { toVersion: before }))).toEqual([
      unseen(CODE),
    ]);
    ok(await call(admin, 'builder.rollback', { toVersion: before }));
  });
});
