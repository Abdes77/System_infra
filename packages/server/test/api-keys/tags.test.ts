// The tag rules of a role (permissions.md §1.4; design part 12, 2.12; track T12D) for a request
// with an API key, since the closing merge of T09A: the key's role is expanded with the schema of
// the published stack, as a member's roles are (`role-access.ts`), so what the role hides or locks
// by a tag is hidden or locked under `/api/v1`, a computed field over it included, and
// `apiKeys.create` judges the maker and the role expanded alike (`api-keys/store.ts`). A role left
// unexpanded would give nothing at all (§1.4), so every `200` here is also the expansion's proof.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { type TestApp, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { keyFor, v1 } from './support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'api-keys-tags-test' };

/** Tagged `financial`. */
const MARGIN = newId();
/** Computed from the margin alone, so it carries the margin's tag. */
const TWICE = newId();
const ROLE = {
  /** Hides everything tagged `financial`, on every type. */
  hiding: newId(),
  /** Locks what is tagged `financial` on deals. */
  locking: newId(),
  /** Reads and writes deals, every field. */
  plain: newId(),
  /** Manages members and hides what is tagged `financial`. */
  manager: newId(),
};

const yes = { allow: true };
const onDeals = { read: yes, create: yes, update: yes };
const field = (id: string, key: string, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, type: 'number', name: { en: key }, order: 900, ...body },
  }) as unknown as ConfigObject;
const role = (id: string, key: string, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [DEAL]: onDeals }, ...body },
  }) as unknown as ConfigObject;

const extra: ConfigObject[] = [
  field(MARGIN, 'x_margin', { tags: ['financial'] }),
  field(TWICE, 'x_twice', { computed: { formula: 'x_margin * 2' } }),
  role(ROLE.hiding, 'x_hiding', { tagRules: { financial: 'hidden' } }),
  role(ROLE.locking, 'x_locking', {
    rules: { [DEAL]: { ...onDeals, tags: { financial: 'readonly' } } },
  }),
  role(ROLE.plain, 'x_plain', {}),
  role(ROLE.manager, 'x_manager', {
    tagRules: { financial: 'hidden' },
    grants: { manageMembers: true },
  }),
];

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string; message?: string }[] };
}

let ws: Workspace;
let app: TestApp;
let deal: Row;
const keys = {} as Record<keyof typeof ROLE | 'admin', string>;

const ask = (who: keyof typeof keys, path: string, input: unknown) =>
  v1(app, ws.host, keys[who], path, input);
async function got(who: keyof typeof keys): Promise<Row> {
  const res = await ask(who, 'records/get', { typeId: DEAL, id: deal.id });
  expect(res.status, `${who} ${JSON.stringify(res.body)}`).toBe(200);
  return res.body as Row;
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await overrideFeatures(ws.tenantId, { 'api.keys': true, 'records.formulas': true });
  app = testApp();
  for (const name of Object.keys(ROLE) as (keyof typeof ROLE)[]) {
    keys[name] = (await keyFor(ws, ROLE[name])).key;
  }
  keys.admin = (await keyFor(ws, ROLE_IDS.admin)).key;
  const made = await answer<Row>(
    app.as(ws.members.admin.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Tagged', [STAGE]: 'lead', [MARGIN]: 500 },
    }),
  );
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  deal = made.data;
}, 120_000);

describe('a key whose role has a tag rule', () => {
  it('reads a record without the fields its role hides by tag, a computed one over them too', async () => {
    // The control: a role without a tag rule sees both, so they are there to be hidden.
    for (const who of ['admin', 'plain', 'locking'] as const) {
      const { values } = await got(who);
      expect([values[MARGIN], values[TWICE]], who).toEqual([500, 1000]);
    }
    const hidden = await got('hiding');
    expect(hidden.values[NAME]).toBe('Tagged');
    expect(Object.keys(hidden.values)).not.toContain(MARGIN);
    expect(Object.keys(hidden.values)).not.toContain(TWICE);

    const listed = await ask('hiding', 'records/list', { typeId: DEAL });
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    const text = JSON.stringify(listed.body);
    expect(text).toContain(deal.id);
    expect(text).not.toContain(MARGIN);
    expect(text).not.toContain(TWICE);
  });

  it('cannot ask by a hidden field, and a hidden or locked value it sends is left out (§4.1)', async () => {
    for (const fieldId of [MARGIN, TWICE]) {
      const byHidden = await ask('hiding', 'records/list', {
        typeId: DEAL,
        filter: { v: 1, root: { op: 'gt', left: { field: fieldId }, right: { value: 1 } } },
      });
      // Refused as an unknown field is (permissions.md §3.5).
      expect(byHidden.status, JSON.stringify(byHidden.body)).toBe(422);
      expect(byHidden.body).toMatchObject({
        data: { issues: [{ path: 'filter', code: 'unknown_field' }] },
      });
      expect(JSON.stringify(byHidden.body)).not.toContain(deal.id);
    }
    // The control: the same question is answered for a role that sees the field.
    const byShown = await ask('plain', 'records/list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'gt', left: { field: MARGIN }, right: { value: 1 } } },
    });
    expect(byShown.status, JSON.stringify(byShown.body)).toBe(200);
    expect(JSON.stringify(byShown.body)).toContain(deal.id);

    for (const who of ['hiding', 'locking'] as const) {
      const written = await ask(who, 'records/update', {
        typeId: DEAL,
        id: deal.id,
        expectedVersion: deal.version,
        values: { [MARGIN]: 900, [NAME]: `By ${who}` },
      });
      expect(written.status, `${who} ${JSON.stringify(written.body)}`).toBe(200);
      deal = written.body as Row;
      // The name was theirs to write; the margin stays what it was, and so does what is computed.
      const { values } = await got('admin');
      expect([values[NAME], values[MARGIN], values[TWICE]], who).toEqual([`By ${who}`, 500, 1000]);

      const made = await ask(who, 'records/create', {
        typeId: DEAL,
        values: { [NAME]: `Made by ${who}`, [STAGE]: 'lead', [MARGIN]: 900 },
      });
      expect(made.status, `${who} ${JSON.stringify(made.body)}`).toBe(200);
      const stored = await ask('admin', 'records/get', {
        typeId: DEAL,
        id: (made.body as Row).id,
      });
      expect(Object.keys((stored.body as Row).values), who).not.toContain(MARGIN);
    }
    // The control: the same value is written for a role without a tag rule.
    const plain = await ask('plain', 'records/update', {
      typeId: DEAL,
      id: deal.id,
      expectedVersion: deal.version,
      values: { [MARGIN]: 700 },
    });
    expect(plain.status, JSON.stringify(plain.body)).toBe(200);
    deal = plain.body as Row;
    expect((await got('admin')).values).toMatchObject({ [MARGIN]: 700, [TWICE]: 1400 });
    expect(Object.keys((await got('hiding')).values)).not.toContain(MARGIN);
  });

  it('learns of the schema only what its role shows', async () => {
    interface Schema {
      recordTypes: { id: string; fields: { id: string; readonly: boolean }[] }[];
    }
    const fieldsOf = async (who: keyof typeof keys) => {
      const res = await ask(who, 'publicApi/schema', {});
      expect(res.status, `${who} ${JSON.stringify(res.body)}`).toBe(200);
      const type = (res.body as Schema).recordTypes.find((t) => t.id === DEAL);
      const locked = new Map(type?.fields.map((f) => [f.id, f.readonly]));
      return { locked, text: JSON.stringify(res.body) };
    };
    // A computed field is read-only for everyone (permissions.md §3.10).
    const plain = await fieldsOf('plain');
    expect([NAME, MARGIN, TWICE].map((id) => plain.locked.get(id))).toEqual([false, false, true]);
    const hiding = await fieldsOf('hiding');
    expect(hiding.locked.get(NAME)).toBe(false);
    for (const secret of [MARGIN, TWICE, 'x_margin', 'x_twice']) {
      expect(hiding.text).not.toContain(secret);
    }
    // A locked field is shown, and not offered for writing.
    const locking = await fieldsOf('locking');
    expect([NAME, MARGIN, TWICE].map((id) => locking.locked.get(id))).toEqual([false, true, true]);
  });
});

describe('apiKeys.create with tag rules', () => {
  it('a maker whose tag rule hides a field makes no key for a role that shows it', async () => {
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [ROLE.manager]);
    const create = (roleId: string) =>
      answer<{ id: string; key: string } & Refusal>(
        testApp()
          .as(ws.mover.session, ws.host)
          .call('apiKeys.create', { id: newId(), name: 'Export', roleId }),
      );
    // A role that hides, by its own tag rule, what the maker's hides: covered.
    const covered = await create(ROLE.hiding);
    expect(covered.status, JSON.stringify(covered.data)).toBe(200);
    const read = await v1(app, ws.host, covered.data.key, 'records/get', {
      typeId: DEAL,
      id: deal.id,
    });
    expect(read.status).toBe(200);
    expect(Object.keys((read.body as Row).values)).not.toContain(MARGIN);

    for (const roleId of [ROLE.plain, ROLE.locking]) {
      const refused = await create(roleId);
      expect(refused.status, JSON.stringify(refused.data)).toBe(422);
      const issues = refused.data.data?.issues ?? [];
      expect(issues.map(({ path, code }) => ({ path, code }))).toEqual([
        { path: 'roleId', code: 'run_as_exceeds' },
      ]);
      expect(issues[0]?.message).toContain('"kind":"hidden"');
      // Never the type or the field the maker may not see.
      expect(JSON.stringify(refused.data)).not.toContain(MARGIN);
      expect(JSON.stringify(refused.data)).not.toContain(TWICE);
    }
  }, 60_000);
});
