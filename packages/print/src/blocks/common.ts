// What the printing halves of the print blocks share (design part 10, section 4.2): how a block
// finds the printed record in the walk's scope, the language-map fallback and the path from the
// printed record to a field through references.
import type { LocalizedText, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import type { DocNode } from '../model.ts';
import type { PrintCtx, PrintNeed, Scope } from '../walk.ts';

/**
 * The reserved member of `page` that holds the printed record's type (decision of T10AS02). A
 * page cannot declare it (names match `[A-Za-z][A-Za-z0-9_]*`), so it never collides; the
 * server strips it before it hands a scope to the record store.
 */
export const PRINT_TYPE_KEY = '$typeId';

/** The printed record of a template's scope: `page.$typeId` and `page.id`; `null` without them. */
export function printedRecord(scope: Scope): { typeId: string; id: string } | null {
  const page = scope.page;
  if (!page) return null;
  const typeId = Object.hasOwn(page, PRINT_TYPE_KEY) ? page[PRINT_TYPE_KEY] : undefined;
  const id = Object.hasOwn(page, 'id') ? page.id : undefined;
  if (typeof typeId !== 'string' || typeId === '' || typeof id !== 'string' || id === '') {
    return null;
  }
  return { typeId, id };
}

/** A language map in `lang`: the language, its base language, `en`, then the first. */
export function pickText(text: LocalizedText | undefined, lang: string): string {
  if (!text) return '';
  const own = (tag: string): string | undefined =>
    Object.hasOwn(text, tag) ? text[tag] : undefined;
  const base = lang.split('-')[0] ?? lang;
  return own(lang) ?? own(base) ?? own('en') ?? Object.values(text)[0] ?? '';
}

export function recordTypeOf(ctx: PrintCtx, typeId: string): ResolvedRecordType | undefined {
  return ctx.recordTypes.find((t) => t.id === typeId);
}

/** A field reached from the printed record: by `via`, then `fieldId`. */
export interface FieldPath {
  fieldId: string;
  via?: string[] | undefined;
}

/** The record need of a field path from the printed record; `null` without a printed record. */
export function recordNeed(scope: Scope, fields: string[], via?: string[]): PrintNeed | null {
  const printed = printedRecord(scope);
  if (!printed) return null;
  return {
    source: 'records',
    kind: 'record',
    typeId: printed.typeId,
    id: printed.id,
    fields,
    ...(via && via.length > 0 ? { via: [...via] } : {}),
  };
}

/** The record needs of field paths, one per distinct `via`, with its fields in order. */
export function recordNeeds(scope: Scope, paths: readonly FieldPath[]): PrintNeed[] {
  const byVia = new Map<string, { via: string[] | undefined; fields: string[] }>();
  for (const p of paths) {
    const key = JSON.stringify(p.via ?? []);
    const entry = byVia.get(key) ?? { via: p.via, fields: [] };
    if (!entry.fields.includes(p.fieldId)) entry.fields.push(p.fieldId);
    byVia.set(key, entry);
  }
  return [...byVia.values()].flatMap((e) => {
    const need = recordNeed(scope, e.fields, e.via);
    return need ? [need] : [];
  });
}

/**
 * The field definition and value at the end of a path. The definition is missing when the type
 * or the field is unknown to the person; the value is missing when a record on the path is not
 * loaded, a reference is empty or the person cannot see the field (the row lacks it).
 */
export function resolveField(
  ctx: PrintCtx,
  path: FieldPath,
): { field: ResolvedField | undefined; value: unknown } {
  const printed = printedRecord(ctx.scope);
  if (!printed) return { field: undefined, value: undefined };
  let typeId: string | undefined = printed.typeId;
  let id: string | undefined = printed.id;
  for (const refId of path.via ?? []) {
    const type: ResolvedRecordType | undefined =
      typeId === undefined ? undefined : recordTypeOf(ctx, typeId);
    const ref: ResolvedField | undefined = type?.fields.find((f) => f.id === refId);
    const row: RecordRow | null =
      typeId !== undefined && id !== undefined ? ctx.record(typeId, id) : null;
    const next: unknown = row && Object.hasOwn(row.values, refId) ? row.values[refId] : undefined;
    if (ref?.type === 'reference' && ref.targetTypeId) typeId = ref.targetTypeId;
    else typeId = undefined;
    id = typeof next === 'string' && next !== '' ? next : undefined;
  }
  const type = typeId === undefined ? undefined : recordTypeOf(ctx, typeId);
  const field = type?.fields.find((f) => f.id === path.fieldId);
  if (typeId === undefined || id === undefined) return { field, value: undefined };
  const row = ctx.record(typeId, id);
  const value =
    row && Object.hasOwn(row.values, path.fieldId) ? row.values[path.fieldId] : undefined;
  return { field, value };
}

/** A `field` node of a field path; the label falls back to the field's name in `ctx.lang`. */
export function fieldNode(
  ctx: PrintCtx,
  path: FieldPath,
  label?: LocalizedText,
  showLabel = true,
): DocNode {
  const { field, value } = resolveField(ctx, path);
  const name = label ? pickText(label, ctx.lang) : pickText(field?.name, ctx.lang);
  return {
    kind: 'field',
    label: showLabel ? name : '',
    value: ctx.format(field ?? { type: 'text' }, value ?? null),
  };
}
