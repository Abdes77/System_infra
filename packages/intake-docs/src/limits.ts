// The limits of docs/design/part-40-documents.md 10.1 and D14, with their defaults.

export interface DocLimits {
  maxBytes: number; // the file as given
  maxUnpackedBytes: number; // everything a Word file unpacks to
  maxEntries: number; // entries of a Word file's zip
  maxPages: number;
  pagesPerCall: number;
  maxPixels: number; // of a picture, checked from its header before decoding
  maxChars: number; // of a document
  maxElements: number; // XML or HTML elements
  maxMemory: number; // bytes, of the reader's process
  maxPageMs: number; // for a page, and for the whole of a format without pages
  maxMs: number; // for a call
}

export const DOC_LIMITS: Readonly<DocLimits> = Object.freeze({
  maxBytes: 26_214_400,
  maxUnpackedBytes: 104_857_600,
  maxEntries: 2_000,
  maxPages: 500,
  pagesPerCall: 25,
  maxPixels: 50_000_000,
  maxChars: 5_000_000,
  maxElements: 300_000,
  maxMemory: 512 * 1024 * 1024,
  maxPageMs: 5_000,
  maxMs: 12_000,
});
