// What the reading process runs for a document: its kind from its bytes, then the reader of that
// kind. Nothing outside of the reading process may call it, so src/index.ts does not export it.
import { readEmail } from './email.ts';
import { readHtml } from './html.ts';
import { kindOf } from './kind.ts';
import { readPdf } from './pdf/read-pdf.ts';
import type { Emit, Outcome } from './process/entry.ts';
import type { ReadTaskInput } from './process/protocol.ts';
import type { Reader } from './reader.ts';
import { readText } from './text.ts';
import type { DocFormat } from './types.ts';
import { readWord } from './word.ts';
import { isProtected } from './word-file.ts';

/** A reader imports a large parser when it is first used, not at the top of its file. */
const READERS: Partial<Record<DocFormat, Reader>> = {
  text: readText,
  html: readHtml,
  eml: readEmail,
  docx: readWord,
  pdf: readPdf,
  image: async (context) => (await import('./pictures/picture.ts')).readPicture(context),
};

export async function readHere(input: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const kind = await kindOf(input.bytes, input.hint);
  if ('code' in kind) return isProtected(input.bytes) ? { code: 'encrypted' } : kind;
  const reader = READERS[kind.format];
  if (!reader) return { code: 'unknown_format' };
  // Only a PDF is read in several calls.
  if (input.resume && kind.format !== 'pdf') return { code: 'corrupt' };
  await emit.format(kind.format);
  return reader({ ...input, emit });
}
