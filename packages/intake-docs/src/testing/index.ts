// `@erp/intake-docs/testing`: the shape of the made-up documents and what each must give.
import type { SourceTable } from '../table.ts';
import type { DocFormat, Place } from '../types.ts';

export type DocGroup = 'clean' | 'text' | 'scan' | 'photo' | 'hand';

export interface ExpectedTable {
  table: SourceTable;
  places: (Place | null)[][];
}

/** A document without rows has no table. */
export interface ExpectedDocument {
  id: string;
  group: DocGroup;
  language: 'en' | 'sv' | 'de' | 'ar';
  file: string;
  format: DocFormat;
  hint?: 'text' | 'html' | 'eml';
  tables: ExpectedTable[];
}
