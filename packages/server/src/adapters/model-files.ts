// Pictures of a model turn (TIMPU3S01, Q40.450; docs/design/part-40-documents.md section 4): what a
// picture may be, what it counts on the stand-in, and the errors of a turn that had one. No byte of
// a picture, nor a piece of its base64, may reach a log, an error or a listener: the AI SDK's errors
// carry the whole request, and a provider may repeat a part of it in its words. No decoding here:
// kind and size come from the header.
import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { imageDimensionsFromData } from 'image-dimensions';

/** A picture sent with a user message. */
export interface ModelFile {
  mediaType: 'image/jpeg' | 'image/png';
  bytes: Uint8Array;
}

/** The most pictures in one message. */
export const MAX_FILES = 4;
/** The most bytes of one picture: 5 MB as base64, the limit of the EU route. */
export const MAX_FILE_BYTES = 3_750_000;

/** The side in pixels of the square a provider counts as one token. */
const TOKEN_SIDE = 28;

/** The tokens of a picture of this size: ceil(width / 28) * ceil(height / 28). */
export function pictureTokens(size: { width: number; height: number }): number {
  return Math.ceil(size.width / TOKEN_SIDE) * Math.ceil(size.height / TOKEN_SIDE);
}

/** The kind `image-dimensions` names for each media type that may be sent. */
const KINDS: ReadonlyMap<string, string> = new Map([
  ['image/jpeg', 'jpeg'],
  ['image/png', 'png'],
]);

/** The size in the header; undefined when the bytes are not of the stated type or have no size. */
function sizeOf(file: ModelFile): { width: number; height: number } | undefined {
  const found = imageDimensionsFromData(file.bytes);
  if (!found || found.type !== KINDS.get(file.mediaType)) return undefined;
  return found.width > 0 && found.height > 0 ? found : undefined;
}

/**
 * Refuses the files of one message that may not be sent. A plain `Error`, because the caller made
 * the pictures: it names the rule and the numbers, never the bytes or the stated type.
 */
export function checkFiles(files: readonly ModelFile[]): void {
  if (files.length > MAX_FILES) {
    throw new Error(`model: ${files.length} files in one message, at most ${MAX_FILES}`);
  }
  for (const [at, file] of files.entries()) {
    const name = `model: file ${at + 1}`;
    if (!KINDS.has(file.mediaType)) throw new Error(`${name} is neither image/jpeg nor image/png`);
    const { length } = file.bytes;
    if (length === 0) throw new Error(`${name} has no bytes`);
    if (length > MAX_FILE_BYTES) {
      throw new Error(`${name} has ${length} bytes, at most ${MAX_FILE_BYTES}`);
    }
    if (!sizeOf(file)) throw new Error(`${name} has no header of its media type with a size`);
  }
}

/** The tokens of a file, from its header: the size of the bytes does not matter. */
export function fileTokens(file: ModelFile): number {
  const size = sizeOf(file);
  if (!size) throw new Error('model: a file has no header of its media type with a size');
  return pictureTokens(size);
}

/**
 * What the providers say when the conversation does not fit the model (Anthropic, and it on Bedrock).
 * Only these sentences: a tool schema that is "too large" or a name that is "too long" is our fault,
 * and stays an error that staff see.
 */
export const TOO_LARGE =
  /(?<![\w.])(prompt is too long|input is too long for (the )?requested model|exceeds? (the )?context (limit|window|length))\b/i;

/** A run of characters long enough to be a piece of base64 rather than a word, also with its signs
 * escaped for JSON (`\/`) or a URL (`%2F`), a list of bytes as numbers, or bytes as pairs of hex
 * digits, alone or up to four together (`ff d8`, `0xff, 0xd8`, `ffd8 ffe0`). */
const DATA_RUN =
  /[A-Za-z0-9+/_=\\%-]{24,}|\d{1,3}(?:[,\s]{1,3}\d{1,3}){7,}|(?<![0-9a-z])(?:0x|\\x)?(?:[0-9a-f]{2}){1,4}(?:[\s,:;|]{1,3}(?:0x|\\x)?(?:[0-9a-f]{2}){1,4}){7,}(?![0-9a-z])/gi;
/**
 * Where bytes begin that somebody took for text: a control character other than a tab or a line
 * break, a sign that stands for a byte or a character that is none, the first bytes of a JPEG in
 * Latin letters, or two bytes escaped one after the other. No word of any language has one.
 */
const RAW =
  /(?![\t\n\r])[\p{Cc}\p{Cs}\p{Co}\p{Cn}\uFFFD]|\u00FF\u00D8|(?:\\x[0-9a-f]{2}|\\u(?:00[0-9a-f]{2}|fffd)){2}/iu;
/**
 * Where repeated words of the request can begin: a quote, a tag or a line break. As `isAboutAccount`
 * of `intake/documents/extract.ts` cuts (the apostrophe of `don't` is no quote), and at a lone
 * carriage return too.
 */
const QUOTED = /["`<\n\r]|(?<!\w)'/;
/** At most 500 characters, not ending inside a word: half a word can read as another one. */
const SHORT = /^[\s\S]{0,500}(?<!\w(?=\w))/;

/** What stands for the data that was taken out. */
const DATA = '[data]';

/** The words up to the first raw byte. Bytes can be any character, also a letter or a space, so
 * nothing behind it is taken for a word again; nor are the characters right before it that can be
 * bytes too. */
function beforeRaw(message: string): string {
  let at = message.search(RAW);
  if (at < 0) return message;
  while (at > 0 && /[!-\xFF]/.test(message[at - 1] as string)) at -= 1;
  return message.slice(0, at) + DATA;
}

/** So much of a message is looked at: a pattern that goes through a whole picture as base64, 5 MB,
 * can run out of stack, and then the error of a turn would be lost to one of ours. */
const MOST_CHARS = 100_000;
/** What is cut off at the end of that much can be the beginning of a run too short to be known. */
const CUT_CHARS = 100;

/** Raw bytes and long runs as `[data]`; of a long message only its beginning. */
function withoutData(message: string): string {
  const own = beforeRaw(message.slice(0, MOST_CHARS)).replace(DATA_RUN, DATA);
  if (message.length <= MOST_CHARS) return own;
  return own.slice(0, Math.max(own.lastIndexOf(DATA) + DATA.length, own.length - CUT_CHARS));
}

/**
 * The provider's words without anything it may have repeated of the request: raw bytes and long runs
 * become `[data]`, and what follows a quote, a tag or a line break is dropped. A sentence of
 * `TOO_LARGE` that this takes away is put behind the rest, so that `requestRefusal` answers as for
 * the original.
 */
export function cleanMessage(message: string): string {
  const own = withoutData(message).split(QUOTED, 1)[0] as string;
  const cut = SHORT.exec(own)?.[0] ?? '';
  const sentence = TOO_LARGE.exec(message)?.[0];
  if (sentence === undefined || TOO_LARGE.test(cut)) return cut;
  return `${cut} ${sentence}`.trimStart();
}

/** A provider's error type (`invalid_request_error`), which is no part of a request. */
const ERROR_TYPE = /^[A-Za-z_]{1,60}$/;

/** Of a provider's error body only the type, which `isAboutAccount` reads. */
function typeOnly(data: unknown): { error: { type: string } } | undefined {
  const type = (data as { error?: { type?: unknown } } | null | undefined)?.error?.type;
  return typeof type === 'string' && ERROR_TYPE.test(type) ? { error: { type } } : undefined;
}

/** The name of a thrown value, when it is a plain name. */
function nameOf(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  return /^\w{1,60}$/.test(name) ? name : 'Error';
}

/**
 * What a turn with files threw, as a new error that holds nothing of the request: the SDK's
 * `APICallError` carries the body of the request, the answer and the headers, its other errors a
 * cause. Kept is what the callers read: kind, status, `isRetryable`, the provider's error type and
 * cleaned words, and of an answer that is no object its text, usage, finish reason and model.
 */
export function cleanError(error: unknown): Error {
  if (APICallError.isInstance(error)) {
    return new APICallError({
      message: cleanMessage(error.message),
      url: '',
      requestBodyValues: {},
      statusCode: error.statusCode,
      isRetryable: error.isRetryable,
      data: typeOnly(error.data),
    });
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    const { text, response, usage, finishReason } = error;
    // The SDK's own types ask for the three; its class takes them as they are on the error.
    return new NoObjectGeneratedError({
      message: cleanMessage(error.message),
      text,
      response: response && {
        id: response.id,
        timestamp: response.timestamp,
        modelId: response.modelId,
      },
      usage,
      finishReason,
    } as ConstructorParameters<typeof NoObjectGeneratedError>[0]);
  }
  if (NoOutputGeneratedError.isInstance(error)) {
    return new NoOutputGeneratedError({ message: cleanMessage(error.message) });
  }
  const name = nameOf(error);
  if (name === 'TimeoutError' || name === 'AbortError') {
    return new DOMException(cleanMessage((error as Error).message), name);
  }
  return new Error(`model: a request with files failed (${name})`);
}
