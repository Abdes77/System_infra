// The related records of a timeline, without React: which sources of the settings the user can
// see, and what each one reads.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordsQuery } from '../../contract.ts';
import type { RelatedSource, TimelineSettings } from './settings.ts';

/** A source the user can show: its records may be read and its fields are visible. */
export interface VisibleRelated {
  /** The index of the source in the settings. */
  index: number;
  source: RelatedSource;
  type: ResolvedRecordType;
  date: { field: ResolvedField; type: 'date' | 'dateTime' };
  title?: ResolvedField;
}

/**
 * The sources whose type may be read and whose reference, date (a date or date-time field) and, when
 * named, title field the user has. A field of several references is none: the server refuses `eq` on
 * it, so the source would only ever say that it failed.
 */
export function visibleRelated(
  settings: Pick<TimelineSettings, 'related'>,
  recordTypes: readonly ResolvedRecordType[],
): VisibleRelated[] {
  return (settings.related ?? []).flatMap((source, index): VisibleRelated[] => {
    const type = recordTypes.find((t) => t.id === source.typeId);
    if (!type?.access.read.allow) return [];
    const fieldOf = (id: string) => type.fields.find((f) => f.id === id);
    const date = fieldOf(source.dateFieldId);
    const title = source.titleFieldId === undefined ? undefined : fieldOf(source.titleFieldId);
    if (fieldOf(source.fieldId)?.type !== 'reference') return [];
    if (date?.type !== 'date' && date?.type !== 'dateTime') return [];
    if (source.titleFieldId !== undefined && !title) return [];
    return [
      {
        index,
        source,
        type,
        date: { field: date, type: date.type },
        ...(title ? { title } : {}),
      },
    ];
  });
}

/**
 * The records of a source that point at the record `recordId`, newest first. Those without a date
 * have no place in a timeline: the server leaves them out, so that a page is never full of them.
 */
export function relatedQuery(
  source: RelatedSource,
  recordId: string,
  pageSize: number,
): RecordsQuery {
  return {
    typeId: source.typeId,
    filter: {
      v: 1,
      root: {
        op: 'and',
        args: [
          { op: 'eq', left: { field: source.fieldId }, right: { value: recordId } },
          { op: 'not', arg: { op: 'empty', arg: { field: source.dateFieldId } } },
        ],
      },
    },
    sort: [{ field: source.dateFieldId, dir: 'desc' }],
    limit: pageSize,
  };
}
