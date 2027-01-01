// A server of module views for tests of the browser (design part 60, 4.2 and 4.3): what `RuntimeApi.call`
// reaches, with the catalogue that names it. It answers as the makers of
// `packages/server/src/module-views` do: pages with a cursor, filters and sorts, hidden columns,
// refusals. Every request is written down. A test changes what it holds while the page is open.
//
//   const server = viewServer([viewEntry('staff.list')], { 'staff.list': [viewRow('a')] });
//   server.call('views.staff.list', { limit: 1 });
//   server.count('staff.list'); // 1
import type { ModuleRow } from '@erp/blocks';
import type { CatalogueView } from '@erp/module-registry/catalogue';
import { type Expr, evaluate } from '@erp/records/expr';
import type { RecordTypeDef, Values } from '@erp/records/model';

/** An entry of the catalogue: kind `rows`, feature `core`, no grant, unless `over` says otherwise. */
export const viewEntry = (name: string, over: Partial<CatalogueView> = {}): CatalogueView => ({
  name,
  kind: 'rows',
  procedure: `views.${name}`,
  labelKey: `test:${name}`,
  feature: 'core',
  effect: 'read',
  scope: 'tenant',
  columns: {
    name: { type: 'text', labelKey: 'test:name', sort: true, filter: true },
    note: { type: 'text', labelKey: 'test:note' },
  },
  title: 'name',
  ...over,
});

export const viewRow = (
  id: string,
  values: ModuleRow['values'] = { name: `Name ${id}`, note: null },
  over: Partial<ModuleRow> = {},
): ModuleRow => ({ id, values, ...over });

const STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  QUOTA_EXCEEDED: 402,
  TENANT_LOCKED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  RATE_LIMITED: 429,
};

/** A refusal as oRPC delivers it. */
export const refusal = (code: string, data?: unknown): Error =>
  Object.assign(new Error(code), { code, status: STATUS[code] ?? 500, data });

const invalid = (path: string, code: string): Error =>
  refusal('VALIDATION', { issues: [{ path, code }] });

/** What a request asks; `limit` and the rest only of a view of kind `rows`. */
export interface ViewRequestInput {
  params?: Record<string, unknown>;
  filter?: Expr;
  sort?: readonly { column: string; dir: 'asc' | 'desc' }[];
  limit?: number;
  cursor?: string;
}
/** The rows of a view, or what they are for these params; of kind `one` the first is the answer. */
export type ViewSource =
  | readonly ModuleRow[]
  | ((params: Record<string, unknown>) => readonly ModuleRow[]);

export interface ViewServer {
  call(procedure: string, input: unknown): Promise<unknown>;
  readonly entries: readonly CatalogueView[];
  /** Every request since the start or the last `forget`, the refused ones too. */
  readonly requests: { view: string; input: ViewRequestInput }[];
  /** The requests to one view, or to all. */
  count(view?: string): number;
  forget(): void;
  setRows(view: string, rows: ViewSource): void;
  /** Every request to the view fails with `error`, until null takes it back. */
  refuse(view: string, error: Error | null): void;
  /** The view answers this and nothing else, whatever it is; undefined takes it back. */
  answer(view: string, raw: unknown): void;
  /** How long an answer of the view takes. What it says is decided when it is asked. */
  delay(view: string, ms: number): void;
  /** The columns this person may not see: absent from the rows, and refused in a filter or a sort. */
  hide(view: string, columns: readonly string[]): void;
  /** No cursor given until now is taken any more. */
  expireCursors(): void;
}

/** The rows a view answers without a `limit`, and the most a short list looks at (`listView`). */
const PAGE = 25;
const LOOKED_AT = 500;

export function viewServer(
  entries: readonly CatalogueView[],
  rows: Readonly<Record<string, ViewSource>> = {},
): ViewServer {
  const sources = new Map(Object.entries(rows));
  const refused = new Map<string, Error>();
  const raw = new Map<string, unknown>();
  const delays = new Map<string, number>();
  const hidden = new Map<string, readonly string[]>();
  const requests: ViewServer['requests'] = [];
  let release = 1;

  function answerOf(entry: CatalogueView, input: ViewRequestInput): unknown {
    const { name, columns, kind } = entry;
    const failure = refused.get(name);
    if (failure) throw failure;
    if (raw.has(name)) return raw.get(name);

    const gone = hidden.get(name) ?? [];
    const source = sources.get(name) ?? [];
    const all = typeof source === 'function' ? source(input.params ?? {}) : source;
    const seen = ({ values, ...row }: ModuleRow): ModuleRow => ({
      ...row,
      values: Object.fromEntries(Object.entries(values).filter(([key]) => !gone.includes(key))),
    });
    if (kind === 'one') return { row: all[0] ? seen(all[0]) : null, hidden: gone };

    const known = (column: string, use: 'sort' | 'filter') =>
      columns[column]?.[use] === true && !gone.includes(column);
    for (const { column } of input.sort ?? []) {
      if (!known(column, 'sort')) throw invalid('sort', 'unknown_column');
    }
    const type: RecordTypeDef = {
      id: name,
      key: name,
      storage: 'json',
      fields: Object.entries(columns)
        .filter(([column]) => known(column, 'filter'))
        .map(([id, column]) => ({ id, key: id, type: column.type })),
    };
    const { filter } = input;
    const holds = (values: ModuleRow['values']): boolean => {
      if (!filter) return true;
      try {
        const scope = { user: { id: null }, now: new Date().toISOString() };
        return evaluate(filter, { type, row: { values: values as Values } }, scope);
      } catch {
        throw invalid('filter', 'unknown_column');
      }
    };
    // Also where there is no row to look at.
    holds({});
    const kept = all.slice(0, LOOKED_AT).filter((row) => holds(row.values));
    const sorted = kept.toSorted((a, b) => {
      for (const { column, dir } of input.sort ?? []) {
        const [x, y] = [String(a.values[column] ?? ''), String(b.values[column] ?? '')];
        if (x !== y) return x < y === (dir === 'asc') ? -1 : 1;
      }
      return 0;
    });

    const [of, at] = input.cursor?.split(':') ?? [`${release}`, '0'];
    if (of !== `${release}`) throw invalid('cursor', 'invalid_cursor');
    const from = Number(at);
    const to = from + (input.limit ?? PAGE);
    return {
      rows: sorted.slice(from, to).map(seen),
      nextCursor: to < sorted.length ? `${release}:${to}` : null,
      hidden: gone,
      ...(all.length > LOOKED_AT ? { truncated: true } : {}),
    };
  }

  return {
    entries,
    requests,
    async call(procedure, input) {
      const entry = entries.find((e) => e.procedure === procedure);
      const asked = (input ?? {}) as ViewRequestInput;
      // As it goes over the wire, so that a test sees what is sent.
      requests.push({
        view: entry?.name ?? procedure,
        input: JSON.parse(JSON.stringify(asked)) as ViewRequestInput,
      });
      if (!entry) throw refusal('NOT_FOUND');
      const [answer] = await Promise.allSettled([(async () => answerOf(entry, asked))()]);
      const ms = delays.get(entry.name);
      if (ms) await new Promise((resolve) => setTimeout(resolve, ms));
      if (answer.status === 'rejected') throw answer.reason;
      return answer.value;
    },
    count: (view) => requests.filter((r) => view === undefined || r.view === view).length,
    forget: () => void requests.splice(0),
    setRows: (view, source) => void sources.set(view, source),
    refuse: (view, error) => void (error ? refused.set(view, error) : refused.delete(view)),
    answer: (view, value) => void (value === undefined ? raw.delete(view) : raw.set(view, value)),
    delay: (view, ms) => void delays.set(view, ms),
    hide: (view, columns) => void hidden.set(view, columns),
    expireCursors: () => {
      release += 1;
    },
  };
}
