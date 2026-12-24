// What a screen takes of a block whose version rose. `screens.ts` and `screen-tools.ts` ask here.
import type { ScreenBlockType } from '@erp/api-contract/screen';
import type { CatalogueEntry } from '../ai/builder-help.ts';

type Members = Record<string, unknown>;

/**
 * Block type to the older versions whose settings the catalogue's version reads as they are. A
 * screen may hold a block of such a version: it is judged by the rules of today and keeps its `v`,
 * and the client migrates it when it draws it. Any other version is refused.
 */
export const SCREEN_OLDER_VERSIONS: Partial<Record<ScreenBlockType, readonly number[]>> = {
  list: [1],
};

/** Whether a screen may hold a block of version `v`: that of the catalogue or one of the table. */
export function readsVersion({ type, version }: CatalogueEntry, v: number): boolean {
  return v === version || (SCREEN_OLDER_VERSIONS[type as ScreenBlockType]?.includes(v) ?? false);
}

// A list goes without columns when a saved view brings them, so its schema no longer asks for one.
// A screen names no view (`SCREEN_REFS`), so in a screen a list has a column of its own, as before.

/** Whether it is a list that shows nothing. Columns that are no list are the schema's to refuse. */
export function lacksColumns(type: string, { columns = [] }: Members): boolean {
  return type === 'list' && Array.isArray(columns) && columns.length === 0;
}

/** The settings of a block as `get_blocks` tells them, with the columns a list has to have. */
export function askColumns(type: string, told: Members | null): Members | null {
  if (type !== 'list' || !told) return told;
  const { columns, ...others } = told.properties as Record<string, Members>;
  const { default: _none, ...needed } = columns as Members;
  return {
    ...told,
    properties: { ...others, columns: { ...needed, minItems: 1 } },
    required: [...new Set([...(told.required as string[]), 'columns'])],
  };
}
