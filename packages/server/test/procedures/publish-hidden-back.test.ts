// What a version of the past held stays judged (configuration.md §7.14; review 1 of repairs 1): a
// field that comes back under its id is judged by the versions that held it as a field, with the
// roles those versions had, and a field hidden from the publisher keeps what answers for its
// values, so no refusal of a deletion or of a new record tells what it holds. The tests run in order.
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
  unseen,
  update,
} from './publish-desk.ts';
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
const KEPT_BACK = id(9);
const VIEWER = id(10);
const OPEN = id(11);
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
  field(KEPT_BACK, 'x_kept_back', text),
  field(OPEN, 'x_open', text),
  {
    id: EDITOR,
    kind: 'role',
    key: 'x_editor',
    body: role([AMOUNT, CODE, LINK, LOOSE, KEPT_BACK]),
  },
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
    await overrideFeatures(ws.tenantId, { 'records.formulas': true, 'access.tags': true });
    admin = ws.members.admin;
    editor = ws.members.limited;
    desk = publishDesk(app, ws);
    await setUserRoles(ws.db, seedActor, editor.userId, [EDITOR]);
    const values = { [NAME]: 'First', [STAGE]: 'lead', [CODE]: 'C-1', [TAGGED]: 'T-1' };
    deal = ok(await desk.call(admin, 'records.create', { typeId: DEAL, values })).id;
  }, 120_000);
  beforeEach(() => desk.clear());

  it('with the roles of the version that held the field, whoever removed it since', async () => {
    const cleaned = { op: 'update', id: EDITOR, body: role([AMOUNT, LINK, LOOSE, KEPT_BACK]) };
    ok(await desk.publishAs(admin, [remove(CODE), cleaned]));
    expect(refusals(await desk.publishAs(editor, [add(CODE, 'x_code', text)]))).toEqual([
      returning(CODE),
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
    expect(refusals(res)).toEqual([returning(TOTAL)]);
  });

  it('a field that comes back hidden keeps what fills it', async () => {
    ok(await desk.publishAs(admin, [remove(TAGGED)]));
    const filled = { ...tagged, unique: true, defaultValue: { formula: 'name' } };
    const res = await desk.publishAs(editor, [add(TAGGED, 'x_tagged', filled)]);
    expect(refusals(res)).toEqual([unseen(TAGGED)]);
    ok(await desk.publishAs(editor, [update(TAGGED, 'x_tagged', tagged)]));
  });

  it.each([
    ['refuses the deletion of its target', LINK, 'x_link', { ...link, onDelete: 'block' }],
    ['deletes with its target', LINK, 'x_link', { ...link, onDelete: 'cascade' }],
    ['points somewhere', LOOSE, 'x_loose', { ...link, onDelete: 'block' }],
    ['points elsewhere', LINK, 'x_link', { ...link, targetTypeId: DEAL }],
  ])('a hidden link comes to be one that %s: refused', async (_, fieldId, key, body) => {
    expect(refusals(await desk.publishAs(editor, [update(fieldId, key, body)]))).toEqual([
      unseen(fieldId),
    ]);
  });
  it('a hidden link with the default written out is the same link', async () => {
    ok(await desk.publishAs(editor, [update(LINK, 'x_link', { ...link, onDelete: 'clear' })]));
    ok(await desk.publishAs(admin, [update(LINK, 'x_link', { ...link, onDelete: 'block' })]));
  });

  const OWN = id(7);
  const KEPT = id(8);
  it('what only the publisher wrote records of hides nothing from them', async () => {
    const body = { name: en('Own'), pluralName: en('Owns'), storage: 'json' };
    const kept = { ...text, typeId: OWN };
    const object = { id: OWN, kind: 'record_type', key: 'x_own', body };
    ok(await desk.publishAs(editor, [{ op: 'add', object }, add(KEPT, 'x_kept', kept)]));
    ok(await desk.publishAs(editor, [update(KEPT, 'x_kept', { ...kept, unique: true })]));
  });

  // The roles somebody holds today say nothing about the time before the field was taken out.
  describe('with the roles the publisher held when the field was taken out', () => {
    const roles = (who: Member, held: string[]) => setUserRoles(ws.db, seedActor, who.userId, held);
    const editorHides = (more: string[]) => {
      const body = role([AMOUNT, LINK, LOOSE, ...more]);
      return { op: 'update', id: EDITOR, body };
    };
    const back = (who: Member, fieldId: string, key: string) =>
      desk.publishAs(who, [add(fieldId, key, text)]);

    it('a role given since does not show it', async () => {
      const viewer = { id: VIEWER, kind: 'role', key: 'x_viewer' };
      const body = role([AMOUNT, LINK, LOOSE]);
      ok(await desk.publishAs(admin, [{ op: 'add', object: { ...viewer, body } }]));
      ok(await desk.publishAs(admin, [remove(KEPT_BACK), editorHides([])]));
      await roles(editor, [EDITOR, VIEWER]);
      expect(refusals(await back(editor, KEPT_BACK, 'x_kept_back'))).toEqual([
        returning(KEPT_BACK),
      ]);
    });
    it('nor does it when the hiding role is gone and another change followed', async () => {
      await roles(editor, [VIEWER]);
      expect(refusals(await back(editor, KEPT_BACK, 'x_kept_back'))).toEqual([
        returning(KEPT_BACK),
      ]);
    });
    it('who held a role that showed it brings it back, also with another role since', async () => {
      const again = [add(KEPT_BACK, 'x_kept_back', text), editorHides([KEPT_BACK])];
      ok(await desk.publishAs(admin, again));
      ok(await desk.publishAs(admin, [remove(KEPT_BACK), editorHides([])]));
      await roles(editor, [EDITOR, VIEWER]);
      ok(await back(editor, KEPT_BACK, 'x_kept_back'));
    });
    it('a field that no role hid is brought back by whoever sees the record type now', async () => {
      await roles(ws.mover, []);
      ok(await desk.publishAs(admin, [remove(OPEN)]));
      await roles(ws.mover, [VIEWER]);
      ok(await back(ws.mover, OPEN, 'x_open'));
    });
  });
});
