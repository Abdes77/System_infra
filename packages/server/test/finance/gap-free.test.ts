// The rule `gap_free` of `money.numbering.setNext` (step T15DS12; docs/design/part-15.md D8): the
// counter of numbers taken at the posting is raised freely while no document stands in its scope;
// later only past numbers that are printed on a document already. So an admin opens no gap in a
// series, and a company whose posting is refused with `number_taken` is always helped by a raise.
//
// The cases call `raiseCounter` on a tenant of their own with the published schema they name, so a
// pattern is changed by handing over another schema; the last one goes through the request path.
import type { ConfigObject } from '@erp/config';
import {
  type Change,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import type { SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  actor,
  autoNumberOf,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  invoiceSchema,
  type Numbering,
  numberAt,
  postNumbered,
  scopesOf,
  typeByKey,
  untilBlockedBy,
} from '../../../records/test/documents/support.ts';
import {
  COUNTER_NEXT_MAX,
  type NumberingContext,
  raiseCounter,
} from '../../src/money/numbering.ts';
import { testApp } from '../../src/testing.ts';
import { addEntity, inTenant, may } from '../money/numbering-support.ts';
import { INVOICE_TEMPLATE_ID, invoiceWorkspace } from './invoice-template.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/**
 * What the mock below reads and tells: a step to run in the open change of the next raise, the
 * statements of the last raise, and the backend of the last system change (a posting).
 */
const probe = vi.hoisted(() => ({
  hold: null as null | ((pid: number) => Promise<void>),
  statements: [] as string[],
  pid: 0,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) => {
      const backendOf = async (tx: TenantWriteTx) => {
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        return Number(row?.pid);
      };
      if (change.action === 'test.system') {
        const apply = async (tx: TenantWriteTx) => {
          probe.pid = await backendOf(tx);
          return change.apply(tx);
        };
        return real.commitChange(db, { ...change, apply });
      }
      if (change.action !== 'money.counter.raise') return real.commitChange(db, change);
      const held = probe.hold;
      probe.hold = null;
      probe.statements = [];
      return real.commitChange(db, {
        ...change,
        apply: async (tx: TenantWriteTx) => {
          const seen = new Proxy(tx, {
            get: (target, key) => {
              const value = Reflect.get(target, key, target);
              if (key !== 'query') return typeof value === 'function' ? value.bind(target) : value;
              return (text: string, params?: unknown[]) => {
                probe.statements.push(text);
                return target.query(text, params);
              };
            },
          });
          const result = await change.apply(seen);
          await held?.(await backendOf(tx));
          return result;
        },
      });
    },
  };
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  probe.hold = null;
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

// ---------- the patterns ----------

/** `pattern` counted per company, dated by the day of issue. */
const perCompany = (pattern: string): Numbering => ({
  at: 'post',
  pattern,
  date: 'issue_date',
  per: 'legal_entity',
});
const tenantWide = (pattern: string): Numbering => ({ at: 'post', pattern, date: 'issue_date' });
const FISCAL = perCompany('INV-{FY}-{seq:6}');
const PLAIN = perCompany('INV-{seq:6}');

const world = (numbering: Numbering) => documentWorld(tenants, numberAt(numbering));
/** The schema of `w` after a publish that numbers the invoices as `numbering` says. */
function published(w: DocumentWorld, numbering: Numbering): SchemaView {
  const schema = structuredClone(w.schema);
  numberAt(numbering)(schema);
  return schema;
}
/** A company whose fiscal year begins in `month`. */
const newCompany = (w: DocumentWorld, month = 1) =>
  addEntity(w.tenant, `C${newId().slice(-6).toUpperCase()}`, { month });

// ---------- the calls ----------

const numberId = fieldOf(typeByKey(invoiceSchema(), 'invoice'), 'number').id;

/** What an admin's raise answers: `ok`, or the codes of its issues with their paths. */
async function raise(
  w: DocumentWorld,
  scope: string,
  next: number,
  { schema = w.schema, fieldId = numberId }: { schema?: SchemaView; fieldId?: string } = {},
): Promise<string> {
  const ctx = {
    db: w.db,
    actor,
    tenant: { id: w.tenant.tenantId, name: 'T' },
    limits: {},
    schema,
    policy: systemPolicy(),
    store: w.store,
  } as unknown as NumberingContext;
  return raiseCounter(ctx, { fieldId, scope, next }).then(
    () => 'ok',
    (error: unknown) => {
      if (!(error instanceof ValidationError)) throw error;
      return error.issues.map((i) => `${i.path} ${i.code}`).join();
    },
  );
}
const GAP = 'next gap_free';

/** Posts a new draft with `values`; answers its number, or the code of the refusal. */
async function post(
  w: DocumentWorld,
  values: Record<string, unknown> = {},
  schema: SchemaView = w.schema,
): Promise<string> {
  const id = await w.draft(values);
  return postNumbered(w, id, { schema }).catch((error: unknown) => {
    if (!(error instanceof ValidationError)) throw error;
    return error.issues.map((i) => i.code).join();
  });
}

/** Posted documents with these numbers, put in as the migrator, whom the guards let pass. */
const plant = (w: DocumentWorld, numbers: string[], typeId: string = w.invoice.id) =>
  inTenant(
    w.tenant,
    `insert into tenant.rt_invoice
         (tenant_id, id, type_id, legal_entity_id, issue_date, status, number, posted_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, '2026-03-15', 'posted', n, now()
         from jsonb_array_elements_text($4::jsonb) n`,
    [w.tenant.tenantId, typeId, w.entity, JSON.stringify(numbers)],
  );
const numbers = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `INV-${String(from + i).padStart(6, '0')}`);

const raisesOf = async (w: DocumentWorld): Promise<number> => {
  const rows = await inTenant(
    w.tenant,
    `select 1 from tenant.audit_log where action = 'money.counter.raise'
     union all select 1 from tenant.audit_log_v2 where action = 'money.counter.raise'`,
  );
  return rows.length;
};

// ---------- the cases ----------

describe('gap free: a series that has started', () => {
  it('gap free: raised and raised again before the first posting, refused after it', async () => {
    const w = await world(FISCAL);
    const scope = `FY2026|${w.entity}`;
    // Drafts are no documents of the series.
    await w.draft();
    expect(await raise(w, scope, 501)).toBe('ok');
    expect(await raise(w, scope, 601)).toBe('ok');
    expect(await post(w)).toBe('INV-2026-000601');
    for (const next of [603, 700, COUNTER_NEXT_MAX]) {
      expect(await raise(w, scope, next), String(next)).toBe(GAP);
    }
    expect(await raise(w, scope, 602)).toBe('next not_higher');
    // Nothing of a refused raise is left, and the series goes on without a gap.
    expect(await scopesOf(w)).toEqual({ [scope]: 602 });
    expect(await raisesOf(w)).toBe(2);
    expect(await post(w)).toBe('INV-2026-000602');
  });

  it('gap free: another company, another year and another tenant are still raised', async () => {
    const w = await world(FISCAL);
    const other = await newCompany(w);
    const neighbour = await world(FISCAL);
    expect(await post(w)).toBe('INV-2026-000001');
    expect(await raise(w, `FY2026|${w.entity}`, 50)).toBe(GAP);
    expect(await raise(w, `FY2027|${w.entity}`, 50)).toBe('ok');
    expect(await raise(w, `FY2025|${w.entity}`, 50)).toBe('ok');
    expect(await raise(w, `FY2026|${other}`, 50)).toBe('ok');
    expect(await raise(neighbour, `FY2026|${neighbour.entity}`, 50)).toBe('ok');
    expect(await post(w, { legal_entity: other })).toBe('INV-2026-000050');
    expect(await post(w, { issue_date: '2027-01-01' })).toBe('INV-2027-000050');
  });

  it.each([
    [
      'a fiscal year from April, its first day',
      FISCAL,
      '2026-04-01',
      'FY2027',
      ['FY2026', 'FY2028'],
    ],
    [
      'a fiscal year from April, its last day',
      FISCAL,
      '2027-03-31',
      'FY2027',
      ['FY2026', 'FY2028'],
    ],
    ['a year, its last day', perCompany('{YYYY}/{seq}'), '2026-12-31', '2026', ['2025', '2027']],
    ['a year, its first day', perCompany('{YY}/{seq}'), '2026-01-01', '2026', ['2025', '2027']],
    [
      'a month, the last day of a leap February',
      perCompany('{YYYY}{MM}-{seq}'),
      '2028-02-29',
      '2028-02',
      ['2028-01', '2028-03'],
    ],
    [
      'a month, the last day of the year',
      perCompany('{YYYY}{MM}-{seq}'),
      '2026-12-31',
      '2026-12',
      ['2026-11', '2027-01'],
    ],
  ])('gap free: the edge of %s', async (_name, numbering, day, period, beside) => {
    const w = await world(numbering);
    const company = await newCompany(w, 4);
    await post(w, { legal_entity: company, issue_date: day });
    // The posting counted in the period the raise is judged by.
    expect(await scopesOf(w)).toEqual({ [`${period}|${company}`]: 2 });
    expect(await raise(w, `${period}|${company}`, 9)).toBe(GAP);
    for (const free of beside) expect(await raise(w, `${free}|${company}`, 9), free).toBe('ok');
  });

  it('gap free: a reversed document counts like a posted one', async () => {
    const w = await world(FISCAL);
    await post(w);
    await inTenant(w.tenant, `update tenant.rt_invoice set status = 'reversed'`);
    expect(await raise(w, `FY2026|${w.entity}`, 9)).toBe(GAP);
  });

  it('gap free: a number taken at the create is raised as before, with no statement more', async () => {
    const own = newId();
    const w = await documentWorld(tenants, (schema) => {
      numberAt(FISCAL)(schema);
      typeByKey(schema, 'company').fields.push({
        id: own,
        key: 'no',
        type: 'text',
        autoNumber: { prefix: 'C' },
      });
    });
    await post(w, { customer: await w.newCompany() });
    expect(await raise(w, '', 90, { fieldId: own })).toBe('ok');
    // The insert that met the row, its lock and its update.
    expect(probe.statements).toHaveLength(3);
    const row = await w.store.get(w.company.id, await w.newCompany());
    expect(row?.values[own]).toBe('C00090');
  });
});

describe('gap free: a raise beside an open change', () => {
  /** A posting held open after it took its number; `commit` or `fail` ends it. */
  async function openPosting(w: DocumentWorld) {
    const id = await w.draft();
    let end: (error?: Error) => void = () => {};
    const gate = new Promise<void>((resolve, reject) => {
      end = (error) => (error ? reject(error) : resolve());
    });
    let taken: (value: string) => void = () => {};
    const number = new Promise<string>((resolve) => {
      taken = resolve;
    });
    const done = postNumbered(w, id, {
      before: (value) => {
        taken(value);
        return gate;
      },
    }).catch((error: Error) => error.message);
    await number;
    return { pid: probe.pid, end, done };
  }

  it('gap free: a raise waits for a posting under way and sees its document', async () => {
    const w = await world(FISCAL);
    const posting = await openPosting(w);
    const raised = raise(w, `FY2026|${w.entity}`, 40);
    await untilBlockedBy(w, posting.pid);
    posting.end();
    expect(await posting.done).toBe('INV-2026-000001');
    expect(await raised).toBe(GAP);
    expect(await scopesOf(w)).toEqual({ [`FY2026|${w.entity}`]: 2 });
  });

  it('gap free: a raise that waited for a posting that fails is free', async () => {
    const w = await world(FISCAL);
    const posting = await openPosting(w);
    const raised = raise(w, `FY2026|${w.entity}`, 40);
    await untilBlockedBy(w, posting.pid);
    posting.end(new Error('refused'));
    expect(await posting.done).toBe('refused');
    expect(await raised).toBe('ok');
    expect(await post(w)).toBe('INV-2026-000040');
  });

  it('gap free: a posting that waited for a raise takes the raised number', async () => {
    const w = await world(FISCAL);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pid = new Promise<number>((resolve) => {
      probe.hold = async (backend) => {
        resolve(backend);
        await gate;
      };
    });
    const raised = raise(w, `FY2026|${w.entity}`, 40);
    const holder = await pid;
    const posted = post(w);
    await untilBlockedBy(w, holder);
    release();
    expect(await raised).toBe('ok');
    expect(await posted).toBe('INV-2026-000040');
    expect(await raise(w, `FY2026|${w.entity}`, 42)).toBe(GAP);
  });
});

describe('gap free: a changed pattern', () => {
  it('gap free: a counter whose numbers exist is raised past them, and no further', async () => {
    const w = await world(PLAIN);
    for (const n of [1, 2, 3]) expect(await post(w)).toBe(`INV-00000${n}`);
    // The same text without the company: a new counter that begins at 1 again.
    const schema = published(w, tenantWide('INV-{seq:6}'));
    expect(await post(w, {}, schema)).toBe('number_taken');
    expect(await raise(w, '|', 5, { schema })).toBe(GAP);
    // A raise that was too small helps no posting, and another one is still allowed.
    expect(await raise(w, '|', 2, { schema })).toBe('ok');
    expect(await post(w, {}, schema)).toBe('number_taken');
    expect(await raise(w, '|', 4, { schema })).toBe('ok');
    expect(await post(w, {}, schema)).toBe('INV-000004');
    expect(await raise(w, '|', 6, { schema })).toBe(GAP);
  });

  it('gap free: the numbers of another company are none of this one', async () => {
    const w = await world(PLAIN);
    const other = await newCompany(w);
    for (const _ of [1, 2, 3]) await post(w, { legal_entity: other });
    expect(await post(w)).toBe('INV-000001');
    expect(await raise(w, `|${w.entity}`, 4)).toBe(GAP);
    expect(await post(w)).toBe('INV-000002');
  });

  it('gap free: another text opens no gap in the series it is changed back to', async () => {
    const w = await world(PLAIN);
    expect(await post(w)).toBe('INV-000001');
    const schema = published(w, perCompany('RE-{seq:6}'));
    expect(await raise(w, `|${w.entity}`, 100, { schema })).toBe(GAP);
    expect(await post(w, {}, schema)).toBe('RE-000002');
    expect(await raise(w, `|${w.entity}`, 100)).toBe(GAP);
    expect(await post(w)).toBe('INV-000003');
  });

  it('gap free: the counter of no company is not free under a pattern that counts per company', async () => {
    const wide = tenantWide('INV-{seq:6}');
    const w = await world(wide);
    expect(await post(w)).toBe('INV-000001');
    // No posting uses this counter now; it is the one of the pattern the tenant can go back to.
    expect(await raise(w, '|', 100, { schema: published(w, PLAIN) })).toBe(GAP);
    expect(await post(w)).toBe('INV-000002');
  });

  it('gap free: a month without its year prints the numbers of last year again', async () => {
    const w = await world(perCompany('INV-{MM}-{seq}'));
    const [last, next] = [{ issue_date: '2026-03-15' }, { issue_date: '2027-03-15' }];
    expect(await post(w, last)).toBe('INV-03-00001');
    expect(await post(w, next)).toBe('number_taken');
    expect(await raise(w, `2027-03|${w.entity}`, 2)).toBe('ok');
    expect(await post(w, next)).toBe('INV-03-00002');
    // The same once the month has a document of its own, on both sides.
    expect(await post(w, last)).toBe('number_taken');
    expect(await raise(w, `2026-03|${w.entity}`, 4)).toBe(GAP);
    expect(await raise(w, `2026-03|${w.entity}`, 3)).toBe('ok');
    expect(await post(w, last)).toBe('INV-03-00003');
    expect(await post(w, next)).toBe('number_taken');
    expect(await raise(w, `2027-03|${w.entity}`, 4)).toBe('ok');
    expect(await post(w, next)).toBe('INV-03-00004');
  });

  it('gap free: a number without a pattern is judged by every document of the tenant', async () => {
    const w = await world(perCompany('F{seq:4}'));
    expect(await post(w)).toBe('F0001');
    const schema = published(w, { at: 'post', prefix: 'F', digits: 4 });
    expect(await raise(w, '', 3, { schema })).toBe(GAP);
    expect(await post(w, {}, schema)).toBe('number_taken');
    expect(await raise(w, '', 2, { schema })).toBe('ok');
    expect(await post(w, {}, schema)).toBe('F0002');
  });

  it('gap free: many numbers are looked for in slices, up to the first that is missing', async () => {
    const w = await world(tenantWide('INV-{seq:6}'));
    await plant(w, [...numbers(1, 2_100), ...numbers(2_102, 2_200)]);
    expect(await raise(w, '|', 2_103)).toBe(GAP);
    const lookups = () => probe.statements.filter((s) => s.includes('count(distinct')).length;
    expect(lookups()).toBe(3);
    expect(await raise(w, '|', 2_101)).toBe('ok');
    expect(lookups()).toBe(3);
    expect(await raise(w, '|', COUNTER_NEXT_MAX)).toBe(GAP);
    expect(lookups()).toBe(1);
    expect(await post(w)).toBe('INV-002101');
  });

  it('gap free: a number on a document of an earlier type of the table is taken too', async () => {
    const w = await world(PLAIN);
    await plant(w, ['INV-000002'], newId());
    expect(await post(w)).toBe('INV-000001');
    expect(await post(w)).toBe('number_taken');
    expect(await raise(w, `|${w.entity}`, 4)).toBe(GAP);
    expect(await raise(w, `|${w.entity}`, 3)).toBe('ok');
    expect(await post(w)).toBe('INV-000003');
  });

  it('gap free: a document of an earlier type of the table does not start this series', async () => {
    const w = await world(PLAIN);
    await plant(w, ['OLD-1'], newId());
    expect(await raise(w, `|${w.entity}`, 50)).toBe('ok');
    expect(await post(w)).toBe('INV-000050');
  });

  it('gap free: one number on the documents of two companies counts once', async () => {
    const w = await world(PLAIN);
    expect(await post(w)).toBe('INV-000001');
    expect(await post(w, { legal_entity: await newCompany(w) })).toBe('INV-000001');
    const schema = published(w, tenantWide('INV-{seq:6}'));
    // Two documents, but the second number is on neither of them.
    expect(await raise(w, '|', 3, { schema })).toBe(GAP);
    expect(await raise(w, '|', 2, { schema })).toBe('ok');
    expect(await post(w, {}, schema)).toBe('INV-000002');
  });
});

describe('gap free: through the request path', () => {
  it('gap free: an admin is answered VALIDATION at next', async () => {
    const schema = invoiceSchema();
    const invoice = typeByKey(schema, 'invoice');
    const ws = await invoiceWorkspace({
      roles: { admin: { customize: true, rules: { [invoice.id]: may } } },
      features: ['money.numbering'],
      objects: [
        {
          id: numberId,
          kind: 'field',
          key: 'number',
          rev: 1,
          base: { layer: INVOICE_TEMPLATE_ID, rev: 1 },
          patch: { set: { '/autoNumber': autoNumberOf(invoice, FISCAL) } },
        } as unknown as ConfigObject,
      ],
    });
    tenants.push({ tenantId: ws.tenantId } as TestTenant);
    const entity = await addEntity(ws, 'ACME');
    const as = testApp().as(ws.members.admin.session, ws.host);
    const set = (next: number) =>
      as.call('money.numbering.setNext', { fieldId: numberId, scope: `FY2026|${entity}`, next });

    expect((await set(501)).status).toBe(200);
    const made = await as.call('records.create', {
      typeId: invoice.id,
      values: byId(invoice, { legal_entity: entity, issue_date: '2026-03-15' }),
    });
    expect(made.status).toBe(200);
    const world = { db: ws.db, schema, invoice } as unknown as DocumentWorld;
    numberAt(FISCAL)(schema);
    expect(await postNumbered(world, (made.data as { id: string }).id)).toBe('INV-2026-000501');
    const refused = await set(503);
    expect(refused.status).toBe(422);
    expect(refused.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'next', code: 'gap_free' }] },
    });
  });
});
