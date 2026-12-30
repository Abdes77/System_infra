// Registers the built-in sources and re-exports what the runner's callers and a vendor's file use.
// The connectors come first: a source names connectors that must be registered.
import '../../connectors/types/index.ts';

// Sources, one import line per source: a track adds its own below this line.
import './pipedrive.ts';
import './airtable.ts';
import './monday.ts';
import './notion.ts';
import './jobber.ts';
import './google_sheets.ts';
import './google_contacts.ts';
import './microsoft_contacts.ts';

export type { Cell, SourceBundle, SourceTable } from '@erp/intake';
export { readAnswer } from './answer.ts';
export { cellOf, choiceCell, cleanText, isoTime, joinFields, uniqueColumns } from './cells.ts';
export * from './define.ts';
export {
  askSource,
  type OpenSource,
  type OpenSourceInput,
  openSource,
  type ReadPage,
  readPage,
  readSlice,
  type SliceClock,
  type SliceCode,
  type SliceOptions,
  type SliceQuery,
  type SliceResult,
  type SourceQuestions,
} from './run.ts';
export { type NextWait, nextWait } from './wait.ts';
