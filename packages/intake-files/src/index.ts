// @erp/intake-files reads a file a customer has into tables of text cells (design part 40, 14.2).
// Node only, and it stands alone: `src` imports relative files (each named with its `.ts`
// extension), `node:` modules and the packages of its own `package.json`, never a workspace
// package. Plain `node` loads this file by type stripping, so use only erasable TypeScript: no
// `enum`, no `namespace`, no constructor parameter properties. Each name is exported by name.
export { readSource } from './read.ts';
export type {
  ReadErrorCode,
  ReadLimits,
  ReadNotice,
  ReadNoticeCode,
  ReadResult,
} from './result.ts';
export { DEFAULT_READ_LIMITS } from './result.ts';
export type { ShownSheets, ShownTable } from './shown.ts';
export { readShownSheets } from './shown.ts';
export type { Cell, SourceBundle, SourceTable } from './table.ts';
