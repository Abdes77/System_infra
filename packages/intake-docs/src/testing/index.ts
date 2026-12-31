// `@erp/intake-docs/testing`: the shape of the made-up documents and what each must give,
// and the counting of what a reader gave.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SourceTable } from '../table.ts';
import type { DocFormat, Place } from '../types.ts';

export { type ExtractionScore, scoreExtraction } from './score.ts';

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
  /** The path of the file inside the folder of documents, such as `files/clean-01.pdf`. */
  file: string;
  format: DocFormat;
  hint?: 'text' | 'html' | 'eml';
  tables: ExpectedTable[];
}

/** `documents/` of the package, which tools/make-documents.mjs writes. */
const DOCUMENTS = fileURLToPath(new URL('../../documents/', import.meta.url));

function expectedIn(folder: string): ExpectedDocument[] {
  const names = readdirSync(join(DOCUMENTS, folder)).filter((name) => name.endsWith('.json'));
  return names
    .sort()
    .map((name) => JSON.parse(readFileSync(join(DOCUMENTS, folder, name), 'utf8')));
}

/** The made-up documents of design section 9, sorted by id. */
export function madeUpDocuments(): ExpectedDocument[] {
  return expectedIn('expected');
}

/** Two PDFs beside the set whose table runs over the end of a call of 25 pages, sorted by id. */
export function borderDocuments(): ExpectedDocument[] {
  return expectedIn('borders');
}

/** The bytes of a document's file. */
export function documentBytes(document: ExpectedDocument): Uint8Array {
  return new Uint8Array(readFileSync(join(DOCUMENTS, document.file)));
}
