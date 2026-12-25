// `readDocument` (docs/design/part-40-documents.md 10.1). The work is done in a process of its own,
// which the caller's runner starts.
import { DOC_LIMITS, type DocLimits } from './limits.ts';
import { openReader } from './process/parent.ts';
import type { DocResult, DocResume, ReaderRunner } from './types.ts';

/**
 * Reads a document, or a PDF's next pages. Whatever is wrong with the document is a result. It
 * rejects only when `runner` gives no process that works.
 */
export async function readDocument(
  input: {
    bytes: Uint8Array;
    hint?: 'text' | 'html' | 'eml';
    resume?: DocResume;
    limits?: Partial<DocLimits>;
    signal?: AbortSignal;
  },
  runner: ReaderRunner,
): Promise<DocResult> {
  const { limits: own, signal, ...document } = input;
  // A limit given as undefined is not given; spread as it is, it would switch the limit off.
  const given = Object.entries(own ?? {}).filter(([, value]) => value !== undefined);
  const limits: DocLimits = { ...DOC_LIMITS, ...Object.fromEntries(given) };
  if (signal?.aborted) return { ok: false, code: 'time' };
  if (document.bytes.length === 0) return { ok: false, code: 'empty' };
  if (document.bytes.length > limits.maxBytes) return { ok: false, code: 'too_large' };
  const reader = openReader(runner, limits);
  try {
    return await reader.run({ task: 'read', input: document }, signal);
  } finally {
    await reader.close();
  }
}
