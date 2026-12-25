// Field tags, tag rules, `export` rules and named actions in a preview (design part 12, 2.12, 2.14;
// configuration.md §5.8, §8.3), through the API and over both configuration storages (§7). The
// mover publishes and edits roles, and their role hides what is tagged `secret`, locks what is
// tagged `financial` and exports won deals only. Whatever a draft says of the tags, the tag rules,
// the `export` rule or a named action, wider or narrower, a preview (`1`, `live`, as a role) answers
// a record call as the published version does: nothing opens and nothing closes. Only a field the
// draft alone has is judged by the draft's own tags and tag rules, and is drawn empty.
// `access.explain` answers the same with a preview header, within what the asker sees in it.
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import type { AccessExplanation } from '../../src/access-explain.ts';
import { COMPANY, DEAL, type Member, NAME, STAGE } from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace, type View } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'preview-tags' };
const en = (text: string) => ({ en: text });
const allow = { allow: true };
const everything = { read: allow, create: allow, update: allow, delete: allow };
const SECRET_TEXT = 'Tagged secret text';

type Headers = Record<string, string>;
const NONE: Headers = {};
const READ_ONLY: Headers = { 'x-config-preview': '1' };
const LIVE: Headers = { 'x-config-preview': 'live' };
const as = (...ids: string[]): Headers => ({
  ...LIVE,
  'x-config-preview-roles': ids.join(','),
});

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Resolved {
  recordTypes: {
    id: string;
    fields: { id: string; unpublished?: boolean }[];
    access: Record<string, unknown>;
  }[];
}

describe.each([1, 2] as const)('tags in a preview over configuration storage %s', (storage) => {
  const TAGGED = newId();
  const WIDE = newId();
  const SECRET = newId();
  const PAY = newId();
  const OPEN = newId();
  let g: GrantWorkspace;
  const deals = { won: '', lead: '' };
  const admin = () => g.ws.members.admin;
  const mover = () => g.ws.mover;

  const dealField = (key: string, tags?: string[]) => ({
    typeId: DEAL,
    type: 'text',
    name: en(key),
    order: 90,
    ...(tags ? { tags } : {}),
  });
  const addField = (id: string, key: string, tags?: string[]) => ({
    op: 'add',
    object: { id, kind: 'field', key, body: dealField(key, tags) },
  });
  const wonOnly = {
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
  };
  /** The mover's role as published. */
  const role = {
    name: en('Tagged'),
    grants: { 'config.edit.roles': true, 'config.edit.data': true, 'config.publish': true },
    rules: {
      [DEAL]: {
        read: allow,
        update: allow,
        tags: { financial: 'readonly' },
        actions: { export: wonOnly },
      },
    },
    tagRules: { secret: 'hidden' },
  };
  const { tagRules: _tagRules, ...withoutTagRules } = role;
  const onDeal = (rule: object) => ({ ...role, rules: { [DEAL]: rule } });

  async function ok<T>(m: Member, procedure: string, input?: unknown, headers = NONE): Promise<T> {
    const res = await g.call(m, procedure, input, headers);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  }
  const apply = async (m: Member, ops: unknown[]) =>
    ok<View>(m, 'builder.draftApply', { expectedRev: (await g.draft()).rev, ops });
  const resolved = async (m: Member, headers: Headers) =>
    (await ok<{ config: Resolved }>(m, 'config.resolved', undefined, headers)).config;
  const dealType = (config: Resolved) => config.recordTypes.find((t) => t.id === DEAL);
  /** The published part of the deal type, and the ids of the fields only the draft has. */
  const parts = (config: Resolved) => {
    const type = dealType(config);
    return {
      published: { ...type, fields: type?.fields.filter((f) => !f.unpublished) },
      drawn: (type?.fields ?? []).filter((f) => f.unpublished).map((f) => f.id),
    };
  };
  const explain = (m: Member, headers: Headers, input: Record<string, unknown> = {}) =>
    g.call(
      m,
      'access.explain',
      { userId: mover().userId, typeId: DEAL, recordId: deals.lead, ...input },
      headers,
    );

  /** Every way to read the deals. */
  async function reads(m: Member, headers: Headers) {
    const not = (field: string) => ({
      v: 1,
      root: { op: 'not', arg: { op: 'empty', arg: { field } } },
    });
    const calls: [string, unknown][] = [
      ['records.list', { typeId: DEAL }],
      ['records.get', { typeId: DEAL, id: deals.lead }],
      ['records.list', { typeId: DEAL, filter: not(SECRET) }],
      ['records.list', { typeId: DEAL, filter: not(OPEN) }],
      ['records.totals', { typeId: DEAL, measures: [{ fn: 'count' }], groupBy: { field: SECRET } }],
      ['records.exportCsv', { typeId: DEAL }],
      ['records.list', { typeId: COMPANY }],
    ];
    const out: { call: string; status: number; data: unknown }[] = [];
    for (const [call, input] of calls) {
      const answer = await g.call(m, call, input, headers);
      if (call !== 'records.exportCsv' || answer.status !== 200) {
        out.push({ call, ...answer });
        continue;
      }
      // An export says up to when its data reaches (`asOf`, track TS9A), a moment of its own call:
      // it is there in every answer and is compared by its form.
      const { asOf, ...data } = answer.data as { asOf?: unknown };
      expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      out.push({ call, ...answer, data });
    }
    return out;
  }

  beforeAll(async () => {
    g = await grantWorkspace({
      features: {
        'builder.role_preview': true,
        'records.csv': true,
        'access.explain': true,
        'access.tags': true,
      },
    });
    await g.discard();
    if (storage === 2) await toRows(g.ws.db, actor);
    expect(await storageOf(g.ws.db)).toBe(storage);
    await apply(admin(), [
      addField(SECRET, 'x_secret', ['secret']),
      addField(PAY, 'x_pay', ['financial']),
      addField(OPEN, 'x_open'),
      { op: 'add', object: { id: TAGGED, kind: 'role', key: 'x_tagged', body: role } },
    ]);
    const d = await g.draft();
    await ok(admin(), 'builder.publish', { baseVersion: d.baseVersion, expectedRev: d.rev });
    // Assigned beside it: a role of that id, which only a draft will have.
    await setUserRoles(g.ws.db, actor, mover().userId, [TAGGED, WIDE]);
    for (const stage of ['won', 'lead'] as const) {
      const made = await ok<Row>(admin(), 'records.create', {
        typeId: DEAL,
        values: {
          [NAME]: `Tagged ${stage}`,
          [STAGE]: stage,
          [SECRET]: SECRET_TEXT,
          [PAY]: 'Paid',
          [OPEN]: 'Open',
        },
      });
      deals[stage] = made.id;
    }
  }, 240_000);

  afterEach(() => g?.discard());

  it('the published answers, which every preview below is compared with', async () => {
    const answers = await reads(mover(), NONE);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 422, 200, 422, 200, 403]);
    const text = JSON.stringify(answers);
    expect(text).not.toContain(SECRET_TEXT);
    expect(text).toContain('Paid');
    const csv = JSON.stringify(answers[5]);
    expect(csv).toContain('Tagged won');
    expect(csv).not.toContain('Tagged lead');
    // The control: without the role's rules all of it is there.
    expect(JSON.stringify(await reads(admin(), NONE))).toContain(SECRET_TEXT);
    const type = dealType(await resolved(mover(), NONE));
    expect(type?.fields.map((f) => f.id)).not.toContain(SECRET);
    expect(type?.access.export).toEqual(wonOnly);
  }, 60_000);

  const wide = {
    op: 'add',
    object: {
      id: WIDE,
      kind: 'role',
      key: 'x_wide',
      body: { name: en('Wide'), grants: {}, rules: { [DEAL]: everything, [COMPANY]: everything } },
    },
  };
  const F_TAGGED = newId();
  const F_PLAIN = newId();
  const drafts: [string, unknown[]][] = [
    [
      'a tag and the named actions removed',
      [
        { op: 'update', id: SECRET, body: dealField('x_secret') },
        {
          op: 'update',
          id: TAGGED,
          body: onDeal({ read: allow, update: allow, tags: { financial: 'readonly' } }),
        },
      ],
    ],
    [
      'the tag rules removed, export widened, a named action and a wide role added',
      [
        {
          op: 'update',
          id: TAGGED,
          body: {
            ...withoutTagRules,
            rules: { [DEAL]: { ...everything, actions: { export: allow, approve: allow } } },
          },
        },
        wide,
      ],
    ],
    // What would close: a tag put on an open field, and a rule that exports nothing.
    [
      'a tag added and export refused',
      [
        { op: 'update', id: OPEN, body: dealField('x_open', ['secret']) },
        {
          op: 'update',
          id: TAGGED,
          body: onDeal({ ...role.rules[DEAL], actions: { export: { allow: false } } }),
        },
      ],
    ],
  ];

  it.each(drafts)(
    'answers as published: %s',
    async (_name, ops) => {
      const plain = await reads(mover(), NONE);
      const type = parts(await resolved(mover(), NONE)).published;
      // As a role the two equal conditions are joined (permissions.md §2.10), draft or no draft.
      const typeAsRole = parts(await resolved(mover(), as(TAGGED))).published;
      const explained = await explain(admin(), NONE);
      expect(explained.status).toBe(200);
      await apply(mover(), ops);
      for (const headers of [READ_ONLY, LIVE, as(TAGGED, WIDE)]) {
        const label = JSON.stringify(headers);
        expect(await reads(mover(), headers), label).toEqual(plain);
        expect(parts(await resolved(mover(), headers)), label).toEqual({
          published: 'x-config-preview-roles' in headers ? typeAsRole : type,
          drawn: [],
        });
      }
      // Someone who sees everything, drawn as the role, sees what the role sees as published.
      expect(await reads(admin(), as(TAGGED))).toEqual(plain);
      // A field locked by its tag is not written, and `1` writes nothing.
      const values = { [PAY]: 'Changed', [SECRET]: 'Changed' };
      const read = { typeId: DEAL, id: deals.lead };
      const before = await ok<Row>(admin(), 'records.get', read);
      const update = { ...read, expectedVersion: before.version, values };
      expect((await g.call(mover(), 'records.update', update, READ_ONLY)).status).toBe(403);
      expect((await g.call(mover(), 'records.update', update, as(TAGGED, WIDE))).status).toBe(403);
      await g.call(mover(), 'records.update', update, LIVE);
      expect((await ok<Row>(admin(), 'records.get', read)).values).toEqual(before.values);
      // The explanation is the published one: a preview changes neither roles nor actions in it.
      for (const headers of [READ_ONLY, LIVE]) {
        expect(await explain(admin(), headers), JSON.stringify(headers)).toEqual(explained);
      }
    },
    90_000,
  );

  it('a role only the draft has allows nothing, alone or drawn by one who sees everything', async () => {
    await apply(mover(), [wide]);
    for (const m of [mover(), admin()]) {
      const answers = await reads(m, as(WIDE));
      expect(answers.map((a) => a.status)).toEqual([403, 403, 403, 403, 403, 403, 403]);
    }
  }, 60_000);

  it('a field only the draft has is drawn, empty, by the draft’s own tags and tag rules', async () => {
    const plain = await reads(mover(), NONE);
    await apply(mover(), [
      addField(F_TAGGED, 'x_f_tagged', ['secret']),
      addField(F_PLAIN, 'x_f_plain', ['other']),
    ]);
    for (const headers of [READ_ONLY, LIVE, as(TAGGED)]) {
      const label = JSON.stringify(headers);
      expect(parts(await resolved(mover(), headers)).drawn, label).toEqual([F_PLAIN]);
      expect(await reads(mover(), headers), label).toEqual(plain);
    }
    // The draft's role no longer hides the tag: the new field is drawn, the published one is not.
    await apply(mover(), [{ op: 'update', id: TAGGED, body: withoutTagRules }]);
    const both = await resolved(mover(), READ_ONLY);
    expect(parts(both).drawn.sort()).toEqual([F_TAGGED, F_PLAIN].sort());
    expect(dealType(both)?.fields.map((f) => f.id)).not.toContain(SECRET);
    expect(await reads(mover(), READ_ONLY)).toEqual(plain);
  }, 60_000);

  it('access.explain in a preview as roles names nothing those roles do not see', async () => {
    const own = (await explain(admin(), NONE)).data as AccessExplanation;
    expect(own.total.hidden).toEqual([{ field: SECRET, reason: 'tag', tag: 'secret' }]);
    // The draft untags the field; the asker sees the deals as the published role does.
    await apply(mover(), [{ op: 'update', id: SECRET, body: dealField('x_secret') }]);
    const res = await explain(admin(), as(TAGGED));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const narrowed = res.data as AccessExplanation;
    expect(narrowed.total.hidden).toEqual([{ field: null }]);
    expect(narrowed.total.actions).toEqual(own.total.actions);
    expect(narrowed.record?.fields).toContainEqual({ field: null, visible: false });
    expect(JSON.stringify(narrowed)).not.toContain(SECRET);
    // What the role does not see is not found, a field, a type and a role of the draft alike.
    const missing = [
      await explain(admin(), as(TAGGED), { fieldId: SECRET }),
      await explain(admin(), as(TAGGED), { typeId: COMPANY, recordId: undefined }),
    ];
    await apply(mover(), [wide, addField(F_PLAIN, 'x_f_plain')]);
    missing.push(await explain(admin(), as(WIDE)));
    missing.push(await explain(admin(), LIVE, { fieldId: F_PLAIN }));
    expect(missing.map((m) => m.status)).toEqual([404, 404, 404, 404]);
    // The grant is the asker's own as published: the mover has none, whatever the draft gives.
    await apply(mover(), [
      {
        op: 'update',
        id: TAGGED,
        body: { ...role, grants: { ...role.grants, manageMembers: true } },
      },
    ]);
    expect((await explain(mover(), LIVE)).status).toBe(403);
  }, 60_000);
});
