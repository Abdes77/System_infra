// The one place that fills the input of `computeInvoice` (design part 15, D11, D13 and D16;
// Q15.63), for the draft's figures, the job and the posting. The rows of the document itself are
// given: whoever calls has read them, with the rights the call needs. This file reads what stands
// beside them: the tax rules of the entity, the customer and the products (as `reader`), and the
// check of the buyer's VAT number. It takes connections of its own, and with `posting` it may wait
// for VIES: call it before a `commitChange`, never inside one. Server only.
import { isDeepStrictEqual } from 'node:util';
import { ValidationError } from '@erp/db';
import { localDay } from '@erp/money';
import {
  type AccessPolicy,
  type FieldValue,
  GET_MANY_IDS_MAX,
  type Money,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { getEntity, type LegalEntity } from '@erp/records/entities';
import { effectivePolicy } from '@erp/records/model';
import { normalizeVatNumber } from '@erp/tax';
import type { VatDeps } from '../finance/vat.ts';
import { type MoneyCallContext, MoneyEntityNotFound } from '../money/entities.ts';
import {
  type CreditedInvoice,
  documentLanguage,
  type InvoiceInput,
  type InvoiceLine,
  taxPointOf,
  vatQuestion,
} from './compute.ts';
import { columns, type InvoiceReader, type InvoicingTypes } from './context.ts';
import { PLACE, placeField, SUPPLIER, saidPlaces, type TakenPlace } from './place.ts';
import {
  type BuyerVatAnswer,
  buyerVatValid,
  taxContextFor,
  type VatEvidence,
} from './tax-context.ts';
import { taxEngineFor } from './tax-engine.ts';
import { supplyOf } from './terms.ts';

export interface InvoiceRows {
  /** The invoice or the credit note. */
  header: RecordRow;
  lines: readonly RecordRow[];
  /** What a credit note credits; without it the computation answers `required` at `credits`. */
  credited?: CreditedInvoice | undefined;
}

export interface LoadInput extends InvoiceRows {
  schema: SchemaView;
  types: InvoicingTypes;
  /** Reads the customer and the products, and nothing else. */
  reader: InvoiceReader;
  /**
   * Reads, as the system, one value of a product: whose country taxes the service. The line it is on
   * shows that value to everybody who may read the line (`place.ts`), so it is no secret of the
   * product, and a line taxed in the wrong country would be worse than a refusal.
   */
  placeReader: InvoiceReader;
  /** `posting` may ask VIES; `draft` goes by the stored checks. */
  vat: 'draft' | 'posting';
}

/**
 * What a posting copies of the customer beside the country and the VAT number, as the reader may see
 * it: null for an empty value, a hidden one, and a field the customer's type does not have.
 */
export interface CustomerDetails {
  name: string | null;
  /** The reader may not see the name, or not the customer: whether there is one is not known then. */
  nameHidden: boolean;
  registrationNumber: string | null;
  peppolId: string | null;
  address: string | null;
  email: string | null;
  termsDays: number | null;
}

export interface LoadedInvoice {
  input: InvoiceInput;
  entity: LegalEntity;
  /** `documentLanguage` of the document, for `exemptionTextOf`. */
  language: string;
  /**
   * `vat_check_unavailable`: nobody could say whether the buyer's number is valid. `computeInvoice`
   * would only call it `vat_number_unchecked`, so a posting refuses with this one itself.
   */
  vatIssue?: BuyerVatAnswer['issue'];
  /** The check a posting goes by, when the tax rests on one. */
  vatCheck?: VatEvidence;
  customer: CustomerDetails;
  /** The places lines of an invoice took from their products and do not hold themselves yet. */
  places: readonly TakenPlace[];
  /**
   * The input for rows of the same document read again, from what is loaded: pure, so it may run
   * inside a change. Null when they need something that was not loaded: another entity, customer,
   * product or tax point, another buyer, an answer about the VAT number nobody asked for, or
   * whether somebody said the place of a service on a line that says another one now.
   */
  inputFor(rows: InvoiceRows): InvoiceInput | null;
}

// ---------- values ----------

const text = (value: FieldValue | undefined): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
const numeric = (value: FieldValue | undefined): number | null =>
  typeof value === 'number' ? value : null;
const money = (value: FieldValue | undefined): Money | null =>
  typeof value === 'object' && !Array.isArray(value) ? value : null;

/** The value a column of a typed row holds, as a function of the column. */
export const cellsOf = (type: RecordTypeDef, row: RecordRow) => {
  const ids = columns(type);
  const at = (column: string): FieldValue | undefined => row.values[ids[column] ?? ''];
  return {
    text: (column: string) => text(at(column)),
    number: (column: string) => numeric(at(column)),
    money: (column: string) => money(at(column)),
  };
};

/** The ids of the fields of a type a policy hides; the policy is one of `effectivePolicy`. */
export const hiddenOf = (policy: AccessPolicy, type: RecordTypeDef): ReadonlySet<string> =>
  new Set((policy.types[type.id] ?? policy.all)?.hidden ?? []);

// ---------- the customer and the products ----------

/** The fields read of a customer and a product: the template's keys, with the types it gives them. */
const BESIDE = {
  country: 'text',
  vat_number: 'text',
  tax_code: 'text',
  kind: 'choice',
  service_place: 'choice',
  name: 'text',
  registration_number: 'text',
  peppol_id: 'text',
  billing_address: 'longText',
  billing_email: 'email',
  payment_terms_days: 'number',
} as const;
export type BesideKey = keyof typeof BESIDE;

/** The field of a type beside the document that `key` names; none when it has another field type. */
export const besideField = (type: RecordTypeDef, key: BesideKey) =>
  type.fields.find((f) => f.key === key && f.type === BESIDE[key]);

/** The fields of the customer's type that a posting reads. */
export const customerFields = (type: RecordTypeDef): string[] =>
  (Object.keys(BESIDE) as BesideKey[]).flatMap((key) => besideField(type, key)?.id ?? []);

/** A value of a record beside the document: known (null: empty), or not for this reader. */
interface Seen {
  value: string | null;
  hidden: boolean;
  /** The value of a field of the type `number`. */
  number: number | null;
}
const EMPTY: Seen = { value: null, hidden: false, number: null };
const HIDDEN: Seen = { value: null, hidden: true, number: null };

/**
 * Reads the records `ids` of a type as `reader` and answers their texts by field key: these types
 * have no table, and a key never changes. A record that does not come back (hidden by a rule,
 * deleted) and a field the policy hides are `hidden`, whatever they hold. A tenant may have pointed
 * the reference at another type: a field that type does not have, or has with another field type, is
 * empty for everyone, not hidden.
 */
async function readBeside(
  reader: InvoiceReader,
  policy: AccessPolicy,
  type: RecordTypeDef | null,
  ids: readonly string[],
): Promise<(id: string, key: BesideKey) => Seen> {
  if (type === null) return () => EMPTY;
  const wanted = [...new Set(ids)];
  const pages: string[][] = [];
  for (let i = 0; i < wanted.length; i += GET_MANY_IDS_MAX) {
    pages.push(wanted.slice(i, i + GET_MANY_IDS_MAX));
  }
  const found = await Promise.all(pages.map((page) => reader.store.getMany(type.id, page)));
  const rows = new Map(found.flat().map((row) => [row.id, row]));
  const hidden = hiddenOf(policy, type);
  return (id, key) => {
    const field = besideField(type, key);
    if (field === undefined) return EMPTY;
    const row = rows.get(id);
    if (row === undefined || hidden.has(field.id)) return HIDDEN;
    const value = row.values[field.id];
    return { value: text(value), hidden: false, number: numeric(value) };
  };
}

/**
 * The customer's VAT number with its prefix, completed with the buyer's country when it has none
 * at all. Text that is no VAT number stays as it is, and is then not valid.
 */
function fullVatNumber(number: string, country: string | null): string {
  let answer = normalizeVatNumber(number);
  if (!answer.ok && answer.code === 'unknown_country' && country !== null) {
    answer = normalizeVatNumber(number, country);
  }
  return answer.ok ? answer.full : number;
}

/** The buyer's own fields of the invoice, an empty one from the customer (D16). */
function buyerOf(
  cells: ReturnType<typeof cellsOf>,
  customer: (key: BesideKey) => Seen,
): InvoiceInput['buyer'] {
  const typed = (column: string): Seen | null => {
    const value = cells.text(column);
    return value === null ? null : { ...EMPTY, value };
  };
  const country = typed('buyer_country') ?? customer('country');
  let vatNumber = typed('buyer_vat_number');
  if (vatNumber === null) {
    vatNumber = customer('vat_number');
    // Only here: one typed on the invoice is kept as it stands, and so it counts as it stands.
    if (vatNumber.value !== null) {
      vatNumber = { ...EMPTY, value: fullVatNumber(vatNumber.value, country.value) };
    }
  }
  return {
    country: country.value,
    vatNumber: vatNumber.value,
    hidden: { country: country.hidden, vatNumber: vatNumber.hidden },
  };
}

type OfProduct = (id: string, key: BesideKey) => Seen;

/** The place a line holds; `supplier` where the workspace has no such field yet. */
const heldPlace = (type: RecordTypeDef, row: RecordRow): string =>
  cellsOf(type, row).text(PLACE) ?? SUPPLIER;

/**
 * The place a line goes by when nobody said one on it: its product's; of one that is gone, its own.
 * A line that cannot hold one goes by none: nobody could see why it is taxed abroad.
 */
function productPlace(type: RecordTypeDef, row: RecordRow, placed: OfProduct): string {
  if (placeField(type) === undefined) return SUPPLIER;
  const productId = cellsOf(type, row).text('product_id');
  const place = productId === null ? EMPTY : placed(productId, 'service_place');
  return place.hidden ? heldPlace(type, row) : (place.value ?? SUPPLIER);
}

function lineOf(
  type: RecordTypeDef,
  row: RecordRow,
  product: OfProduct,
  place: string,
): InvoiceLine {
  const cells = cellsOf(type, row);
  const price = cells.money('unit_price');
  const productId = cells.text('product_id');
  const taxCode = productId === null ? EMPTY : product(productId, 'tax_code');
  const kind = productId === null ? EMPTY : product(productId, 'kind');
  const supply = cells.text('supply') ?? supplyOf(kind.value);
  // `services` is what the field starts with. An emptied one under a hidden kind stays unknown.
  const unset = kind.hidden ? null : 'services';
  return {
    id: row.id,
    position: cells.number('position'),
    quantity: cells.number('quantity'),
    unitPrice: price?.amount ?? null,
    currency: price?.currency ?? null,
    discountPercent: cells.number('discount_percent'),
    supply: supply === 'goods' || supply === 'services' ? supply : unset,
    place,
    taxCode: cells.text('tax_code'),
    product:
      productId === null
        ? null
        : {
            taxCode: taxCode.value,
            kind: kind.value,
            hidden: { taxCode: taxCode.hidden, kind: kind.hidden },
          },
  };
}

// ---------- the input ----------

/** The entity's tax rules on the document's tax point, and its own day. */
async function sellerOf(
  ctx: MoneyCallContext,
  legalEntityId: string,
  header: InvoiceInput['header'],
  now: Date,
) {
  const entity = await getEntity(ctx.db, legalEntityId);
  if (entity === null) throw new MoneyEntityNotFound();
  const today = localDay(now, entity.timeZone);
  return { today, ...(await taxContextFor(ctx.db, legalEntityId, taxPointOf(header, today))) };
}

/**
 * The input of `computeInvoice` for a document whose rows are given. The refusals of `requirePack`
 * (at `legalEntityId`) and `tax_engine_missing` are thrown.
 */
export async function loadInvoiceContext(
  ctx: MoneyCallContext,
  { header: row, lines: lineRows, credited, schema, types, reader, placeReader, vat }: LoadInput,
  deps: VatDeps = {},
): Promise<LoadedInvoice> {
  const headerOf = (cells: ReturnType<typeof cellsOf>): InvoiceInput['header'] => ({
    currency: cells.text('currency'),
    issueDate: cells.text('issue_date'),
    deliveryDate: cells.text('delivery_date'),
  });
  const productsOf = (rows: readonly RecordRow[]): string[] =>
    rows.flatMap((line) => cellsOf(types.line, line).text('product_id') ?? []);
  const cells = cellsOf(types.invoice, row);
  const legalEntityId = cells.text('legal_entity_id');
  if (legalEntityId === null) {
    throw new ValidationError([{ path: 'legalEntityId', code: 'required' }]);
  }
  const customerId = cells.text('customer_id');
  const productIds = productsOf(lineRows);
  // As the store applies it: a computed field over a hidden one is hidden too.
  const policy = effectivePolicy(reader.policy, schema);
  const [seller, customer, product, placed] = await Promise.all([
    sellerOf(ctx, legalEntityId, headerOf(cells), deps.now?.() ?? new Date()),
    readBeside(reader, policy, types.customer, customerId === null ? [] : [customerId]),
    readBeside(reader, policy, types.product, productIds),
    readBeside(placeReader, placeReader.policy, types.product, productIds),
  ]);
  // The lines that say another place than their product: only of those it is asked whose word it is.
  const other = (rows: Pick<InvoiceRows, 'header' | 'lines'>) => {
    const invoice = cellsOf(types.invoice, rows.header).text('kind') !== 'credit_note';
    if (!invoice || placeField(types.line) === undefined) return [];
    return rows.lines.flatMap((line) => {
      const held = heldPlace(types.line, line);
      const place = productPlace(types.line, line, placed);
      const { supply } = lineOf(types.line, line, product, held);
      return supply === 'goods' || place === held
        ? []
        : [{ id: line.id, version: line.version, held, place }];
    });
  };
  const apart = other({ header: row, lines: lineRows });
  const said = await saidPlaces(
    ctx.db,
    types.line,
    apart.map(({ id, held }) => ({ id, place: held })),
  );
  const { entity, pack, context: taxContext, registrations, today } = seller;
  const ofCustomer = (key: BesideKey): Seen =>
    customerId === null ? EMPTY : customer(customerId, key);
  const inputOf = (rows: InvoiceRows, vatValid: boolean | null): InvoiceInput => {
    const at = cellsOf(types.invoice, rows.header);
    return {
      kind: at.text('kind') === 'credit_note' ? 'credit_note' : 'invoice',
      engine: taxEngineFor(pack),
      taxContext,
      entity: {
        // An entity without a country has no pack and was refused.
        country: entity.country as string,
        baseCurrency: entity.baseCurrency,
        registrations,
        today,
      },
      header: headerOf(at),
      // A person is invoiced by name, with no customer: a buyer without a VAT number.
      buyer: buyerOf(at, ofCustomer),
      vatValid,
      lines: rows.lines.map((line) => {
        const place = said.has(line.id)
          ? heldPlace(types.line, line)
          : productPlace(types.line, line, placed);
        return lineOf(types.line, line, product, place);
      }),
      ...(rows.credited === undefined ? {} : { credited: rows.credited }),
    };
  };
  const first = inputOf({ header: row, lines: lineRows, credited }, null);
  const { vatNumber } = first.buyer;
  const answer =
    vatNumber === null || !vatQuestion(first)
      ? null
      : await buyerVatValid(ctx, { vatNumber, legalEntityId, ask: vat }, deps);
  const vatValid = answer?.valid ?? null;
  const loaded = new Set(productIds);
  const judged = new Map(apart.map(({ id, held }) => [id, held]));
  return {
    input: { ...first, vatValid },
    entity,
    language: documentLanguage(pack, first.entity.country, first.buyer.country),
    ...(answer?.issue === undefined ? {} : { vatIssue: answer.issue }),
    ...(answer?.check === undefined ? {} : { vatCheck: answer.check }),
    customer: {
      name: ofCustomer('name').value,
      nameHidden: ofCustomer('name').hidden,
      registrationNumber: ofCustomer('registration_number').value,
      peppolId: ofCustomer('peppol_id').value,
      address: ofCustomer('billing_address').value,
      email: ofCustomer('billing_email').value,
      termsDays: ofCustomer('payment_terms_days').number,
    },
    places: apart.filter(
      ({ id, place }) => !said.has(id) && (place === SUPPLIER || place === 'customer'),
    ),
    inputFor: (rows) => {
      const at = cellsOf(types.invoice, rows.header);
      const input = inputOf(rows, vatValid);
      const same =
        at.text('legal_entity_id') === legalEntityId &&
        at.text('customer_id') === customerId &&
        taxPointOf(input.header, today) === taxPointOf(first.header, today) &&
        isDeepStrictEqual(input.buyer, first.buyer) &&
        productsOf(rows.lines).every((id) => loaded.has(id)) &&
        other(rows).every(({ id, held }) => judged.get(id) === held);
      return same && (answer !== null || !vatQuestion(input)) ? input : null;
    },
  };
}
