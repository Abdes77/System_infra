// The one place where a reader of documents (PDF, Word, e-mail, HTML) is registered (TAS12S02;
// question D12; docs/design/part-40.md 15.1 and 15.8). There is no default and no fallback: with
// nothing registered no document is read, and nothing here or behind it parses a file in the server's
// process. In production nothing is registered. The runner on a machine outside the server is track
// TIMPUR's; it gives an object of the shape `DocumentReading`, which is registered only after its
// trial (15.8) has passed, in a step of its own. A workspace also needs the feature `intake.documents`.
//
// Two functions and not a `ReaderRunner`, because importing `@erp/intake-docs` as a value loads pdf.js
// and a native canvas into the server and its bundle: only its types are used here. Whoever has the
// runner binds `readDocument` and `drawPage` of that package to it. Neutral: the assistant is the first
// to use it, and the import of part 40 can use the same one.
import type { DocLimits, DocResult, DocResume, PageImage } from '@erp/intake-docs';

/** `readDocument` and `drawPage` of `@erp/intake-docs`, bound to a runner outside the server. */
export interface DocumentReading {
  /** Whatever is wrong with the document is a result; it rejects when no machine is to be had. */
  read(input: {
    bytes: Uint8Array;
    hint?: 'html' | 'eml';
    resume?: DocResume;
    limits?: Partial<DocLimits>;
    signal?: AbortSignal;
  }): Promise<DocResult>;
  /**
   * `hiddenText` says whether the drawn page shows text a person hardly sees; a binding that cannot
   * tell answers `unknown`. Rejects, with a `code` of `DocErrorCode`, when there is no picture.
   */
  drawPage(input: {
    bytes: Uint8Array;
    page: number;
    width?: number;
    signal?: AbortSignal;
  }): Promise<PageImage & { hiddenText: 'none' | 'some' | 'unknown' }>;
}

let registered: DocumentReading | undefined;

/** Once, a second throws. The function it gives takes the reader back. */
export function registerDocumentReading(reading: DocumentReading): () => void {
  if (registered) throw new Error('a reader of documents is already registered');
  registered = reading;
  return () => {
    if (registered === reading) registered = undefined;
  };
}

/** The reader there is now; ask at each call and keep none. */
export function documentReading(): DocumentReading | undefined {
  return registered;
}
