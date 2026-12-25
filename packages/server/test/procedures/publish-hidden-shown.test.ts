// Review findings F2c, F2d and the suspicion S5 (configuration.md §7.14): who does not see a field
// neither makes it visible to themselves nor changes what fills it. The stored values of a
// calculated field, and the numbers given by a date, outlive the formula that hid them; a unique
// field with a default answers a create with whether a hidden value exists. The publisher here edits
// record types and publishes, and does not see the amount, the due date and a code of a deal; the
// administrator sees all of it and is never refused. The tests run in order.
import type { ConfigObject } from '@erp/config';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  add,
  en,
  field,
  ok,
  publishDesk,
  refusals,
  remove,
  returning,
  shown,
  unseen,
  update,
} from './publish-desk.ts';
import { AMOUNT, crmWorkspace, DEAL, type Member, NAME, STAGE, type Workspace } from './support.ts';

const id = (n: number) => `0190f300-0000-7000-8000-0000000b5${String(n).padStart(3, '0')}`;
const EDITOR = id(1);
const CODE = id(2);
const DUE = id(3);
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

describe('a write that would show the publisher what is hidden from them', () => {
  let ws: Workspace;
  let admin: Member;
  let editor: Member;
  let desk: ReturnType<typeof publishDesk>;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    admin = ws.members.admin;
    editor = ws.members.limited;
    desk = publishDesk(app, ws);
    await setUserRoles(ws.db, seedActor, editor.userId, [EDITOR]);
  }, 120_000);

  beforeEach(() => desk.clear());

  const TOTAL = id(10);
  const NUMBER = id(11);
  const plain = { type: 'money' };
  const total = { ...plain, computed: { formula: 'amount' } };
  const numbered = { pattern: 'D-{YYYY}-{seq:4}', dateFieldId: DUE };
  let deal = '';
  const editorSees = () => desk.sees(editor, deal);

  it('F2c: not by taking the formula off a calculated field', async () => {
    ok(await desk.publishAs(editor, [add(TOTAL, 'x_total', total)]));
    const values = {
      [NAME]: 'Secret',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 4242, currency: 'EUR' },
      [DUE]: '2031-05-06',
    };
    deal = ok(await desk.call(admin, 'records.create', { typeId: DEAL, values })).id;
    expect(await editorSees()).not.toContain(TOTAL);
    const res = await desk.publishAs(editor, [update(TOTAL, 'x_total', plain)]);
    expect(refusals(res)).toContain(shown(TOTAL));
    expect(await editorSees()).not.toContain(TOTAL);
  });

  it('F2c: not in two steps, removed and added again under its id without the formula', async () => {
    ok(await desk.publishAs(editor, [remove(TOTAL)]));
    const res = await desk.publishAs(editor, [add(TOTAL, 'x_total', plain)]);
    expect(refusals(res)).toEqual([returning(TOTAL)]);
    expect(await editorSees()).not.toContain(TOTAL);
  });

  it('F2c: with its formula it comes back, hidden as it was', async () => {
    ok(await desk.publishAs(editor, [add(TOTAL, 'x_total', total)]));
    expect(await editorSees()).not.toContain(TOTAL);
  });

  const NOTE = id(12);
  it('a field its maker sees is removed', async () => {
    ok(await desk.publishAs(editor, [add(NOTE, 'x_note', { type: 'text' })]));
    ok(await desk.publishAs(editor, [remove(NOTE)]));
  });
  it('and comes back as it was', async () => {
    ok(await desk.publishAs(editor, [add(NOTE, 'x_note', { type: 'text' })]));
  });

  it('S5: not by taking the hidden date off a number pattern', async () => {
    ok(
      await desk.publishAs(admin, [
        add(NUMBER, 'x_number', { type: 'text', autoNumber: numbered }),
      ]),
    );
    expect(await editorSees()).not.toContain(NUMBER);
    const { dateFieldId: _date, ...undated } = numbered;
    const res = await desk.publishAs(editor, [
      update(NUMBER, 'x_number', { type: 'text', autoNumber: undated }),
    ]);
    expect(refusals(res)).toContain(shown(NUMBER));
  });

  it('nor by publishing the draft another person made; who sees the field publishes it', async () => {
    await desk.apply(admin, [update(TOTAL, 'x_total', plain)]);
    expect(refusals(await desk.publish(editor))).toContain(shown(TOTAL));
    ok(await desk.publish(admin));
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
    expect(refusals(await desk.publishAs(editor, [op]))).toEqual([unseen(CODE)]);
  });

  const renamed = { type: 'text', name: en('Another name') };
  let before = 0;
  it('F2d: a new name of it is no such change; who sees it may change all', async () => {
    ok(await desk.publishAs(editor, [update(CODE, 'x_code', renamed)]));
    before = (await desk.draftOf()).baseVersion;
    const both = { ...renamed, unique: true, defaultValue: { formula: 'name' } };
    ok(await desk.publishAs(admin, [update(CODE, 'x_code', both)]));
  });

  it('F2d: a rollback is judged like a publish', async () => {
    // The editor's own work goes on beside it.
    ok(await desk.publishAs(editor, [add(id(13), 'x_more', { type: 'text' })]));
    expect(refusals(await desk.call(editor, 'builder.rollback', { toVersion: before }))).toEqual([
      unseen(CODE),
    ]);
    ok(await desk.call(admin, 'builder.rollback', { toVersion: before }));
  });
});
