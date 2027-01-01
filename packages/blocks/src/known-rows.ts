// What of a question a source of rows can answer (design part 60, 4.3): a stored sort or filter may
// name a column that is gone or that this person does not see, and the server refuses the whole
// question for it. `useRows` leaves such a part out, and the reading ahead of a page
// (`packages/runtime/src/nav/prefetch.ts`) asks the same, so both name one key. Apart from the hook:
// the reading ahead takes this without it, and the hook comes only where a block uses it. No React here.
import type { Expr, ExprNode } from '@erp/records/expr';
import type { RecordSort } from './contract.ts';
import type { ModuleRowsQuery, ViewInfo } from './modules.ts';

/**
 * `filter` without the conditions that name a column `takes` refuses; undefined when none is left.
 * Only whole conditions of an `and` go. An `or` or a `not` goes as one: without one of its parts it
 * would say something else.
 */
export function knownFilter(
  filter: Expr | undefined,
  takes: (column: string) => boolean,
): Expr | undefined {
  const holds = (node: ExprNode): boolean => {
    if ('args' in node) return node.args.every(holds);
    if (node.op === 'not') return holds(node.arg);
    const operands = node.op === 'empty' ? [node.arg] : [node.left, node.right].flat();
    return operands.every((operand) => !('field' in operand) || takes(operand.field));
  };
  const rest = (node: ExprNode): ExprNode[] => {
    if (holds(node)) return [node];
    const args = node.op === 'and' ? node.args.flatMap(rest) : [];
    return args.length > 0 ? [{ op: 'and', args }] : [];
  };
  const [root] = filter ? rest(filter.root) : [];
  return root && { v: 1, root };
}

/** What `useRows` and a `list` need ask of a source; `sort` names a column as `field`. */
export interface RowsQuery {
  filter?: Expr | undefined;
  sort?: readonly RecordSort[] | undefined;
  pageSize?: number | undefined;
}

/**
 * The part of `query` a view with these `columns` can answer: conditions over the columns marked
 * `filter`, the first two sorts over those marked `sort`, each once, and none of the `hidden` ones.
 */
export function knownViewQuery(
  columns: ViewInfo['columns'],
  { filter, sort = [], pageSize }: RowsQuery,
  hidden: readonly string[] = [],
): Pick<ModuleRowsQuery, 'filter' | 'sort' | 'pageSize'> {
  const takes = (use: 'filter' | 'sort') => (name: string) =>
    Object.hasOwn(columns, name) && columns[name]?.[use] === true && !hidden.includes(name);
  const conditions = knownFilter(filter, takes('filter'));
  const sorts = sort
    .map(({ field, dir }) => ({ column: field, dir }))
    .filter(
      ({ column }, i, all) =>
        takes('sort')(column) && all.findIndex((s) => s.column === column) === i,
    )
    .slice(0, 2);
  return {
    ...(conditions && { filter: conditions }),
    ...(sorts.length > 0 && { sort: sorts }),
    ...(pageSize !== undefined && { pageSize }),
  };
}
