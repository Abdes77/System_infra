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
  type ProviderFacts,
  taxPointOf,
  vatQuestion,
} from './compute.ts';
import { columns, type InvoiceReader, type InvoicingTypes } from './context.ts';
import {
  type BuyerVatAnswer,
  buyerVatValid,
  taxContextFor,
  type VatEvidence,
} from './tax-context.ts';
import { taxEngineFor } from './tax-engine.ts';
// For its side effect: it defines the engine `provider`, which every caller of this file must find.
import './tax-provider-engine.ts';
import { supplyOf } from './terms.ts';
import { type ShipToInput, shipToOf } from './us-tax/ship-to.ts';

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
  /** `posting` may ask VIES; `draft` goes by the stored checks. */
  vat: 'draft' | 'posting';
}

/**
 * What a posting copies of the customer beside the country and the VAT number, as the reader may see
 * it: null for an empty value, a hidden one, and a field the customer's type does not have.
 */
export interface CustomerDetails {
  name: string | null;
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
  /**
   * The input for rows of the same document read again, from what is loaded: pure, so it may run
   * inside a change. Null when they need something that was not loaded: another entity, customer,
   * product or tax point, another buyer, or an answer about the VAT number nobody asked for.
   */
  inputFor(rows: InvoiceRows): InvoiceInput | null;
}

// ---------- values ----------

const text = (value: FieldValue | undefined): string | null =>
  typeof value === 'string' && value !== '' ? value : null;
const numeric = (value: FieldValue | undefined): number | null =>
  typeof value === 'number' ? value : null;
const flag = (value: FieldValue | undefined): boolean | null =>
  typeof value === 'boolean' ? value : null;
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
  name: 'text',
  registration_number: 'text',
  peppol_id: 'text',
  billing_address: 'longText',
  billing_email: 'email',
  payment_terms_days: 'number',
} as const;
/**
 * What is read of them for the engine `provider` alone. Not in `BESIDE`: the posting of every other
 * engine compares all of that (`customerFields`).
 */
const BESIDE_PROVIDER = {
  address_line1: 'text',
  city: 'text',
  region: 'text',
  postal_code: 'text',
  tax_exempt: 'boolean',
  tax_class: 'choice',
} as const;
const FIELD_TYPES = { ...BESIDE, ...BESIDE_PROVIDER };
export type BesideKey = keyof typeof FIELD_TYPES;

/** The field of a type beside the document that `key` names; none when it has another field type. */
export const besideField = (type: RecordTypeDef, key: BesideKey) =>
  type.fields.find((f) => f.key === key && f.type === FIELD_TYPES[key]);

/**
 * The fields of the customer's type that a posting reads: those of every engine, and those only the
 * engine `provider` reads beside them.
 */
export const customerFields = (type: RecordTypeDef): { every: string[]; provider: string[] } => {
  const idsOf = (keys: Partial<Record<BesideKey, unknown>>) =>
    (Object.keys(keys) as BesideKey[]).flatMap((key) => besideField(type, key)?.id ?? []);
  return { every: idsOf(BESIDE), provider: idsOf(BESIDE_PROVIDER) };
};

/** A value of a record beside the document: known (null: empty), or not for this reader. */
interface Seen {
  value: string | null;
  hidden: boolean;
  /** The value of a field of the type `number`. */
  number: number | null;
  /** The value of a field of the type `boolean`. */
  flag: boolean | null;
}
const EMPTY: Seen = { value: null, hidden: false, number: null, flag: null };
const HIDDEN: Seen = { ...EMPTY, hidden: true };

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
    return { value: text(value), hidden: false, number: numeric(value), flag: flag(value) };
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

// ---------- what the engine `provider` reads beside that ----------

/** The ship-to: per part the column of the invoice and the field of the customer. */
export const SHIP_TO = {
  country: ['buyer_country', 'country'],
  line1: ['buyer_line1', 'address_line1'],
  city: ['buyer_city', 'city'],
  region: ['buyer_region', 'region'],
  postalCode: ['buyer_postal_code', 'postal_code'],
} as const satisfies Record<keyof ShipToInput, readonly [string, BesideKey]>;
type ShipToPart = keyof typeof SHIP_TO;
const SHIP_TO_PARTS = Object.keys(SHIP_TO) as ShipToPart[];

const shipToWith = (of: (part: ShipToPart) => string | null): ShipToInput => ({
  country: of('country'),
  line1: of('line1'),
  city: of('city'),
  region: of('region'),
  postalCode: of('postalCode'),
});
/** The ship-to an invoice says itself. */
export const ownShipTo = (cells: ReturnType<typeof cellsOf>): ShipToInput =>
  shipToWith((part) => cells.text(SHIP_TO[part][0]));

/** The columns of migration 1540, which a tenant on an older template does not map. */
const COLUMNS_1540 = {
  invoice: [
    'buyer_line1',
    'buyer_city',
    'buyer_region',
    'buyer_postal_code',
    'tax_state',
    'tax_calculation_ref',
    'tax_account_ref',
    'tax_transaction_ref',
  ],
  line: ['credits_line_id'],
  tax: [
    'line_id',
    'jurisdiction_level',
    'jurisdiction_region',
    'jurisdiction_name',
    'jurisdiction_code',
    'taxability_reason',
  ],
} as const;
/** Whether the invoice types have every column a provider's tax is stored in. */
export const upgraded = (types: InvoicingTypes): boolean =>
  (['invoice', 'line', 'tax'] as const).every((key) => {
    const fields = columns(types[key]);
    return COLUMNS_1540[key].every((column) => fields[column] !== undefined);
  });

/**
 * The facts of the provider's tax. `customer` is null for an invoice without one. A hidden column
 * of the invoice counts even where the customer would answer: whether it is empty cannot be said.
 */
function providerFacts(
  legalEntityId: string,
  types: InvoicingTypes,
  policy: AccessPolicy,
  cells: ReturnType<typeof cellsOf>,
  customer: ((key: BesideKey) => Seen) | null,
  buyer: InvoiceInput['buyer'],
): ProviderFacts {
  const hidden = hiddenOf(policy, types.invoice);
  const fields = columns(types.invoice);
  const hides = (column: string) => hidden.has(fields[column] ?? '');
  const theirs = (part: ShipToPart): Seen => customer?.(SHIP_TO[part][1]) ?? EMPTY;
  const { from, shipTo } = shipToOf(
    ownShipTo(cells),
    customer === null ? null : shipToWith((part) => theirs(part).value),
  );
  const exempt = customer?.('tax_exempt') ?? EMPTY;
  return {
    legalEntityId,
    upgraded: upgraded(types),
    shipTo,
    taxExempt: exempt.flag === true,
    hidden: {
      shipTo:
        SHIP_TO_PARTS.some((part) => hides(SHIP_TO[part][0])) ||
        (from !== 'invoice' && SHIP_TO_PARTS.some((part) => theirs(part).hidden)),
      taxExempt: exempt.hidden,
      vatNumber: hides('buyer_vat_number') || buyer.hidden.vatNumber,
    },
  };
}

function lineOf(
  type: RecordTypeDef,
  row: RecordRow,
  product: (id: string, key: BesideKey) => Seen,
  forProvider: boolean,
): InvoiceLine {
  const cells = cellsOf(type, row);
  const price = cells.money('unit_price');
  const productId = cells.text('product_id');
  const taxCode = productId === null ? EMPTY : product(productId, 'tax_code');
  const kind = productId === null ? EMPTY : product(productId, 'kind');
  const taxClass = productId === null || !forProvider ? null : product(productId, 'tax_class');
  const supply = cells.text('supply') ?? supplyOf(kind.value);
  // `services` is what the field starts with. An emptied one under a hidden kind stays unknown.
  const unset = kind.hidden ? null : 'services';
  const creditsLineId = cells.text('credits_line_id');
  return {
    id: row.id,
    position: cells.number('position'),
    quantity: cells.number('quantity'),
    unitPrice: price?.amount ?? null,
    currency: price?.currency ?? null,
    discountPercent: cells.number('discount_percent'),
    supply: supply === 'goods' || supply === 'services' ? supply : unset,
    taxCode: cells.text('tax_code'),
    ...(creditsLineId === null ? {} : { creditsLineId }),
    product:
      productId === null
        ? null
        : {
            taxCode: taxCode.value,
            kind: kind.value,
            ...(taxClass === null ? {} : { taxClass: taxClass.value }),
            hidden: {
              taxCode: taxCode.hidden,
              kind: kind.hidden,
              ...(taxClass === null ? {} : { taxClass: taxClass.hidden }),
            },
          },
  };
}

/**
 * Whether the products of `rows` still say what the provider was told of them in `input`: the tax
 * class, and the supply of a line that takes it from the product's kind. `reader` runs on the
 * change's transaction as the system: `inputFor` goes by the products as they were loaded.
 */
export async function sameProductFacts(
  reader: InvoiceReader,
  types: InvoicingTypes,
  rows: readonly RecordRow[],
  input: InvoiceInput,
): Promise<boolean> {
  const asked = new Map(input.lines.map((line) => [line.id, line]));
  // One page after the other: they share one connection.
  for (let i = 0; i < rows.length; i += GET_MANY_IDS_MAX) {
    const page = rows.slice(i, i + GET_MANY_IDS_MAX);
    const ids = page.flatMap((row) => cellsOf(types.line, row).text('product_id') ?? []);
    const product = await readBeside(reader, reader.policy, types.product, ids);
    const same = page.every((row) => {
      const now = lineOf(types.line, row, product, true);
      const was = asked.get(row.id);
      return (
        was !== undefined &&
        now.supply === was.supply &&
        (now.product?.taxClass ?? null) === (was.product?.taxClass ?? null) &&
        // Of a product that is gone nothing can be said any more.
        now.product?.hidden.taxClass !== true
      );
    });
    if (!same) return false;
  }
  return true;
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
  { header: row, lines: lineRows, credited, schema, types, reader, vat }: LoadInput,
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
  const [seller, customer, product] = await Promise.all([
    sellerOf(ctx, legalEntityId, headerOf(cells), deps.now?.() ?? new Date()),
    readBeside(reader, policy, types.customer, customerId === null ? [] : [customerId]),
    readBeside(reader, policy, types.product, productIds),
  ]);
  const { entity, pack, context: taxContext, registrations, today } = seller;
  const ofCustomer = (key: BesideKey): Seen =>
    customerId === null ? EMPTY : customer(customerId, key);
  const inputOf = (rows: InvoiceRows, vatValid: boolean | null): InvoiceInput => {
    const at = cellsOf(types.invoice, rows.header);
    const engine = taxEngineFor(pack);
    const forProvider = engine.name === 'provider';
    // A person is invoiced by name, with no customer: a buyer without a VAT number.
    const buyer = buyerOf(at, ofCustomer);
    return {
      kind: at.text('kind') === 'credit_note' ? 'credit_note' : 'invoice',
      engine,
      taxContext,
      entity: {
        // An entity without a country has no pack and was refused.
        country: entity.country as string,
        baseCurrency: entity.baseCurrency,
        registrations,
        today,
      },
      header: headerOf(at),
      buyer,
      vatValid,
      lines: rows.lines.map((line) => lineOf(types.line, line, product, forProvider)),
      ...(rows.credited === undefined ? {} : { credited: rows.credited }),
      ...(forProvider
        ? {
            provider: providerFacts(
              legalEntityId,
              types,
              policy,
              at,
              customerId === null ? null : ofCustomer,
              buyer,
            ),
          }
        : {}),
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
  const classOf = ({ product: of }: InvoiceLine) => of?.taxClass ?? null;
  const classes = new Map(first.lines.map((line) => [line.id, classOf(line)]));
  return {
    input: { ...first, vatValid },
    entity,
    language: documentLanguage(pack, first.entity.country, first.buyer.country),
    ...(answer?.issue === undefined ? {} : { vatIssue: answer.issue }),
    ...(answer?.check === undefined ? {} : { vatCheck: answer.check }),
    customer: {
      name: ofCustomer('name').value,
      registrationNumber: ofCustomer('registration_number').value,
      peppolId: ofCustomer('peppol_id').value,
      address: ofCustomer('billing_address').value,
      email: ofCustomer('billing_email').value,
      termsDays: ofCustomer('payment_terms_days').number,
    },
    inputFor: (rows) => {
      const at = cellsOf(types.invoice, rows.header);
      const input = inputOf(rows, vatValid);
      const same =
        at.text('legal_entity_id') === legalEntityId &&
        at.text('customer_id') === customerId &&
        taxPointOf(input.header, today) === taxPointOf(first.header, today) &&
        isDeepStrictEqual(input.buyer, first.buyer) &&
        // Only of the engine `provider`: another ship-to or tax class is another question.
        isDeepStrictEqual(input.provider, first.provider) &&
        input.lines.every((line) => (classes.get(line.id) ?? null) === classOf(line)) &&
        productsOf(rows.lines).every((id) => loaded.has(id));
      return same && (answer !== null || !vatQuestion(input)) ? input : null;
    },
  };
}
