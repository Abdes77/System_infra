// The contract of a reader: what it gets and how it answers. core.ts holds the table of readers.
import type { DocLimits } from './limits.ts';
import type { Emit, Outcome } from './process/entry.ts';
import type { ReadState } from './process/protocol.ts';

/** `resume` is a `DocResume` whose shape was checked; only a PDF has one. `limits.pagesPerCall` is
 * what is left of the call. */
export interface ReadContext {
  bytes: Uint8Array;
  hint?: 'text' | 'html' | 'eml';
  limits: DocLimits;
  resume: ReadState | null;
  emit: Emit;
}

/**
 * Reads a document of its format, which was said already. It gives lines, tables and notices
 * through a `Collector` and answers nothing when it is done, or the code that says why there is no
 * document. Whatever it throws becomes `corrupt`. Time and memory are the parent's. Only that of a
 * PDF looks at a clock, to give up a check before the parent gives up the page.
 */
export type Reader = (context: ReadContext) => Promise<Outcome>;
