// The files a visitor may send, by the server's own rules (packages/server/src/files/detect.ts:
// the types, `cleanFileName` and `nameFitsType`). Every refusal of the server is the same
// unreadable one, so the client checks first. The copy is compared with the server's in
// packages/server/test/inbox/widget/client-contract.test.ts.

import { WidgetClientError, type WidgetFileProblem } from './errors.ts';
import { lengthOf } from './input.ts';
import { FILE_NAME_MAX, MAX_FILE_BYTES } from './wire.ts';

/** The media types that are taken, each with its extensions: lower case, without the dot. */
export const FILE_TYPES: Readonly<Record<string, readonly string[]>> = {
  'application/pdf': ['pdf'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'text/plain': ['txt', 'text', 'log', 'md'],
  'text/csv': ['csv'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
  'application/vnd.oasis.opendocument.text': ['odt'],
  'application/vnd.oasis.opendocument.spreadsheet': ['ods'],
  'application/zip': ['zip'],
};

export interface FileFacts {
  name: string;
  /** As the browser gives it: it may be empty. */
  type: string;
  /** Bytes. */
  size: number;
}

/** Control characters and the marks that turn the writing direction. */
const UNSAFE_CHARS = /[\p{Cc}\p{Bidi_Control}]/gu;

const fault = (problem: WidgetFileProblem) =>
  new WidgetClientError('invalid_input', { field: 'file', problem });

/** What is announced of a file: its name and size as given, and one of the types above. */
export function checkFile(file: FileFacts): FileFacts {
  const { type, size } = file;
  const name = `${file.name}`;
  // The server keeps the last part of a path, without the characters above and the edges.
  const kept = (name.split(/[/\\]/).pop() as string)
    .replace(UNSAFE_CHARS, '')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  if (kept === '' || lengthOf(name) > FILE_NAME_MAX) throw fault('name');
  const extension = /\.([^.]+)$/.exec(kept)?.[1]?.toLowerCase() ?? '';
  // Without parameters, as in `text/csv; charset=utf-8`.
  const given = `${type}`.replace(/;.*/s, '').trim().toLowerCase();
  const found = Object.keys(FILE_TYPES).find(
    (t) => (type === '' || t === given) && FILE_TYPES[t]?.includes(extension),
  );
  if (!found) throw fault('type');
  if (size === 0) throw fault('empty');
  if (!(Number.isInteger(size) && size > 0 && size <= MAX_FILE_BYTES)) throw fault('size');
  return { name, type: found, size };
}
