// The fields only the draft has, in a preview (configuration.md §8.3): `config.resolved` marks them
// `unpublished` so that the page draws them, but the record store does not know them and refuses a
// call that names one. So the runtime of a preview talks to the API through this client, which asks
// the same questions as if such a field were empty on every record (records.md §4.4, §6.7): a
// condition on it is decided here, it is not sorted, grouped or summed by, and it is never sent
// with a save. The server checks nothing less: a call that names one is still refused.
import type { ResolvedRecordType } from '@erp/config';
import type { Expr, ExprNode, Operand } from '@erp/records/expr';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

type Records = RuntimeApi['records'];
type ListInput = Parameters<Records['list']>[0];
type TotalsInput = Parameters<Records['totals']>[0];
type TotalsOutput = Awaited<ReturnType<Records['totals']>>;
type MeasureValue = TotalsOutput['groups'][number]['values'][number];

/** The unpublished fields by id, with their type. */
type Unpublished = ReadonlyMap<string, ResolvedRecordType['fields'][number]['type']>;

const ALWAYS: ExprNode = { op: 'and', args: [] };
const NEVER: ExprNode = { op: 'or', args: [] };

/** The condition with every comparison on an unpublished field replaced by its answer for empty. */
function nodeWithout(node: ExprNode, gone: Unpublished): ExprNode {
  const isGone = (o: Operand): boolean => 'field' in o && gone.has(o.field);
  switch (node.op) {
    case 'and':
    case 'or':
      return { op: node.op, args: node.args.map((n) => nodeWithout(n, gone)) };
    case 'not':
      return { op: 'not', arg: nodeWithout(node.arg, gone) };
    case 'empty':
      return isGone(node.arg) ? ALWAYS : node;
    case 'in':
    case 'hasAny':
    case 'hasAll': {
      const right = node.right.filter((o) => !isGone(o));
      if (isGone(node.left) || right.length === 0) return NEVER;
      return right.length === node.right.length ? node : { ...node, right };
    }
    default:
      if (!isGone(node.left) && !isGone(node.right)) return node;
      return node.op === 'ne' ? ALWAYS : NEVER;
  }
}

/** The filter and sort of a list or an export. */
function queryWithout<Q extends Pick<ListInput, 'filter' | 'sort'>>(q: Q, gone: Unpublished): Q {
  const filter: Expr | undefined = q.filter && {
    ...q.filter,
    root: nodeWithout(q.filter.root, gone),
  };
  const sort = q.sort?.filter((s) => !gone.has(s.field));
  return { ...q, ...(filter ? { filter } : {}), ...(sort ? { sort } : {}) };
}

/**
 * The totals of a query that groups by or measures an unpublished field: every record is in the
 * group of the empty key, and a measure of the field is the one of no value (the place is kept by
 * a count, whose answer is not used).
 */
async function totalsWithout(
  q: TotalsInput,
  gone: Unpublished,
  ask: (q: TotalsInput) => Promise<TotalsOutput>,
): Promise<TotalsOutput> {
  const { filter, groupBy, thenBy, measures, ...rest } = q;
  const groupGone = groupBy !== undefined && gone.has(groupBy.field);
  const thenGone = thenBy !== undefined && gone.has(thenBy.field);
  const levels = [groupGone ? undefined : groupBy, thenGone ? undefined : thenBy].filter(
    (level) => level !== undefined,
  );
  const empty = measures.map((m): MeasureValue | undefined => {
    const type = m.fn === 'count' ? undefined : gone.get(m.field);
    if (m.fn === 'count' || type === undefined) return undefined;
    return type === 'money' ? [] : m.fn === 'sum' ? 0 : null;
  });
  const answer = await ask({
    ...rest,
    ...(filter ? { filter: { ...filter, root: nodeWithout(filter.root, gone) } } : {}),
    ...(levels[0] ? { groupBy: levels[0] } : {}),
    ...(levels[1] ? { thenBy: levels[1] } : {}),
    measures: measures.map((m, i) => (empty[i] === undefined ? m : { fn: 'count' })),
  });
  return {
    ...answer,
    groups: answer.groups.map((g) => ({
      ...g,
      key: groupGone ? null : g.key,
      // The second key: the empty one of an unpublished field, or the key the answer groups by
      // when the first grouping was left out.
      ...(thenBy === undefined ? {} : { key2: thenGone ? null : groupGone ? g.key : g.key2 }),
      values: g.values.map((v, i) => {
        const none = empty[i];
        return none === undefined ? v : none;
      }),
    })),
  };
}

const withoutKeys = <V>(values: Record<string, V>, gone: Unpublished): Record<string, V> =>
  Object.fromEntries(Object.entries(values).filter(([id]) => !gone.has(id)));

/**
 * `api` for a configuration with these record types: `api` itself unless a field is marked
 * `unpublished`, else the same client whose `records` calls name no such field.
 */
export function withoutUnpublished(
  api: RuntimeApi,
  recordTypes: readonly ResolvedRecordType[],
): RuntimeApi {
  const gone: Unpublished = new Map(
    recordTypes.flatMap((t) => t.fields.filter((f) => f.unpublished).map((f) => [f.id, f.type])),
  );
  if (gone.size === 0) return api;
  const { records } = api;
  const changed: Pick<Records, 'list' | 'totals' | 'exportCsv' | 'create' | 'update'> = {
    list: (q, ...rest) => records.list(queryWithout(q, gone), ...rest),
    totals: (q, ...rest) => totalsWithout(q, gone, (sent) => records.totals(sent, ...rest)),
    exportCsv: (q, ...rest) => records.exportCsv(queryWithout(q, gone), ...rest),
    create: (v, ...rest) => records.create({ ...v, values: withoutKeys(v.values, gone) }, ...rest),
    update: (v, ...rest) => records.update({ ...v, values: withoutKeys(v.values, gone) }, ...rest),
  };
  // The client answers each property read with a proxy of its own, so it cannot be spread.
  const over = <T extends object>(target: T, own: Partial<T>): T =>
    new Proxy(target, {
      get: (from, key) => (Object.hasOwn(own, key) ? own[key as keyof T] : Reflect.get(from, key)),
    });
  return over(api, { records: over(records, changed as Partial<Records>) });
}
