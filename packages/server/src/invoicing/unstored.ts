// What the money of a document rests on that no row holds. A formula over other records or over the
// clock is worked out when it is shown, so the rows a document is computed from lack its value and it
// would count as empty: `value_not_stored`. One a job stores may still be wanting or old:
// `value_not_ready`. A figure made without such a value looks right and is wrong, so there is none:
// neither `calculate` nor the job `invoicing.recalc` gives one, and a posting refuses. Server only.
import {
  type AccessPolicy,
  GET_MANY_IDS_MAX,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { plansOf } from '@erp/records/formula/server';
import { effectivePolicy } from '@erp/records/model';
import type { ComputedInvoice } from './compute.ts';
import { columns, type InvoicingTypes } from './context.ts';
import {
  type BesideKey,
  besideField,
  cellsOf,
  hiddenOf,
  type InvoiceRows,
  ownShipTo,
  SHIP_TO,
} from './load.ts';
import { shipToOf } from './us-tax/ship-to.ts';

type Issue = ComputedInvoice['issues'][number];

/** The columns the money rests on, of those a tenant may put a formula on. */
const MONEY = {
  invoice: ['issue_date', 'delivery_date', 'currency', 'buyer_vat_number', 'buyer_country'],
  line: ['quantity', 'unit_price', 'discount_percent', 'tax_code', 'supply'],
} as const;
/** The same for the engine `provider`: the ship-to too, and no tax code. */
const PROVIDER_MONEY = {
  invoice: [...MONEY.invoice, 'buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code'],
  line: MONEY.line.filter((column) => column !== 'tax_code'),
} as const;

/** The mode of a computed field; undefined for a field without a formula. */
function modeOf(schema: SchemaView, type: RecordTypeDef, field: string | undefined) {
  if (!type.fields.some((f) => f.id === field && f.computed !== undefined)) return undefined;
  return plansOf(schema)
    .types.get(type.id)
    ?.computed.get(field as string)?.mode;
}

/**
 * The issues of such values: at the column of the header, at `lines` for a column of the lines, and
 * at the column or the line that takes its value from the customer or a product. Those two are asked
 * only where the document leaves its own column empty, through `store`, and never for a credit note.
 * With `provider` the question is that of a company whose tax a provider computes: what
 * `askTaxProvider` goes by, the ship-to as one group. Its `policy` is the caller's: a column hidden
 * from them is not named.
 */
export async function unstoredIssues(
  schema: SchemaView,
  types: InvoicingTypes,
  { header, lines }: InvoiceRows,
  store: Pick<RecordStore, 'computed'>,
  provider?: { policy: AccessPolicy },
): Promise<Issue[]> {
  const policy = provider && effectivePolicy(provider.policy, schema);
  const onRead = (type: RecordTypeDef, column: string) => {
    const field = columns(type)[column];
    if (policy !== undefined && hiddenOf(policy, type).has(field ?? '')) return false;
    return modeOf(schema, type, field) === 'read';
  };
  const money = provider === undefined ? MONEY : PROVIDER_MONEY;
  const issues: Issue[] = money.invoice
    .filter((column) => onRead(types.invoice, column))
    .map((path) => ({ path, code: 'value_not_stored' }));
  if (money.line.some((column) => onRead(types.line, column))) {
    issues.push({ path: 'lines', code: 'value_not_stored' });
  }
  const at = cellsOf(types.invoice, header);
  if (at.text('kind') === 'credit_note') return issues;

  const beside = async (
    type: RecordTypeDef | null,
    key: BesideKey,
    asked: () => { id: string | null; path: string }[],
  ): Promise<void> => {
    const field = type === null ? undefined : besideField(type, key)?.id;
    if (type === null || field === undefined) return;
    const mode = modeOf(schema, type, field);
    if (mode !== 'read' && mode !== 'job') return;
    const from = asked();
    const ids = [...new Set(from.flatMap(({ id }) => id ?? []))];
    const lacking = new Set<string>();
    for (let i = 0; i < ids.length; i += GET_MANY_IDS_MAX) {
      const page = ids.slice(i, i + GET_MANY_IDS_MAX);
      // It answers a field worked out when shown and a stored one that is not ready; none hidden.
      const values = await store.computed(type.id, page, [field]);
      for (const [id, of] of Object.entries(values)) if (field in of) lacking.add(id);
    }
    const code = mode === 'read' ? 'value_not_stored' : 'value_not_ready';
    for (const { id, path } of from)
      if (id !== null && lacking.has(id)) issues.push({ path, code });
  };
  const ofHeader = (path: 'buyer_country' | 'buyer_vat_number') => () =>
    at.text(path) === null ? [{ id: at.text('customer_id'), path }] : [];
  const ofLines = (column: 'tax_code' | 'supply' | null) => () =>
    lines.flatMap((row) => {
      const cells = cellsOf(types.line, row);
      if (column !== null && cells.text(column) !== null) return [];
      return [{ id: cells.text('product_id'), path: `lines.${row.id}` }];
    });
  if (provider === undefined) {
    await beside(types.customer, 'country', ofHeader('buyer_country'));
    await beside(types.product, 'tax_code', ofLines('tax_code'));
  } else {
    const customer = at.text('customer_id');
    if (shipToOf(ownShipTo(at), null).from === 'none') {
      for (const [path, key] of Object.values(SHIP_TO)) {
        await beside(types.customer, key, () => [{ id: customer, path }]);
      }
    }
    await beside(types.customer, 'tax_exempt', () => [{ id: customer, path: 'customer_id' }]);
    await beside(types.product, 'tax_class', ofLines(null));
  }
  await beside(types.customer, 'vat_number', ofHeader('buyer_vat_number'));
  await beside(types.product, 'kind', ofLines('supply'));
  return issues;
}
