// What a report block on a page hands to the models of `@erp/print/report/screen`: a `PrintCtx` over
// the answers of the block hooks, so that a page shows the words and figures the PDF and the
// spreadsheet show (QU10.8). `Load.tsx` asks for the answers; nothing here reads data. Loaded only
// with a block that is drawn: a definition may not import this file.
import type { ResolvedRecordType } from '@erp/config';
import { dirOf, useTranslation } from '@erp/i18n';
import { formatValue } from '@erp/print/format';
import { type ReportField, reportField } from '@erp/print/report/screen';
import type { PrintCtx, PrintTotalsNeed } from '@erp/print/walk';
import { bindScope } from '../blocks/list/query.ts';
import type { Scope, TotalsQuery } from '../contract.ts';
import { type BlockDataError, type TotalsState, usePageScope } from '../hooks.ts';

/** The page around a report block: its scope, the person's record types, language and time zone. */
export interface ReportPage {
  i18n: ReturnType<typeof useTranslation>['i18n'];
  scope: Scope;
  recordTypes: readonly ResolvedRecordType[];
  timeZone: string;
}

/** The browser's time zone, as the prefetch of a page reads it (`browserTimeZone` of the runtime). */
export function reportTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function useReportPage(): ReportPage {
  const { i18n } = useTranslation('reports');
  const { scope, recordTypes } = usePageScope();
  return { i18n, scope, recordTypes, timeZone: reportTimeZone() };
}

// ---------- what is asked ----------

/** One thing a report block asks; `Load` reads each with a component of its own. */
export type ReportAsk =
  | { as: 'totals'; need: PrintTotalsNeed }
  | { as: 'labels'; typeId: string; ids: readonly string[] }
  | { as: 'people'; ids: readonly string[] }
  | { as: 'entities' };

/** The answers so far. A name that did not come is not in its map. */
export interface ReportAnswers {
  totals: ReadonlyMap<string, TotalsState>;
  /** Labels of records by record type and id. */
  labels: Readonly<Record<string, Readonly<Record<string, string>>>>;
  people: Readonly<Record<string, string>>;
  entities: Readonly<Record<string, string>>;
  /** Names are still on their way: what has none yet may still get one. */
  naming: boolean;
}

export const NO_ANSWERS: ReportAnswers = {
  totals: new Map(),
  labels: {},
  people: {},
  entities: {},
  naming: false,
};

export const needKey = (need: PrintTotalsNeed): string => JSON.stringify(need);

/**
 * The query of a need. The record store knows no page, so the page's values are bound here; the
 * prefetch and `Load` both ask by this, so an answer read ahead is the one the block finds.
 */
export function totalsQueryOf(need: PrintTotalsNeed, scope: Scope): TotalsQuery {
  const { source: _source, kind: _kind, report: _report, filter, ...query } = need;
  const bound = bindScope(filter, scope);
  return { ...query, ...(bound ? { filter: bound } : {}) };
}

/** Labels one read may ask for (`LABEL_IDS_MAX` of the record store, which refuses more). */
const LABELS_AT_ONCE = 200;

/** The names that `valueText` needs for these values: of records, people and entities. */
export function nameAsks(
  values: Iterable<{ field: ReportField | undefined; value: unknown }>,
): ReportAsk[] {
  const records = new Map<string, Set<string>>();
  const people = new Set<string>();
  let entities = false;
  for (const { field, value } of values) {
    if (!field || value === null || value === undefined) continue;
    if (field.type === 'user') people.add(String(value));
    else if (field.type === 'legalEntity') entities = true;
    else if (field.targetTypeId) {
      const ids = records.get(field.targetTypeId) ?? new Set();
      records.set(field.targetTypeId, ids);
      for (const id of Array.isArray(value) ? value : [value]) ids.add(String(id));
    }
  }
  const asks: ReportAsk[] = [];
  for (const [typeId, all] of records) {
    const ids = [...all].sort();
    for (let i = 0; i < ids.length; i += LABELS_AT_ONCE) {
      asks.push({ as: 'labels', typeId, ids: ids.slice(i, i + LABELS_AT_ONCE) });
    }
  }
  if (people.size > 0) asks.push({ as: 'people', ids: [...people].sort() });
  if (entities) asks.push({ as: 'entities' });
  return asks;
}

/** What a frame shows for the totals of `answers`: the first failure, else whether all are here. */
export function totalsState(
  answers: ReportAnswers,
): { is: 'loading' } | { is: 'ready' } | { is: 'error'; error: BlockDataError | null } {
  const all = [...answers.totals.values()];
  // Rows may stand beside an error: a failed read is said, and no old figure is passed as new.
  const failed = all.find((t) => t.status === 'error');
  if (failed) return { is: 'error', error: failed.error };
  return { is: all.some((t) => t.status === 'pending') ? 'loading' : 'ready' };
}

/** Asks the failed totals again; undefined when the runtime cannot. */
export function askAgain(answers: ReportAnswers): (() => Promise<void>) | undefined {
  const failed = [...answers.totals.values()].filter((t) => t.status === 'error');
  if (failed.some((t) => !t.refetch)) return undefined;
  return async () => {
    await Promise.all(failed.map((t) => t.refetch?.()));
  };
}

// ---------- what is visible ----------

/** The fields a condition reads, at any depth. */
export function filterFields(filter: { root: unknown } | undefined): string[] {
  const walk = (at: unknown): string[] => {
    if (typeof at !== 'object' || at === null) return [];
    if ('field' in at && typeof at.field === 'string') return [at.field];
    return Object.values(at).flatMap(walk);
  };
  return walk(filter?.root);
}

/**
 * Whether the person sees the record type and every field named. The configuration has already taken
 * out a block that names a hidden one; this is the second lock, and it says nothing.
 */
export const allVisible = (
  recordTypes: readonly ResolvedRecordType[],
  typeId: string,
  fields: readonly (string | undefined)[],
): boolean =>
  recordTypes.some((t) => t.id === typeId) &&
  fields.every((f) => f === undefined || reportField(recordTypes, typeId, f) !== undefined);

// ---------- the context ----------

/**
 * The print context of the page. A total that is not here yet, or was refused, is null, and a
 * reference or a person without a name has none: the models print the neutral words then. While names
 * are on their way (`naming`) one that is not here reads "Loading…": it may still come.
 */
export function reportContext(page: ReportPage, answers: ReportAnswers): PrintCtx {
  const { i18n, scope, recordTypes, timeZone } = page;
  const lang = i18n.language;
  const t = (key: string, vars?: Record<string, string | number>): string =>
    i18n.t(key, vars ?? {});
  const waiting = answers.naming ? t('reports:screen.loading') : undefined;
  const label = (typeId: string, id: string) => own(answers.labels[typeId], id) ?? waiting;
  const person = (id: string) => own(answers.people, id) ?? waiting;
  const options = {
    lang,
    timeZone,
    empty: t('records:field.empty'),
    yes: t('records:field.yes'),
    no: t('records:field.no'),
    // `formatValue` puts the number in itself.
    filesOne: i18n.t('records:field.files_one', { skipInterpolation: true }),
    filesOther: i18n.t('records:field.files_other', { skipInterpolation: true }),
    label,
    person,
    unknownPerson: t('reports:notAvailable'),
    entity: (id: string) => own(answers.entities, id.toLowerCase()) ?? waiting,
    unknownEntity: t('money:unknownEntity'),
  };
  return {
    lang,
    timeZone,
    dir: dirOf(lang),
    scope,
    recordTypes,
    totals: (need) => {
      const found = answers.totals.get(needKey(need));
      return found?.status === 'success' ? found : null;
    },
    label,
    person,
    t,
    format: (field, value) => formatValue(field, value, options),
    // No report block on a page prints from these.
    record: () => null,
    list: () => null,
    formula: () => null,
    image: () => null,
  };
}

/** The own member of a map, when it holds a text. */
const own = (map: Readonly<Record<string, string>> | undefined, id: string): string | undefined =>
  (map && Object.hasOwn(map, id) && map[id]) || undefined;
