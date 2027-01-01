// The set-up of an import whose source has what the CRM template has too: products and the lines of
// invoices (docs/design/part-40-settings.md P4, P7). The record type of the template is used, only what it lacks
// is added, and the way back leaves it as it was. All through the procedures, as a client calls them
// (`setup-client.ts`).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LiveObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan, PlanField } from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { setTemplateSetup } from '../../src/intake/template-setup.ts';
import {
  fills,
  liveOf,
  newOptions,
  type Person,
  planOf,
  table,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import { objectOf } from '../procedures/support.ts';
import {
  crmPlace,
  type Here,
  type OldSystem,
  type PlanView,
  projectWith,
  type Send,
  setUp,
  takeBack,
  type View,
  wireOf,
} from './setup-client.ts';

const json = (path: string) => JSON.parse(readFileSync(join(templatesDir, path), 'utf8'));
beforeAll(() => {
  setTemplateSetup({ [json('crm/template.json').id]: json('crm/intake/setup.json') });
});
afterAll(async () => {
  setTemplateSetup({});
  await closeConnections();
});
const TEST_MS = 60_000;

const PRODUCT = objectOf('record_type', 'product').id;
const INVOICE = objectOf('record_type', 'invoice').id;
const LINE = objectOf('record_type', 'invoice_line').id;
const idIn = (typeId: string) => (key: string) => objectOf('field', key, typeId).id;
const [ofProduct, ofInvoice, ofLine] = [idIn(PRODUCT), idIn(INVOICE), idIn(LINE)];

/** A column that becomes a new field of its name, as an import's own proposal names it. */
const fresh = (
  column: string,
  type: 'text' | 'choice' | 'money',
  transform?: PlanField['transform'],
) =>
  fills(
    column,
    { newField: { key: `x_${column.toLowerCase().replaceAll(' ', '_')}`, type, label: column } },
    transform,
  );
const each = (...cells: string[]) =>
  newOptions(Object.fromEntries(cells.map((cell) => [cell, cell])));
const system = (tables: OldSystem['tables'], plan: IntakePlan): OldSystem => ({
  tables,
  words: { fields: [], pipelines: [] },
  plan,
});

const en = (label: Record<string, string>): string => label.en as string;
/** What is published, without the counts of changes. */
const publishedIn = async (place: Here) =>
  (await liveOf(place))
    .map(({ rev: _, ...object }) => object)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
const bodyIn = (live: readonly Omit<LiveObject, 'rev'>[], id: string) =>
  (live as readonly LiveObject[]).find((o): o is LiveObject<'field'> => o.id === id)?.body;
const optionsIn = (live: readonly Omit<LiveObject, 'rev'>[], id: string) =>
  (bodyIn(live, id)?.options ?? []).map(({ label }) => en(label));

/** A whole round for a project of its own, with the items that were proposed for it. */
async function round(place: Here, who: Person, old: OldSystem) {
  const projectId = await projectWith(place, who, old);
  const { send, trace } = wireOf(place, who);
  let items: View['items'] = [];
  const seen: Send = async (path, input) => {
    const answer = await send(path, input);
    if (path === 'intake.setup.propose') ({ items } = answer.data as View);
    return answer;
  };
  const end = await setUp(seen, projectId, { plan: () => old.plan });
  if (end.state !== 'settled') throw new Error(`the client ended with ${end.state}`);
  return { projectId, send, trace, items, plan: end.plan as PlanView & { plan: IntakePlan } };
}

describe('products, which the template has', () => {
  /** Two of its columns are more than the template has: an option of the unit, and the material. */
  const SHOP = system(
    {
      products: {
        Id: ['p1', 'p2'],
        Name: ['Boiler', 'Gravel'],
        Code: ['B-1', 'G-1'],
        'Unit price': ['1200', '35.5'],
        Unit: ['Piece', 'Pallet'],
        Material: ['Steel', 'Stone'],
      },
    },
    planOf({
      ...table(
        'products',
        { newType: { key: 'x_products', label: 'Products' } },
        fresh('Name', 'text'),
        fresh('Code', 'text'),
        fresh('Unit price', 'money', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }),
        fresh('Unit', 'choice', each('Piece', 'Pallet')),
        fresh('Material', 'text'),
      ),
      sourceId: 'Id',
    }),
  );
  const ofKind = (live: readonly Omit<LiveObject, 'rev'>[], kind: string) =>
    live.filter((o) => o.kind === kind);

  it(
    'existing: the product of the template is used, only what it lacks is added, and only that is taken back',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const before = await publishedIn(place);
      const first = await round(place, owner, SHOP);
      const after = await publishedIn(place);

      // One field more, one option more, and nothing else: no record type, no rule of a role.
      const had = new Set(before.map(({ id }) => id));
      const made = after.filter(({ id }) => !had.has(id));
      expect(made).toMatchObject([
        { kind: 'field', key: 'x_material', body: { typeId: PRODUCT, type: 'text' } },
      ]);
      const unit = ofProduct('unit');
      const others = (live: typeof after) =>
        live.filter(({ id }) => id !== unit && id !== made[0]?.id);
      expect(others(after)).toEqual(others(before));
      expect(ofKind(after, 'role')).toEqual(ofKind(before, 'role'));
      const units = optionsIn(before, unit);
      expect(optionsIn(after, unit)).toHaveLength(units.length + 1);
      expect(optionsIn(after, unit)).toEqual(expect.arrayContaining([...units, 'Pallet']));
      expect({ ...bodyIn(after, unit), options: [] }).toEqual({
        ...bodyIn(before, unit),
        options: [],
      });

      expect(first.plan.needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect(first.plan.issues.filter(({ level }) => level === 'error')).toEqual([]);
      const [planned] = first.plan.plan.objects;
      expect(planned?.target).toEqual({ typeKey: 'product' });
      expect(planned?.fields.map(({ to }) => to)).toEqual(
        ['name', 'code', 'unit_price', 'unit', 'x_material'].map((fieldKey) => ({ fieldKey })),
      );
      const pallet = bodyIn(after, unit)?.options?.find(({ label }) => en(label) === 'Pallet')?.id;
      expect(planned?.fields[3]?.transform).toMatchObject({
        map: { Piece: { optionId: 'C62' }, Pallet: { optionId: pallet } },
      });

      // A record as a load writes it: every field of the plan takes its value.
      const values = {
        [ofProduct('name')]: 'Gravel',
        [ofProduct('code')]: 'G-1',
        [ofProduct('unit_price')]: { amount: 3550, currency: 'EUR' },
        [unit]: 'C62',
        [made[0]?.id as string]: 'Stone',
      };
      const { id } = await validCall<{ id: string }>(place, owner, 'records.create', {
        typeId: PRODUCT,
        values,
      });
      const read = () =>
        validCall<{ values: object }>(place, owner, 'records.get', { typeId: PRODUCT, id });
      expect((await read()).values).toMatchObject(values);

      const second = await round(place, owner, SHOP);
      expect(second.items.map(({ choice }) => choice)).toEqual(Array(6).fill('map'));
      expect(second.trace.filter((path) => path.startsWith('builder.'))).toEqual([]);
      expect(second.plan.plan).toEqual(first.plan.plan);
      expect(await publishedIn(place)).toEqual(after);

      expect(await takeBack(first.send, first.projectId)).toEqual({ state: 'back' });
      expect(await publishedIn(place)).toEqual(before);
      const { [made[0]?.id as string]: _, ...left } = values;
      expect((await read()).values).toMatchObject(left);
    },
    TEST_MS,
  );

  it(
    'existing: somebody who may write products, but not change the workspace, needs nobody when nothing is missing',
    async () => {
      const place = await crmPlace({ owner: objectOf('role', 'finance').id });
      const before = await publishedIn(place);
      const [all] = SHOP.plan.objects;
      const plan = planOf({
        ...(all as IntakePlan['objects'][number]),
        fields: (all?.fields ?? []).slice(0, 3),
      });
      const {
        send,
        projectId,
        trace,
        plan: settled,
      } = await round(place, place.people.owner, {
        ...SHOP,
        plan,
      });
      expect(trace.filter((path) => path.startsWith('builder.'))).toEqual([]);
      expect(settled.plan.objects[0]?.target).toEqual({ typeKey: 'product' });
      expect(settled.needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect(await takeBack(send, projectId)).toEqual({ state: 'back' });
      expect(await publishedIn(place)).toEqual(before);
    },
    TEST_MS,
  );
});

// The unit and the supply of a line stand in columns whose table takes the values of the template alone.
describe('invoice lines, whose table takes no other unit', () => {
  const LINES = { lines: { Description: ['Gravel'], Unit: ['Pallet'] } };
  const lineOf = (place: Here, invoice: string, more: object) =>
    validCall<{ id: string }>(place, place.people.owner, 'records.create', {
      typeId: LINE,
      values: {
        [ofLine('invoice')]: invoice,
        [ofLine('description')]: 'Gravel',
        [ofLine('quantity')]: 2,
        [ofLine('unit_price')]: { amount: 3550, currency: 'EUR' },
        ...more,
      },
    });
  /** A draft of an invoice. */
  async function invoiceIn(place: Here): Promise<string> {
    const { owner } = place.people;
    const entity = await validCall<{ id: string }>(place, owner, 'money.entities.create', {
      code: 'SE1',
      name: 'Nordic AB',
      baseCurrency: 'EUR',
      country: 'SE',
    });
    const made = await validCall<{ id: string }>(place, owner, 'records.create', {
      typeId: INVOICE,
      values: { [ofInvoice('legal_entity')]: entity.id },
    });
    return made.id;
  }

  it(
    'existing: a unit the table does not take gets a field of its own, whose values are written',
    async () => {
      const place = await crmPlace();
      const before = await publishedIn(place);
      const plan = planOf(
        table(
          'lines',
          { newType: { key: 'x_lines', label: 'Invoice lines' } },
          fresh('Description', 'text'),
          fresh('Unit', 'choice', each('Pallet', 'Hour')),
        ),
      );
      const { items, plan: settled } = await round(place, place.people.owner, system(LINES, plan));
      const after = await publishedIn(place);
      expect(bodyIn(after, ofLine('unit'))).toEqual(bodyIn(before, ofLine('unit')));
      const own = items.find(({ kind, label }) => kind === 'field' && label === 'Unit');
      expect(own).toMatchObject({ choice: 'create', notes: ['too_many_options'] });
      expect(settled.plan.objects[0]?.fields[1]?.to).toEqual({ fieldKey: 'x_unit' });
      expect(settled.needs).toEqual({ types: 0, fields: 0, options: 0 });

      const unit = own?.objectId as string;
      const pallet = bodyIn(after, unit)?.options?.find(({ label }) => en(label) === 'Pallet')?.id;
      const { id } = await lineOf(place, await invoiceIn(place), { [unit]: pallet });
      const read = await validCall(place, place.people.owner, 'records.get', { typeId: LINE, id });
      expect(read).toMatchObject({ values: { [unit]: pallet } });
    },
    TEST_MS,
  );

  it(
    'existing: units it has are used, also when a person names the field; one it lacks is left out and said so',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const before = await publishedIn(place);
      const lines = (...fields: PlanField[]) =>
        system(LINES, planOf(table('lines', { typeKey: 'invoice_line' }, ...fields)));
      const known = await round(place, owner, lines(fresh('Unit', 'choice', each('Hour', 'Day'))));
      expect(known.plan.plan.objects[0]?.fields[0]).toMatchObject({
        to: { fieldKey: 'unit' },
        transform: { map: { Hour: { optionId: 'HUR' }, Day: { optionId: 'DAY' } } },
      });

      const named = lines(fills('Unit', { fieldKey: 'unit' }, each('Pallet')));
      const { items, plan } = await round(place, owner, named);
      expect(items).toMatchObject([
        { kind: 'options', objectId: ofLine('unit'), choice: 'leave', notes: ['too_many_options'] },
      ]);
      expect(plan.needs).toEqual({ types: 0, fields: 0, options: 1 });
      expect(await publishedIn(place)).toEqual(before);
    },
    TEST_MS,
  );
});
