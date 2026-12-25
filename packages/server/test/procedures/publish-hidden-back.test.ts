// What a version of the past held stays judged (configuration.md §7.14; review 1 of repairs 1): a
// field that comes back under its id is judged by the versions that held it as a field, with the
// roles those versions had. The tests run in order.
import type { ConfigObject } from '@erp/config';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { add, en, field, ok, publishDesk, refusals, remove, shown } from './publish-desk.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from './support.ts';

const id = (n: number) => `0190f300-0000-7000-8000-0000000b6${String(n).padStart(3, '0')}`;
const EDITOR = id(1);
const CODE = id(2);
const TAGGED = id(3);
const LINK = id(4);
const LOOSE = id(5);
const TOTAL = id(6);
const ALLOW = { allow: true };
const role = (hidden: string[]) => ({
  name: en('Data editor'),
  grants: { 'config.edit.data': true, 'config.publish': true },
  rules: {
    [DEAL]: {
      read: ALLOW,
      create: ALLOW,
      update: ALLOW,
      fields: Object.fromEntries(hidden.map((f) => [f, 'hidden'])),
      tags: { secret: 'hidden' },
    },
    [COMPANY]: { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW },
  },
});
const text = { type: 'text' };
const tagged = { ...text, tags: ['secret'] };
const link = { type: 'reference', targetTypeId: COMPANY };
const extra = [
  field(CODE, 'x_code', text),
  field(TAGGED, 'x_tagged', tagged),
  field(LINK, 'x_link', link),
  field(LOOSE, 'x_loose', { type: 'reference', onDelete: 'block' }),
  { id: EDITOR, kind: 'role', key: 'x_editor', body: role([AMOUNT, CODE, LINK, LOOSE]) },
].map((o) => ({ ...o, rev: 1 })) as ConfigObject[];
const seedActor = { userId: null, staffId: null, requestId: 'publish-hidden-back' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });

describe('what was hidden from the publisher stays judged', () => {
  let ws: Workspace;
  let admin: Member;
  let editor: Member;
  let desk: ReturnType<typeof publishDesk>;
  let deal = '';
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    admin = ws.members.admin;
    editor = ws.members.limited;
    desk = publishDesk(app, ws);
    await setUserRoles(ws.db, seedActor, editor.userId, [EDITOR]);
    const values = { [NAME]: 'First', [STAGE]: 'lead', [CODE]: 'C-1', [TAGGED]: 'T-1' };
    deal = ok(await desk.call(admin, 'records.create', { typeId: DEAL, values })).id;
  }, 120_000);
  beforeEach(() => desk.clear());

  it('with the roles of the version that held the field, whoever removed it since', async () => {
    const cleaned = { op: 'update', id: EDITOR, body: role([AMOUNT, LINK, LOOSE]) };
    ok(await desk.publishAs(admin, [remove(CODE), cleaned]));
    expect(refusals(await desk.publishAs(editor, [add(CODE, 'x_code', text)]))).toEqual([
      shown(CODE),
    ]);
    expect(await desk.sees(editor, deal)).not.toContain(CODE);
  });
  it('who saw the field then brings it back', async () => {
    ok(await desk.publishAs(admin, [add(CODE, 'x_code', text)]));
    expect(await desk.sees(admin, deal)).toContain(CODE);
  });

  const plain = { type: 'money' };
  it('by the version that held the id as a field: a calculated field goes', async () => {
    ok(
      await desk.publishAs(editor, [
        add(TOTAL, 'x_total', { ...plain, computed: { formula: 'amount' } }),
      ]),
    );
    ok(await desk.publishAs(editor, [remove(TOTAL)]));
  });
  it('by the version that held the id as a field: another object had the id since', async () => {
    const body = { name: en('Other'), pluralName: en('Others'), storage: 'json' };
    const object = { id: TOTAL, kind: 'record_type', key: 'x_other', body };
    ok(await desk.publishAs(editor, [{ op: 'add', object }]));
    ok(await desk.publishAs(editor, [remove(TOTAL)]));
  });
  it('by the version that held the id as a field: it comes back', async () => {
    const res = await desk.publishAs(editor, [add(TOTAL, 'x_total', plain)]);
    expect(refusals(res)).toEqual([shown(TOTAL)]);
  });
});
