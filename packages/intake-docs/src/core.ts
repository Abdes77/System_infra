// What the reading process runs for a document: its kind from its bytes, then the reader of that
// kind. Nothing outside of the reading process may call it, so src/index.ts does not export it.
import { kindOf } from './kind.ts';
import type { Emit, Outcome } from './process/entry.ts';
import type { ReadTaskInput } from './process/protocol.ts';
import type { Reader } from './reader.ts';
import type { DocFormat } from './types.ts';

/** Each reader is loaded with the first document of its kind: most processes read one document. A
 * reader imports a large parser when it is first used, not at the top of its file. */
const READERS: Record<DocFormat, () => Promise<Reader>> = {
  text: async () => (await import('./text.ts')).readText,
  html: async () => (await import('./html.ts')).readHtml,
  eml: async () => (await import('./email.ts')).readEmail,
  docx: async () => (await import('./word.ts')).readWord,
  pdf: async () => (await import('./pdf/read-pdf.ts')).readPdf,
  image: async () => (await import('./pictures/picture.ts')).readPicture,
};

export async function readHere(input: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const kind = await kindOf(input.bytes, input.hint);
  if ('code' in kind) {
    const { isProtected } = await import('./word-file.ts');
    return isProtected(input.bytes) ? { code: 'encrypted' } : kind;
  }
  // Only a PDF is read in several calls.
  if (input.resume && kind.format !== 'pdf') return { code: 'corrupt' };
  await emit.format(kind.format);
  const reader = await READERS[kind.format]();
  return reader({ ...input, emit });
}
