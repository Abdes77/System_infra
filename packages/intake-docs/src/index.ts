// `@erp/intake-docs`: reading documents (docs/design/part-40-documents.md 10.1). Node only.
export { DOC_LIMITS, type DocLimits } from './limits.ts';
export { cropPlace, cutBands, wholeImage } from './pictures/bands.ts';
export { drawPage } from './pictures/draw.ts';
export { DocReadError } from './pictures/errors.ts';
export { readDocument } from './read.ts';
export type { Cell, SourceTable } from './table.ts';
export type {
  Band,
  Box,
  DocAttachment,
  DocErrorCode,
  DocFormat,
  DocLine,
  DocNotice,
  DocNoticeCode,
  DocPage,
  DocResult,
  DocResume,
  FoundTable,
  PageImage,
  Place,
  ReadDocument,
  ReaderProcess,
  ReaderRunner,
  Turn,
} from './types.ts';
