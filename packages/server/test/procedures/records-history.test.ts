// `records.history` (step T03S03; docs/contracts/records.md §6.13, permissions.md §3.4, §3.9):
// the procedure answers the store's history through the caller's read rule and field modes of
// now, behind the feature key `records.history`, which no plan has. The tenant is the CRM
// template with the role `limited`, which never sees the amount of a deal.
//
// At the end (step T12IS03b): a record that was emptied, through the procedure, for a client that does
// not know the member `erased`, and for the inbox, which reads the history of a lead to learn whose
// a field is.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { eraseRecordValues } from '@erp/records/erase';
import { beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import {
  historyEntrySchema,
  historyPageSchema,
} from '../../../api-contract/src/schemas/records.ts';
import { markHistory } from '../../../records/test/erase/marks.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindLeads, type LeadMap } from '../../src/inbox/leads/binding.ts';
import { LeadAssessment } from '../../src/inbox/leads/contract.ts';
import { writeAssessment } from '../../src/inbox/leads/write.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { testApp } from '../../src/testing.ts';
import { inboxTenant } from '../inbox/support.ts';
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

interface Row {
  id: string;
  version: number;
}
interface Entry {
  version: number;
  at: string;
  action: string;
  actor: { userId: string | null; staff: boolean; system: boolean };
  changes: Record<string, [unknown, unknown]>;
  erased?: string[];
}
interface Page {
  entries: Entry[];
  nextCursor?: string;
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
const as = (m: Member, w: Workspace = ws) => app.as(m.session, w.host);
const money = (amount: number) => ({ amount, currency: 'EUR' });

/** Turns the feature on for a tenant before its first call (the tenant state is cached). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.history',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.history": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.history": true}'::jsonb`,
      [tenantId],
    );
  });
}

const call = async <T>(m: Member, path: string, input: unknown, w: Workspace = ws) =>
  answer<T>(as(m, w).call(path, input));

beforeAll(async () => {
  ws = await crmWorkspace();
  await grant(ws.tenantId);
});

describe('records.history', () => {
  let deal: Row;

  beforeAll(async () => {
    const admin = ws.members.admin;
    const made = await call<Row>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'History deal', [STAGE]: 'lead', [AMOUNT]: money(100) },
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    deal = made.data;
    const updates = [{ [AMOUNT]: money(200) }, { [NAME]: 'Renamed deal' }, {}];
    for (const [i, values] of updates.entries()) {
      const res = await call<Row>(admin, 'records.update', {
        typeId: DEAL,
        id: deal.id,
        expectedVersion: i + 1,
        values,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
  });

  it('gives the admin every version with a visible change, newest first', async () => {
    const res = await call<Page>(ws.members.admin, 'records.history', {
      typeId: DEAL,
      id: deal.id,
    });
    expect(res.status).toBe(200);
    expect(res.data.nextCursor).toBeUndefined();
    expect(res.data.entries.map((e) => [e.version, e.action])).toEqual([
      [3, 'update'],
      [2, 'update'],
      [1, 'create'],
    ]);
    expect(res.data.entries[1]?.changes).toEqual({ [AMOUNT]: [money(100), money(200)] });
    expect(res.data.entries[0]?.actor).toEqual({
      userId: ws.members.admin.userId,
      staff: false,
      system: false,
    });
  });

  it('leaves the hidden amount out of every entry, and the entry that changed only it', async () => {
    const res = await call<Page>(ws.members.limited, 'records.history', {
      typeId: DEAL,
      id: deal.id,
    });
    expect(res.status).toBe(200);
    expect(res.data.entries.map((e) => e.version)).toEqual([3, 1]);
    expect(res.data.entries[0]?.changes).toEqual({ [NAME]: ['History deal', 'Renamed deal'] });
    for (const e of res.data.entries) expect(AMOUNT in e.changes).toBe(false);
    expect(JSON.stringify(res.data)).not.toContain('"amount"');
  });

  it('pages with limit and cursor', async () => {
    const first = await call<Page>(ws.members.limited, 'records.history', {
      typeId: DEAL,
      id: deal.id,
      limit: 1,
    });
    expect(first.data.entries.map((e) => e.version)).toEqual([3]);
    expect(first.data.nextCursor).toEqual(expect.any(String));
    const second = await call<Page>(ws.members.limited, 'records.history', {
      typeId: DEAL,
      id: deal.id,
      limit: 1,
      cursor: first.data.nextCursor,
    });
    expect(second.data).toEqual({ entries: [expect.objectContaining({ version: 1 })] });
  });

  it('refuses a limit outside 1 to 100 and a cursor that is not one', async () => {
    for (const limit of [0, 101]) {
      const res = await call<Failure>(ws.members.admin, 'records.history', {
        typeId: DEAL,
        id: deal.id,
        limit,
      });
      expect(res.status).toBe(422);
      expect(res.data.data?.issues).toEqual([{ path: 'limit', code: 'out_of_range' }]);
    }
    const bad = await call<Failure>(ws.members.admin, 'records.history', {
      typeId: DEAL,
      id: deal.id,
      cursor: 'nonsense',
    });
    expect(bad.status).toBe(422);
    expect(bad.data.data?.issues).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
  });

  it('is NOT_FOUND for an unknown, deleted or foreign record', async () => {
    const admin = ws.members.admin;
    const gone = await call<Row>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Gone deal', [STAGE]: 'lead' },
    });
    const removed = await call(admin, 'records.remove', {
      typeId: DEAL,
      id: gone.data.id,
      expectedVersion: 1,
    });
    expect(removed.status).toBe(200);
    for (const id of [gone.data.id, '0190f300-0000-7000-8000-00000000ffff', 'not-an-id']) {
      const res = await call<Failure>(admin, 'records.history', { typeId: DEAL, id });
      expect(res.status, id).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
    }
    const other = await crmWorkspace();
    await grant(other.tenantId);
    const foreign = await call<Failure>(
      other.members.admin,
      'records.history',
      { typeId: DEAL, id: deal.id },
      other,
    );
    expect(foreign.status).toBe(404);
  });

  it('is not there for a tenant without the feature', async () => {
    const plain = await crmWorkspace();
    const res = await call<Failure>(
      plain.members.admin,
      'records.history',
      { typeId: DEAL, id: deal.id },
      plain,
    );
    expect(res.status).toBe(404);
    expect(res.data.code).toBe('NOT_FOUND');
  });
});

/** Empties fields of a record as the erasure of a person does, by the user `userId`. */
const erase = async (
  tenantId: string,
  db: TenantDb,
  userId: string | null,
  typeId: string,
  id: string,
  fieldIds: string[],
) => {
  const schema = await publishedSchema(tenantId);
  const actor = { userId, staffId: null, requestId: 'test.erase' };
  return commitChange(db, {
    actor,
    action: 'test.erase',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      eraseRecordValues(tx, schema, { typeId, id, fieldIds, actor, cause: { kind: 'erasure' } }),
    audit: () => ({}),
    events: (r) => r.events,
  });
};

describe('records.history of an emptied record', () => {
  const NONE = [null, null];
  let emptied: string;
  let marked: string;
  const entriesFor = async (m: Member, id: string): Promise<Entry[]> => {
    const res = await call<Page>(m, 'records.history', { typeId: DEAL, id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(JSON.stringify(res.data)).not.toContain('$erased');
    return res.data.entries;
  };

  beforeAll(async () => {
    const admin = ws.members.admin;
    const made = async () => {
      const row = await call<Row>(admin, 'records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Deal of Nora', [STAGE]: 'lead', [AMOUNT]: money(100) },
      });
      const { id } = row.data;
      await call(admin, 'records.update', {
        typeId: DEAL,
        id,
        expectedVersion: 1,
        values: { [AMOUNT]: money(200) },
      });
      await erase(ws.tenantId, ws.db, admin.userId, DEAL, id, [NAME, AMOUNT]);
      return id;
    };
    emptied = await made();
    marked = await made();
    const target = { tenantId: ws.tenantId, target: 'tenant' };
    expect(await markHistory(target, DEAL, marked, [NAME, AMOUNT])).toBe(3);
  });

  it('answers for a record that was just emptied, and for one whose older rows are marked', async () => {
    const admin = ws.members.admin;
    const [erasure, ...older] = await entriesFor(admin, emptied);
    expect(erasure?.changes).toMatchObject({ [NAME]: NONE, [AMOUNT]: NONE });
    expect(erasure?.erased).toEqual(expect.arrayContaining([NAME, AMOUNT]));
    expect(older.map((e) => [e.version, e.erased])).toEqual([
      [2, undefined],
      [1, undefined],
    ]);

    const all = await entriesFor(admin, marked);
    expect(all.map((e) => e.version)).toEqual([3, 2, 1]);
    // Nothing but an erased field: it is shown.
    expect(all[1]).toMatchObject({ changes: { [AMOUNT]: NONE }, erased: [AMOUNT] });
    expect(all[2]?.changes).toMatchObject({ [NAME]: NONE, [AMOUNT]: NONE });
    expect(all[2]?.changes[STAGE]).toEqual([null, 'lead']);
    expect([...(all[2]?.erased ?? [])].sort()).toEqual([NAME, AMOUNT].sort());
  });

  it('tells a reader who never sees the amount of it in neither member', async () => {
    for (const id of [emptied, marked]) {
      const res = await call<Page>(ws.members.limited, 'records.history', { typeId: DEAL, id });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.data)).not.toContain(AMOUNT);
      // The version that changed only the amount is not there, erased or not.
      expect(res.data.entries.map((e) => e.version)).toEqual([3, 1]);
      expect(res.data.entries[0]?.erased).toContain(NAME);
    }
  });

  it('is an empty value for a client that does not know the member', async () => {
    const entries = await entriesFor(ws.members.admin, marked);
    expect(historyPageSchema.parse({ entries })).toEqual({ entries });
    const older = historyEntrySchema.omit({ erased: true });
    for (const e of entries) {
      const { erased, ...rest } = e;
      expect(older.parse(e)).toEqual(rest);
      for (const f of erased ?? []) expect(older.parse(e).changes[f]).toEqual(NONE);
    }
  });
});

describe('the inbox and a lead that was emptied', () => {
  // An admin's erasure is a member's decision: the field stays empty although the conversation still
  // says the address. An erasure by the system is none: there the address comes back as long as the
  // conversation says it, as a new fact of it, and stays away once it says it no more.
  it.each([
    ['by an admin', newId(), true, false],
    ['by the system', null, false, false],
    ['by the system, the address said again', null, true, true],
  ])(
    'takes no mark for a value, and of its own accord writes nothing erased back: %s',
    async (_name, userId, said, back) => {
      const t = await inboxTenant('inerased');
      const system = { userId: null, staffId: null, requestId: 'test.erase' };
      const map = JSON.parse(
        readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
      ) as LeadMap;
      const binding = await bindLeads(t.db, system, t.schema, map);
      const inbox = await inboxRecords(t.tenantId, { schemaOf: async () => t.schema });
      const { typeId, fields } = binding;
      const field = (key: 'name' | 'address' | 'service' | 'score') => fields[key] as string;
      const lead = await inbox.store.create(typeId, {
        values: { [field('name')]: 'Nora Planted' },
      });
      let hour = 0;
      const assess = (service: string, score: number, address = true) =>
        writeAssessment(
          t.db,
          inbox,
          binding,
          lead.id,
          LeadAssessment.parse({
            facts: [
              ...(address
                ? [
                    {
                      key: 'address',
                      value: '12 Planted Street',
                      confidence: 1,
                      quote: 'their words',
                    },
                  ]
                : []),
              { key: 'service', value: service, confidence: 1, quote: 'their words' },
            ],
            score,
            qualified: true,
            status: 'qualified',
            reasons: ['Everything needed is known.'],
            missing: [],
            disqualifyCode: null,
            area: null,
          }),
          {
            contactFacts: true,
            actor: system,
            // Two hours later each time: an assessment within the hour may not be written.
            now: () => {
              hour += 2;
              return new Date(Date.UTC(2027, 0, 1, hour));
            },
            schemaOf: async () => t.schema,
          },
        );
      expect(await assess('Roof repair', 80)).toMatchObject({ state: 'written' });
      const gone = [field('name'), field('address')];
      await erase(t.tenantId, t.db, userId, typeId, lead.id, gone);
      await markHistory({ tenantId: t.tenantId, target: 'tenant' }, typeId, lead.id, gone);

      expect(await assess('Gutter cleaning', 60, said)).toMatchObject({ state: 'written' });
      const now = await inbox.store.get(typeId, lead.id);
      expect(now?.values).not.toHaveProperty(field('name'));
      expect(now?.values[field('address')]).toBe(back ? '12 Planted Street' : undefined);
      expect(now?.values).toMatchObject({
        [field('service')]: 'Gutter cleaning',
        [field('score')]: 60,
      });
      const [row] = await t.db.read((tx) =>
        tx.query(
          `select to_jsonb(a)::text as row from tenant.inbox_lead_assessments a
          where a.tenant_id = $1::uuid and a.lead_id = $2::uuid`,
          [tx.tenantId, lead.id],
        ),
      );
      // What it wrote itself is forgotten with a member's erasure.
      if (userId) expect(String(row?.row)).not.toContain('Planted');
      expect(String(row?.row)).toContain('Gutter cleaning');
      expect(String(row?.row)).not.toContain('$erased');
    },
  );
});
