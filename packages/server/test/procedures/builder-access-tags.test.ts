// TUI02S05 (design part 12, 2.12, 4.1; configuration.md §2.3, §2.8): through the API,
// `builder.draftApply` lets a tenant add, change and remove a field's tags and the tag rules of a
// role and of its type rules when it has the feature `access.tags`. Without the key each is
// VALIDATION `feature_off` at its operation, nothing of the call applied, while an operation that
// leaves them as they were passes (a tagged field renamed, a role with tag rules edited), and a
// change cannot be split over two operations. What is published applies whatever the key: a tag
// rule still hides its fields after the key went away.
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_TAGS_FEATURE, featureIssue } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { lastKnownBodyCases } from './builder-last-known.cases.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from './support.ts';

const TAGGED = newId();
const PLAIN = newId();
const ROLE = newId();
const actor = { userId: null, staffId: null, requestId: 'builder-access-tags' };
const read = { allow: true };

interface Entry {
  id: string;
  kind: string;
  key: string;
  body?: unknown;
}
interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
  doc: { objects: Entry[] };
}
type Op = Record<string, unknown>;

const plainBody = (order: number, more: Record<string, unknown> = {}) => ({
  typeId: DEAL,
  type: 'text',
  name: { en: 'Text' },
  order,
  ...more,
});
const taggedBody = (more: Record<string, unknown> = {}) =>
  plainBody(210, { tags: ['financial', 'secret'], ...more });
const roleBody = (more: Record<string, unknown> = {}) => ({
  name: { en: 'Reader' },
  grants: {},
  rules: { [DEAL]: { read, tags: { personal: 'readonly' } } },
  tagRules: { financial: 'hidden' },
  ...more,
});
const add = (id: string, kind: string, key: string, body: unknown): Op => ({
  op: 'add',
  object: { id, kind, key, body },
});
const update = (id: string, body: unknown): Op => ({ op: 'update', id, body });
const without = (body: Record<string, unknown>, member: string) => {
  const { [member]: _gone, ...rest } = body;
  return rest;
};

let ws: Workspace;
let app: ReturnType<typeof testApp>;

async function call(m: Member, procedure: string, input?: unknown) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
}
const admin = () => ws.members.admin;
async function ok<T>(m: Member, procedure: string, input?: unknown): Promise<T> {
  const res = await call(m, procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
const draft = async () => (await ok<{ draft: View }>(admin(), 'builder.draftGet')).draft;
const apply = async (ops: Op[]) =>
  call(admin(), 'builder.draftApply', { expectedRev: (await draft()).rev, ops });
const discard = async () => {
  const d = await draft();
  if (d.open) await ok(admin(), 'builder.draftDiscard', { expectedRev: d.rev });
};
/** Sets the key by override and makes a new app, which reads the tenant's features afresh. */
async function withAccessTags(on: boolean): Promise<void> {
  await overrideFeatures(ws.tenantId, { 'access.tags': on });
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}
const bodyOf = async (id: string) => (await draft()).doc.objects.find((o) => o.id === id)?.body;

/** Every change of a tag or a tag rule of the published field and role, one operation each. */
const changes: [string, Op][] = [
  ['a tag on a field without any', update(PLAIN, plainBody(211, { tags: ['personal'] }))],
  ['one more tag', update(TAGGED, taggedBody({ tags: ['financial', 'secret', 'personal'] }))],
  ['another tag', update(TAGGED, taggedBody({ tags: ['financial', 'personal'] }))],
  ['one tag less', update(TAGGED, taggedBody({ tags: ['financial'] }))],
  ['no tag any more', update(TAGGED, without(taggedBody(), 'tags'))],
  [
    'one more tag rule of the role',
    update(ROLE, roleBody({ tagRules: { financial: 'hidden', secret: 'hidden' } })),
  ],
  ['another tag rule of the role', update(ROLE, roleBody({ tagRules: { financial: 'readonly' } }))],
  ['no tag rule of the role', update(ROLE, without(roleBody(), 'tagRules'))],
  [
    'a tag rule on another type',
    update(
      ROLE,
      roleBody({
        rules: { ...roleBody().rules, [COMPANY]: { read, tags: { secret: 'hidden' } } },
      }),
    ),
  ],
  [
    'another tag rule of the type',
    update(ROLE, roleBody({ rules: { [DEAL]: { read, tags: { personal: 'hidden' } } } })),
  ],
  ['no tag rule of the type', update(ROLE, roleBody({ rules: { [DEAL]: { read } } }))],
  ['a new field with a tag', add(newId(), 'field', 'x_new', taggedBody())],
  ['a new role with a tag rule', add(newId(), 'role', 'x_new', roleBody({ rules: {} }))],
  [
    'a new role with a tag rule of a type',
    add(newId(), 'role', 'x_new', without(roleBody(), 'tagRules')),
  ],
];

beforeAll(async () => {
  ws = await crmWorkspace();
  await withAccessTags(true);
}, 120_000);
afterAll(async () => {
  await discard();
});

describe('with the feature access.tags', () => {
  it('draftApply and publish keep tags and tag rules as sent', async () => {
    const applied = await apply([
      add(TAGGED, 'field', 'x_tagged', taggedBody()),
      add(PLAIN, 'field', 'x_plain', plainBody(211)),
      add(ROLE, 'role', 'x_reader', roleBody()),
    ]);
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect((applied.data as { issues: unknown[] }).issues).toEqual([]);
    const { baseVersion, rev } = await draft();
    await ok(admin(), 'builder.publish', { baseVersion, expectedRev: rev });
    expect(await bodyOf(TAGGED)).toEqual(taggedBody());
    expect(await bodyOf(ROLE)).toEqual(roleBody());
  });

  it.each(changes)('applies %s', async (_label, op) => {
    const res = await apply([op]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { id, body } = (op.op === 'add' ? op.object : op) as { id: string; body: unknown };
    expect(await bodyOf(id)).toEqual(body);
    await discard();
  });
});

describe('without the feature access.tags', () => {
  beforeAll(async () => {
    await withAccessTags(false);
  });

  const refused = async (ops: Op[], index: number) => {
    const before = await draft();
    const res = await apply(ops);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: `ops.${index}`, code: 'feature_off' }] },
    });
    expect((await draft()).rev, 'nothing applied').toBe(before.rev);
  };

  it.each(changes)('refuses %s', async (_label, op) => {
    await refused([op], 0);
  });

  it('does not refuse an operation that leaves tags and tag rules as they were', async () => {
    // The field renamed with its tags in another order; the role with a wider name, another rule
    // beside the tag rules and one more record type; a field and a role without any tag.
    const field = taggedBody({ name: { en: 'Renamed' }, tags: ['secret', 'financial'] });
    const role = roleBody({
      name: { en: 'Renamed' },
      rules: {
        [COMPANY]: { read },
        [DEAL]: {
          tags: { personal: 'readonly' },
          read,
          update: read,
          fields: { [NAME]: 'hidden' },
        },
      },
    });
    const res = await apply([
      update(TAGGED, field),
      update(ROLE, role),
      update(PLAIN, plainBody(211, { name: { en: 'Renamed' } })),
      add(newId(), 'field', 'x_other', plainBody(212)),
      add(newId(), 'role', 'x_other', { name: { en: 'Other' }, grants: {}, rules: {} }),
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await bodyOf(TAGGED)).toEqual(field);
    expect(await bodyOf(ROLE)).toEqual(role);
    // The renamed field and role are now the state before the next call: still no change.
    expect((await apply([update(ROLE, { ...role, name: { en: 'Again' } })])).status).toBe(200);
    await discard();
  });

  it('cannot be passed by a change split over two operations', async () => {
    await refused(
      [
        update(TAGGED, taggedBody({ name: { en: 'Renamed' } })),
        update(TAGGED, taggedBody({ name: { en: 'Renamed' }, tags: ['financial'] })),
      ],
      1,
    );
    await refused(
      [
        update(ROLE, roleBody({ name: { en: 'Renamed' } })),
        update(ROLE, without(roleBody({ name: { en: 'Renamed' } }), 'tagRules')),
      ],
      1,
    );
    const field = newId();
    await refused(
      [
        add(field, 'field', 'x_later', plainBody(213)),
        update(field, plainBody(213, { tags: ['secret'] })),
      ],
      1,
    );
    const role = newId();
    const bare = { name: { en: 'Later' }, grants: {}, rules: { [DEAL]: { read } } };
    await refused(
      [
        add(role, 'role', 'x_later', bare),
        update(role, { ...bare, tagRules: { secret: 'hidden' } }),
      ],
      1,
    );
  });

  it('lets a tagged field and a role with tag rules be removed', async () => {
    const res = await apply([
      { op: 'remove', id: TAGGED },
      { op: 'remove', id: ROLE },
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await discard();
  });

  it('what is published still hides: the tagged field of a member with the tag rule', async () => {
    await setUserRoles(ws.db, actor, ws.mover.userId, [ROLE]);
    const values = {
      [NAME]: 'Tagged deal',
      [STAGE]: 'won',
      [TAGGED]: 'Hidden text',
      [PLAIN]: 'Open text',
    };
    const made = await ok<{ id: string }>(admin(), 'records.create', { typeId: DEAL, values });
    const seen = async (m: Member) => {
      const { config } = await ok<{
        config: { recordTypes: { id: string; fields: { id: string }[] }[] };
      }>(m, 'config.resolved');
      const row = await ok<{ values: Record<string, unknown> }>(m, 'records.get', {
        typeId: DEAL,
        id: made.id,
      });
      const fields = config.recordTypes.find((t) => t.id === DEAL)?.fields.map((f) => f.id);
      return { fields, values: row.values };
    };
    const owner = await seen(admin());
    expect(owner.fields).toEqual(expect.arrayContaining([TAGGED, PLAIN]));
    expect(owner.values).toMatchObject(values);
    const member = await seen(ws.mover);
    expect(member.fields).toContain(PLAIN);
    expect(member.fields).not.toContain(TAGGED);
    expect(member.values).toMatchObject({ [NAME]: 'Tagged deal', [PLAIN]: 'Open text' });
    expect(Object.keys(member.values)).not.toContain(TAGGED);
  });
});

// The comparison itself, without a database: every operation is judged against the draft before
// the call, which covers the layers below it.
describe('featureIssue and access.tags', () => {
  const TEMPLATE = newId();
  const entry = (id: string, kind: string, key: string, body: unknown) => ({
    id,
    kind,
    key,
    rev: 1,
    body,
  });
  const layers = [
    {
      templateId: TEMPLATE,
      version: 1,
      doc: {
        schemaVersion: 2,
        objects: [
          entry(ROLE, 'role', 'reader', roleBody()),
          entry(TAGGED, 'field', 'tagged', taggedBody()),
          entry(PLAIN, 'field', 'plain', plainBody(211)),
        ],
      },
    },
  ];
  const issueIn = (objects: unknown[], ops: Op[], features: string[] = []) =>
    featureIssue({ layers, doc: { schemaVersion: 2, objects } } as never, ops as never, features);

  it('judges a template’s objects as the tenant’s own, and refuses nothing with the key', () => {
    for (const [label, op] of changes) {
      expect(issueIn([], [op]), label).toBe(0);
      expect(issueIn([], [op], [ACCESS_TAGS_FEATURE]), label).toBeNull();
    }
    expect(issueIn([], [update(TAGGED, taggedBody({ name: { en: 'Renamed' } }))])).toBeNull();
    expect(issueIn([], [update(ROLE, roleBody({ name: { en: 'Renamed' } }))])).toBeNull();
  });

  it('compares with the entry of the draft, and lets a remove and a restore pass', () => {
    const base = { layer: TEMPLATE, rev: 1 };
    const covered = [
      { ...entry(TAGGED, 'field', 'tagged', without(taggedBody(), 'tags')), base },
      { ...entry(ROLE, 'role', 'reader', without(roleBody(), 'tagRules')), base },
    ];
    // What the template has is a change of what the draft had.
    expect(issueIn(covered, [update(TAGGED, taggedBody())])).toBe(0);
    expect(issueIn(covered, [update(ROLE, roleBody())])).toBe(0);
    const restore = [
      { op: 'restore', id: TAGGED },
      { op: 'restore', id: ROLE },
    ];
    expect(issueIn(covered, restore)).toBeNull();
    expect(issueIn(covered, [...restore, update(ROLE, roleBody())])).toBe(2);
    expect(issueIn([], [{ op: 'remove', id: ROLE }])).toBeNull();
    // Added again under its id, a role keeps the tag rules the id had (TUI02-F1); a role added
    // with tag rules under a new id needs the key.
    const again = (body: unknown) => [{ op: 'remove', id: ROLE }, add(ROLE, 'role', 'x_r', body)];
    expect(issueIn([], again(roleBody()))).toBeNull();
    expect(issueIn([], again(without(roleBody(), 'tagRules')))).toBe(1);
    expect(issueIn([], [add(newId(), 'role', 'x_reader', roleBody())])).toBe(0);
  });

  it('neither access.rules nor portal stands in for the key', () => {
    const portal = { ...roleBody(), audience: 'portal' };
    const op = add(newId(), 'role', 'x_portal', portal);
    expect(issueIn([], [op], ['access.rules', 'portal'])).toBe(0);
    expect(issueIn([], [op], [ACCESS_TAGS_FEATURE])).toBeNull();
  });
});

lastKnownBodyCases(ACCESS_TAGS_FEATURE);
