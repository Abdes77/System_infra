// `checkWrite` and `setRecordOwner` on the tables of documents (merge of main into track T15D;
// docs/design/part-15.md D4, D5; records.md §6.8, §6.9, §6.17): the dry run refuses a write of a
// document, a line or a system row for what the store refuses it for, and the owner of a document
// that is not a draft stays. Every refusal is compared with the store's own answer to the write.
import { ForbiddenError, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  checkWrite,
  createRecordStore,
  type DryWrite,
  type RecordTypeDef,
  setRecordOwner,
  type TypePolicy,
} from '../../src/index.ts';
import { isSystemField } from '../../src/model/index.ts';
import {
  actor,
  BY_FISCAL_YEAR,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  numberAt,
  typeByKey,
} from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
  readonly: [],
  ...over,
});
/** A person's policy: everything, but `types` as given. */
const person = (types: Record<string, Partial<TypePolicy>> = {}): AccessPolicy => ({
  types: Object.fromEntries(Object.entries(types).map(([id, over]) => [id, rule(over)])),
  all: rule(),
});
const depsOf = (w: DocumentWorld, policy: AccessPolicy) => ({
  db: w.db,
  schema: w.schema,
  policy,
  actor,
});

/** What a promise rejects with: the class and the issues; `ok` when it does not. */
async function answerOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof ValidationError ? e.issues : (e as Error).name;
  }
}
/** The answer of the dry run, then the store's own to the same write, which may write. */
async function both(w: DocumentWorld, write: DryWrite, policy = person()) {
  const deps = depsOf(w, policy);
  const dry = await answerOf(checkWrite(deps, write));
  const store = createRecordStore(deps);
  const real = await answerOf(
    write.action === 'create'
      ? store.create(write.typeId, { values: write.values })
      : store.update(write.typeId, write.id, { expectedVersion: 1, values: write.values }),
  );
  return { dry, real };
}
const same = (answer: unknown) => ({ dry: answer, real: answer });
const id = (type: RecordTypeDef, key: string) => fieldOf(type, key).id;
const lineValues = (w: DocumentWorld, invoice?: string | null) =>
  byId(w.line, {
    description: 'Work',
    quantity: 1,
    unit_price: { amount: 100, currency: 'EUR' },
    ...(invoice === undefined ? {} : { invoice }),
  });

describe('checkWrite on documents', () => {
  it('passes what the store writes: a new draft, a change of one, its line', async () => {
    const w = await documentWorld(tenants);
    const invoice = { legal_entity: w.entity, issue_date: '2026-03-15' };
    expect(
      await both(w, {
        action: 'create',
        typeId: w.invoice.id,
        values: byId(w.invoice, invoice),
      }),
    ).toEqual(same('ok'));
    const [draft, other] = [await w.draft(), await w.draft()];
    const line = await w.addLine(draft);
    const typeId = w.line.id;
    expect(await both(w, { action: 'create', typeId, values: lineValues(w, draft) })).toEqual(
      same('ok'),
    );
    const values = byId(w.line, { invoice: other, description: 'Moved' });
    expect(await both(w, { action: 'update', typeId, id: line, values })).toEqual(same('ok'));
    const date = byId(w.invoice, { issue_date: '2026-03-16' });
    expect(
      await both(w, { action: 'update', typeId: w.invoice.id, id: draft, values: date }),
    ).toEqual(same('ok'));
  });

  it('refuses a posted document and its lines, and a line put into one', async () => {
    const w = await documentWorld(tenants);
    const [posted, draft] = [await w.draft(), await w.draft()];
    const fixed = await w.addLine(posted);
    const free = await w.addLine(draft);
    await w.post(posted);
    const typeId = w.line.id;
    const refused = (path: string) => same([{ path, code: 'document_posted' }]);

    const date = byId(w.invoice, { issue_date: '2026-03-16' });
    expect(
      await both(w, { action: 'update', typeId: w.invoice.id, id: posted, values: date }),
    ).toEqual(refused(id(w.invoice, 'issue_date')));
    const text = byId(w.line, { description: 'Other' });
    expect(await both(w, { action: 'update', typeId, id: fixed, values: text })).toEqual(
      refused(id(w.line, 'description')),
    );
    for (const [line, to] of [
      [fixed, draft],
      [free, posted],
    ] as const) {
      const values = byId(w.line, { invoice: to });
      expect(await both(w, { action: 'update', typeId, id: line, values })).toEqual(
        refused(id(w.line, 'invoice')),
      );
    }
    expect(await both(w, { action: 'create', typeId, values: lineValues(w, posted) })).toEqual(
      refused(id(w.line, 'description')),
    );
  });

  it('names the state of a fixed document before any fault of the values sent', async () => {
    const w = await documentWorld(tenants);
    const posted = await w.draft();
    const line = await w.addLine(posted);
    await w.post(posted);
    const [wrong, text] = [id(w.invoice, 'issue_date'), id(w.line, 'description')];
    for (const [typeId, row, values, path] of [
      [w.invoice.id, posted, { [wrong]: 'no date' }, wrong],
      [w.line.id, line, { [text]: 7 }, text],
      [w.invoice.id, posted, {}, 'id'],
      [w.line.id, line, null, 'id'],
      [w.invoice.id, posted, 'x', 'id'],
    ] as const) {
      expect(
        await both(w, { action: 'update', typeId, id: row, values: values as never }),
        JSON.stringify(values),
      ).toEqual(same([{ path, code: 'document_posted' }]));
    }
  });

  it('refuses a line taken out of its document, also where the type does not require one', async () => {
    const w = await documentWorld(tenants, (schema) => {
      delete fieldOf(typeByKey(schema, 'invoice_line'), 'invoice').required;
    });
    const line = await w.addLine(await w.draft());
    const [typeId, path] = [w.line.id, id(w.line, 'invoice')];
    const refused = same([{ path, code: 'document_parent' }]);
    const values = byId(w.line, { invoice: null });
    expect(await both(w, { action: 'update', typeId, id: line, values })).toEqual(refused);
    expect(await both(w, { action: 'create', typeId, values: lineValues(w) })).toEqual(refused);
  });

  it('asks nothing of the number a document gets when it is posted', async () => {
    const w = await documentWorld(tenants, numberAt(BY_FISCAL_YEAR));
    // No fiscal year is known at the edge of the calendar: a number taken now would be refused.
    const values = byId(w.invoice, { legal_entity: w.entity, issue_date: '0001-05-05' });
    expect(await both(w, { action: 'create', typeId: w.invoice.id, values })).toEqual(same('ok'));
  });

  it('refuses a line without a document its writer can read, whatever the state of it', async () => {
    const w = await documentWorld(tenants);
    const [draft, unseen] = [await w.draft(), await w.draft()];
    const line = await w.addLine(draft);
    const other = await w.addLine(unseen);
    await w.post(unseen);
    const typeId = w.line.id;
    const field = id(w.line, 'invoice');
    const own = { op: 'eq', left: { field: 'id' }, right: { value: draft } } as const;
    const policy = person({
      [w.invoice.id]: { read: { allow: true, when: { v: 1, root: own } } },
    });
    const refused = same([{ path: field, code: 'document_parent' }]);
    for (const to of [newId(), unseen]) {
      expect(
        await both(w, { action: 'create', typeId, values: lineValues(w, to) }, policy),
      ).toEqual(refused);
      const values = byId(w.line, { invoice: to });
      expect(await both(w, { action: 'update', typeId, id: line, values }, policy)).toEqual(
        refused,
      );
    }
    // The document of a line hidden too: the path tells nothing of the field, and no line is made.
    const blind: AccessPolicy = {
      ...policy,
      types: { ...policy.types, [typeId]: rule({ hidden: [field] }) },
    };
    const text = byId(w.line, { description: 'Other' });
    expect(await both(w, { action: 'update', typeId, id: other, values: text }, blind)).toEqual(
      same([{ path: '', code: 'document_parent' }]),
    );
    expect(await both(w, { action: 'create', typeId, values: lineValues(w) }, blind)).toEqual(
      same('ForbiddenError'),
    );
  });

  it('refuses rows only the system makes, and a sent system value as one nobody may set', async () => {
    const w = await documentWorld(tenants);
    expect(await both(w, { action: 'create', typeId: w.tax.id, values: {} })).toEqual(
      same('ForbiddenError'),
    );
    expect(await both(w, { action: 'update', typeId: w.tax.id, id: newId(), values: {} })).toEqual(
      same('ForbiddenError'),
    );
    const status = w.invoice.fields.find((f) => isSystemField(w.invoice, f) && f.key === 'status');
    if (!status) throw new Error('the status is a system field of the invoice');
    const values = { [status.id]: status.options?.at(-1)?.id } as never;
    const write: DryWrite = {
      action: 'update',
      typeId: w.invoice.id,
      id: await w.draft(),
      values,
    };
    // The store leaves it out; the dry run says so, as for every value the store would drop.
    expect(await both(w, write)).toEqual({
      dry: [{ path: status.id, code: 'read_only_field' }],
      real: 'ok',
    });
  });
});

describe('setRecordOwner on documents', () => {
  const give = (w: DocumentWorld, type: RecordTypeDef, row: string) =>
    setRecordOwner(depsOf(w, person()), type.id, row, { expectedVersion: 1, ownerId: newId() });

  it('hands over a draft and its line', async () => {
    const w = await documentWorld(tenants);
    const draft = await w.draft();
    const line = await w.addLine(draft);
    expect((await give(w, w.invoice, draft)).version).toBe(2);
    expect((await give(w, w.line, line)).version).toBe(2);
  });

  it('refuses a posted document, its line and a system row, and writes nothing', async () => {
    const w = await documentWorld(tenants);
    const posted = await w.draft();
    const line = await w.addLine(posted);
    await w.post(posted);
    for (const [type, row] of [
      [w.invoice, posted],
      [w.line, line],
    ] as const) {
      const before = await w.everything(type, row);
      expect(await answerOf(give(w, type, row))).toEqual([{ path: 'id', code: 'document_posted' }]);
      expect(await w.everything(type, row)).toEqual(before);
    }
    await expect(give(w, w.tax, newId())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('asks for the rights first, then for the state, then for the input', async () => {
    const w = await documentWorld(tenants);
    const posted = await w.draft();
    const line = await w.addLine(posted);
    await w.post(posted);
    const wrong = { expectedVersion: 0, ownerId: 'x' };
    const deps = depsOf(w, person());
    for (const [type, row] of [
      [w.invoice, posted],
      [w.line, line],
    ] as const) {
      // Not the owner: nothing is told of the state.
      const other = { ...deps, actor: { ...actor, userId: newId() } };
      expect(await answerOf(setRecordOwner(other, type.id, row, wrong))).toBe('ForbiddenError');
      // The state is told of the stored version alone, and then before the input is judged.
      const right = { ...wrong, expectedVersion: 1 };
      expect(await answerOf(setRecordOwner(deps, type.id, row, right))).toEqual([
        { path: 'id', code: 'document_posted' },
      ]);
      expect(await answerOf(setRecordOwner(deps, type.id, row, wrong))).toEqual([
        { path: 'expectedVersion', code: 'out_of_range' },
        { path: 'ownerId', code: 'invalid_id' },
      ]);
    }
    // Nor to the owner of a line whose document they cannot read.
    const blind = depsOf(w, person({ [w.invoice.id]: { read: { allow: false } } }));
    expect(await answerOf(setRecordOwner(blind, w.line.id, line, wrong))).toEqual([
      { path: id(w.line, 'invoice'), code: 'document_parent' },
    ]);
  });
});
