// The list block in the page: a TanStack Table over `useRecords`, sorted by a click on a column
// header, filtered with the filter editor, paged with "load more" (the keyset cursor lives in the
// runtime) and closed by a totals row from `useTotals`. Everything is computed on the server.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { Expr, ScopeValue } from '@erp/records/expr';
import type { RecordRow, FieldValue as StoredValue } from '@erp/records/model';
import {
  Button,
  cn,
  MainAction,
  NAV_ICONS,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table';
import { type KeyboardEvent, useMemo, useState } from 'react';
import type { BlockProps, RecordSort, TotalsQuery } from '../../contract.ts';
import { ConvertedNote } from '../../fields/ConvertedNote.tsx';
import { ConvertGate } from '../../fields/ConvertGate.tsx';
import { conversionSummary, shownAmounts } from '../../fields/convertedTotal.ts';
import { formatMoney, formatNumber } from '../../fields/format.ts';
import { FieldValue } from '../../fields/index.ts';
import { useConvertedTotals } from '../../fields/useConvertedTotals.ts';
import { type MeasureMoney, useCsv, usePageScope, useRecords } from '../../hooks.ts';
import { CsvTools } from './CsvTools.tsx';
import { FilterEditor } from './FilterEditor.tsx';
import {
  andExpr,
  bindScope,
  fieldOf,
  filterableFields,
  isSortable,
  knownSort,
  type ListField,
  nextSort,
  totalsQuery,
} from './query.ts';
import type { ListColumn, ListSettings } from './settings.ts';

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, RecordRow>();

interface Shown {
  column: ListColumn;
  field: ListField;
}

/** The payload of `rowClick`: the row's id and version and its plain values by field id. */
function payloadOf(row: RecordRow): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = { id: row.id, version: row.version };
  for (const [key, value] of Object.entries(row.values)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

/** A system value of the row, or the stored value of a custom field. */
function cellValue(row: RecordRow, field: ListField): StoredValue | undefined {
  if (!field.system) return row.values[field.ref];
  const v = (row as unknown as Record<string, unknown>)[field.ref];
  return typeof v === 'string' || typeof v === 'number' ? v : undefined;
}

export default function ListBlock(props: BlockProps<ListSettings>) {
  const { t } = useTranslation('records');
  const { recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === props.settings.typeId);
  if (!type) {
    return (
      <section data-slot="list-block" data-block-id={props.id} className="text-muted-foreground">
        {t('list.unavailable')}
      </section>
    );
  }
  return <ListView {...props} type={type} />;
}

function ListView({
  id,
  settings,
  emit,
  leads,
  type,
}: BlockProps<ListSettings> & { type: ResolvedRecordType }) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const [userSort, setUserSort] = useState<RecordSort | null>(null);
  const [userFilter, setUserFilter] = useState<Expr | undefined>(undefined);
  const [filterOpen, setFilterOpen] = useState(false);

  const shown: Shown[] = useMemo(
    () =>
      settings.columns.flatMap((column) => {
        const field = fieldOf(type, column.field);
        return field ? [{ column, field }] : [];
      }),
    [settings.columns, type],
  );
  const sort: RecordSort[] = useMemo(
    () => (userSort ? [userSort] : knownSort(type, settings.sort)),
    [userSort, settings.sort, type],
  );
  const filter = andExpr(bindScope(settings.filter, scope), userFilter);
  const records = useRecords({
    typeId: type.id,
    ...(filter ? { filter } : {}),
    sort,
    limit: settings.pageSize,
  });
  const totals = totalsQuery(type.id, filter, shown);

  const columns = useMemo(
    () =>
      shown.map(({ field }) =>
        helper.display({
          id: field.ref,
          header: () => {
            const label = field.system
              ? t(`list.system.${field.ref}`)
              : pickText(field.name ?? {}, lang) || field.ref;
            if (!isSortable(field)) return <span>{label}</span>;
            const dir = sort[0]?.field === field.ref ? sort[0].dir : undefined;
            return (
              <button
                type="button"
                // The head's small bold capitals: a button does not take them from the cell by itself.
                className="inline-flex items-center gap-1 font-bold uppercase"
                title={t('list.sortBy', { name: label })}
                onClick={() => setUserSort(nextSort(sort, field.ref))}
              >
                {label}
                {dir ? <span aria-hidden="true">{dir === 'asc' ? '↑' : '↓'}</span> : null}
              </button>
            );
          },
          cell: ({ row }) => (
            <FieldValue
              field={field.field}
              value={cellValue(row.original, field)}
              converted={false}
            />
          ),
        }),
      ),
    [shown, sort, lang, t],
  );
  const table = useTable({
    features,
    columns,
    data: records.rows,
    getRowId: (row: RecordRow) => row.id,
  });

  const open = (row: RecordRow) => emit('rowClick', payloadOf(row));
  const onKey = (e: KeyboardEvent, row: RecordRow) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open(row);
    }
  };
  // A row or a button whose event leads nowhere is not drawn as one (`BlockProps.leads`).
  const canOpen = leads?.('rowClick') !== false;
  const canCreate = type.access.create.allow && leads?.('create') !== false;
  const csv = useCsv();
  const canImport = type.access.create.allow || type.access.update.allow;
  const filterFields = useMemo(() => filterableFields(type), [type]);
  // A wide table scrolls sideways: with nothing in it to stop at, the table itself is the stop.
  const tableStops =
    !canOpen && records.rows.length > 0 && !shown.some(({ field }) => isSortable(field));

  return (
    <section data-slot="list-block" data-block-id={id} className="flex flex-col gap-3">
      {settings.userFilter || canCreate || csv ? (
        // Empty when its one button, "New record", stands in the page's title row.
        <div data-slot="list-toolbar" className="flex flex-wrap items-center gap-2 empty:hidden">
          {settings.userFilter ? (
            <Button
              type="button"
              variant="outline"
              className="max-md:min-h-[2.75rem]"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((o) => !o)}
            >
              {t('list.filter')}
              {userFilter ? <span aria-hidden="true">•</span> : null}
            </Button>
          ) : null}
          {csv ? (
            <CsvTools
              csv={csv}
              typeId={type.id}
              name={type.key}
              filter={filter}
              sort={sort}
              canImport={canImport}
            />
          ) : null}
          {canCreate ? (
            <MainAction
              suggested
              icon={NAV_ICONS.plus}
              type="button"
              className="ms-auto"
              onClick={() => emit('create')}
            >
              {t('newRecord')}
            </MainAction>
          ) : null}
        </div>
      ) : null}
      {settings.userFilter && filterOpen ? (
        <FilterEditor fields={filterFields} onChange={setUserFilter} />
      ) : null}
      <div data-slot="list-card" className="overflow-hidden rounded-lg border bg-card">
        {/* Without a row the line under the head would stand on that of the card. */}
        <Table
          {...(tableStops
            ? { tabIndex: 0, 'aria-label': pickText(type.pluralName, lang) || type.key }
            : {})}
          className={cn(
            '[&:not(:has(tbody_tr))_thead_tr]:border-b-0',
            tableStops &&
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
          )}
        >
          <TableHeader className="bg-background">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => {
                  const dir = sort[0]?.field === header.column.id ? sort[0].dir : undefined;
                  return (
                    <TableHead
                      key={header.id}
                      className="px-3 text-xs font-bold tracking-wide text-muted-foreground uppercase"
                      data-column={header.column.id}
                      aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      <table.FlexRender header={header} />
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                data-row-id={row.id}
                {...(canOpen
                  ? {
                      tabIndex: 0,
                      // The focus line inside the row: the card would cut one around it.
                      className:
                        'cursor-pointer -outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring',
                      onClick: () => open(row.original),
                      onKeyDown: (e: KeyboardEvent) => onKey(e, row.original),
                    }
                  : { className: 'hover:bg-transparent' })}
              >
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} data-column={cell.column.id} className="px-3">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          {totals ? (
            <ConvertGate
              on={settings.convertMoney}
              pending={<TotalsFooter index={totals.index} shown={shown} label={t('list.total')} />}
            >
              {(convert) => (
                <TotalsRow
                  query={totals.query}
                  convert={convert}
                  index={totals.index}
                  shown={shown}
                  label={t('list.total')}
                />
              )}
            </ConvertGate>
          ) : null}
        </Table>
      </div>
      <ListStatus status={records.status} count={records.rows.length} error={records.error} />
      {records.hasMore ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            className="max-md:min-h-[2.75rem]"
            onClick={records.loadMore}
          >
            {t('list.loadMore')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ListStatus({
  status,
  count,
  error,
}: {
  status: 'pending' | 'success' | 'error';
  count: number;
  error: { message: string } | null;
}) {
  const { t } = useTranslation('records');
  if (status === 'pending') {
    return <p className="text-muted-foreground text-sm">{t('list.loading')}</p>;
  }
  if (status === 'error' || error) {
    return (
      <p role="alert" className="text-destructive text-sm">
        {t('list.loadFailed')}
      </p>
    );
  }
  if (count === 0) {
    return (
      <p data-slot="list-empty" className="text-muted-foreground text-sm">
        {t('list.noMatches')}
      </p>
    );
  }
  return null;
}

function TotalsRow({
  query,
  convert,
  ...rest
}: FooterProps & { query: TotalsQuery; convert: boolean }) {
  const totals = useConvertedTotals(query, convert);
  return <TotalsFooter {...rest} totals={totals} />;
}

interface FooterProps {
  index: ReadonlyMap<string, number>;
  shown: readonly Shown[];
  label: string;
}

function TotalsFooter({
  index,
  shown,
  label,
  totals,
}: FooterProps & { totals?: ReturnType<typeof useConvertedTotals> }) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const values = totals?.groups[0]?.values ?? [];
  const show = (v: number | null | MeasureMoney[] | undefined): string => {
    if (v === null || v === undefined) return '—';
    if (Array.isArray(v)) {
      const amounts = shownAmounts(v, totals?.conversion);
      return amounts.length === 0 ? '—' : amounts.map((m) => formatMoney(m, lang)).join(', ');
    }
    return formatNumber(v, lang);
  };
  const firstWithout = shown.findIndex(({ column }) => !index.has(column.field));
  const noted = totals?.refused || conversionSummary(totals?.conversion) !== null;
  return (
    <TableFooter>
      <TableRow data-slot="list-totals">
        {shown.map(({ column }, i) => {
          const at = index.get(column.field);
          return (
            <TableCell key={column.field} data-column={column.field} className="px-3">
              {at === undefined ? (
                i === firstWithout ? (
                  <span className="text-muted-foreground">{label}</span>
                ) : null
              ) : totals?.status === 'success' ? (
                show(values[at])
              ) : (
                '…'
              )}
            </TableCell>
          );
        })}
      </TableRow>
      {totals && noted ? (
        <TableRow data-slot="list-totals-note">
          <TableCell colSpan={shown.length} className="px-3">
            <ConvertedNote conversion={totals.conversion} refused={totals.refused} />
          </TableCell>
        </TableRow>
      ) : null}
    </TableFooter>
  );
}
