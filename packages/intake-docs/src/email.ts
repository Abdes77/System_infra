// The reader of an e-mail (docs/design/part-40-documents.md 10.1, Q40.406): its subject, its body
// as lines and found tables, and its attachments with their bytes. Nothing the message points at is
// fetched, and no attachment is opened.
import type { Attachment, Email, PostalMimeOptions } from 'postal-mime';
import { Collector } from './collect.ts';
import { giveHtml } from './html.ts';
import { decodeText, kindOf } from './kind.ts';
import type { DocLimits } from './limits.ts';
import type { Outcome } from './process/entry.ts';
import type { ReadContext } from './reader.ts';
import { seenSigns } from './signs.ts';
import { giveText } from './text.ts';
import type { DocAttachment } from './types.ts';

/** Everything is page 1. */
const page = 1;

const MAX_ATTACHMENTS = 50;
/** Characters of an attachment's name, and of its media type. */
const MAX_NAME = 255;

const OPTIONS: PostalMimeOptions = {
  // An attached message stays an attachment.
  forceRfc822Attachments: true,
  attachmentEncoding: 'arraybuffer',
  maxNestingDepth: 50,
  maxHeadersSize: 1_048_576,
};
/** What the parser says when a message passes one of its limits. */
const OVER_A_LIMIT = new Set(['EMAXNESTINGDEPTH', 'EMAXHEADERSIZE', 'EMAXPARTCOUNT']);

/** The plain and the HTML texts of one place in the body, each with something to see in it. */
interface Body {
  plain: string[];
  html: string[];
}
/** Neighbouring texts of the body that are read by one reader. */
interface Piece {
  isHtml: boolean;
  texts: string[];
}

const SEEN = /[^\s\p{Default_Ignorable_Code_Point}]/u;

export async function readEmail({ bytes, limits, resume, emit }: ReadContext): Promise<Outcome> {
  const parsed = await parse(bytes);
  if (!parsed) return { code: 'too_large' };
  const { email, bodies } = parsed;
  const collect = new Collector({ emit, limits, resume });

  const { text, hidden: hiddenSigns } = seenSigns(email.subject ?? '');
  const subject = text.replace(/(?:[^\S\ufeff]|\p{Cc})+/gu, ' ').trim();
  if (hiddenSigns > 0) collect.notice({ code: 'hidden_text', page, count: hiddenSigns });
  if (SEEN.test(subject)) collect.line({ text: subject, role: 'heading', page });

  // The HTML body when it holds a table, else the plain one, else the HTML one.
  let preferHtml = true;
  if (bodies.some(({ plain }) => plain.length > 0)) {
    const tables = await tablesIn(
      bodies.flatMap(({ html }) => html),
      limits,
    );
    if (tables === null) return { code: 'too_large' };
    preferHtml = tables > 0;
  }

  const before = collect.numbers;
  let hidden = 0;
  for (const { isHtml, texts } of piecesOf(bodies, preferHtml)) {
    if (!isHtml) {
      for (const text of texts) await giveText(text, collect, limits);
      continue;
    }
    const given = await giveHtml(texts, collect, limits);
    if (!given) return { code: 'too_large' };
    hidden += given.hidden;
  }
  const after = collect.numbers;

  const { attachments, pictures, skipped } = attachmentsOf(email.attachments, limits);
  if (pictures > 0) collect.notice({ code: 'pictures_skipped', page, count: pictures });
  if (skipped > 0) collect.notice({ code: 'attachment_skipped', page, count: skipped });

  // The subject is a header: alone it makes no document.
  const hasBody = after.line > before.line || after.table > before.table || hidden > 0;
  if (!hasBody && attachments.length + skipped === 0) {
    return { code: email.headers.length === 0 ? 'corrupt' : 'empty' };
  }

  await collect.send();
  for (const attachment of attachments) await emit.attachment(attachment);
  const isEmpty = after.line === 1 && after.table === 1;
  await emit.page({ page, kind: isEmpty ? 'empty' : 'text', width: 0, height: 0 }, null);
}

/** The message and its bodies; null when it passes a limit of the parser. */
async function parse(bytes: Uint8Array): Promise<{ email: Email; bodies: Body[] } | null> {
  const { default: PostalMime } = await import('postal-mime');
  const parser = new PostalMime(OPTIONS);
  let email: Email;
  try {
    email = await parser.parse(await fromFirstHeader(bytes));
  } catch (error) {
    if (OVER_A_LIMIT.has((error as { code?: string }).code ?? '')) return null;
    throw error;
  }
  // Not in the parser's types: the text parts before it joins them. Its `text` and `html` turn
  // each kind into the other where one is missing, and HTML into text with what is hidden in it.
  const { textMap } = parser as unknown as {
    textMap: Map<unknown, Partial<Record<keyof Body, { value: string }[]>>>;
  };
  const seen = (parts: { value: string }[] = []) =>
    parts.map(({ value }) => value).filter((text) => SEEN.test(text));
  const bodies = [...textMap.values()].map(({ plain, html }) => ({
    plain: seen(plain),
    html: seen(html),
  }));
  return { email, bodies };
}

/**
 * The message as the parser needs it: in single bytes and in lines, with the first header at its
 * start. After a byte order mark or a blank line it takes the headers, and the HTML source with
 * what is hidden in it, for a plain body, while `kindOf` looks past both.
 */
async function fromFirstHeader(bytes: Uint8Array): Promise<Uint8Array> {
  let message = bytes;
  const [a, b, c] = bytes;
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    message = new TextEncoder().encode(decodeText(bytes).text);
  } else if (a === 0xef && b === 0xbb && c === 0xbf) message = bytes.subarray(3);
  // Lines that end with a carriage return alone are none to the parser, and `kindOf` knows them.
  if (!message.includes(10)) message = message.map((byte) => (byte === 13 ? 10 : byte));
  const start = message.findIndex((byte) => byte !== 32 && (byte < 9 || byte > 13));
  if (start <= 0) return message;
  // Without headers the blank line is the one before the body.
  const kind = await kindOf(message);
  return 'format' in kind && kind.format === 'eml' ? message.subarray(start) : message;
}

/** How many tables the reader of HTML finds in `html`; null when it is too large. */
async function tablesIn(html: string[], limits: DocLimits): Promise<number | null> {
  // A trial: nothing of what it gives is kept.
  const trial = new Collector({ emit: { part: async () => {} }, limits, resume: null });
  const given = await giveHtml(html, trial, limits);
  return given?.tables ?? null;
}

/** The body in its order: of each place the kind that is preferred, or the one it has. */
function piecesOf(bodies: Body[], preferHtml: boolean): Piece[] {
  const pieces: Piece[] = [];
  for (const { plain, html } of bodies) {
    const isHtml = html.length > 0 && (preferHtml || plain.length === 0);
    const texts = isHtml ? html : plain;
    if (texts.length === 0) continue;
    const last = pieces.at(-1);
    // Neighbours of one kind go to the reader together: a table's name is then used only once.
    if (last?.isHtml === isHtml) last.texts.push(...texts);
    else pieces.push({ isHtml, texts: [...texts] });
  }
  return pieces;
}

/** The attachments that are handed on, in their order, and how many of the others are what. */
function attachmentsOf(
  all: Attachment[],
  { maxBytes }: DocLimits,
): { attachments: DocAttachment[]; pictures: number; skipped: number } {
  const attachments: DocAttachment[] = [];
  let pictures = 0;
  let skipped = 0;
  let size = 0;
  for (const { filename, mimeType, related, content } of all) {
    const mediaType = mediaTypeOf(mimeType);
    // A picture that the HTML shows inside of the body.
    if (related && mediaType.startsWith('image/')) {
      pictures++;
      continue;
    }
    const bytes = new Uint8Array(content as ArrayBuffer);
    if (attachments.length === MAX_ATTACHMENTS || size + bytes.length > maxBytes) {
      skipped++;
      continue;
    }
    size += bytes.length;
    const name = nameOf(filename) || `attachment_${attachments.length + 1}`;
    attachments.push({ name, mediaType, bytes });
  }
  return { attachments, pictures, skipped };
}

/** The name of a file without its path, control characters, line ends and signs that show nothing;
 * '' when none is left. */
function nameOf(filename: string | null): string {
  const name = seenSigns(filename ?? '')
    .text.replace(/^.*[/\\]/s, '')
    .replace(/[\p{Cc}\u2028\u2029]/gu, '')
    .trim()
    .slice(0, MAX_NAME)
    // Half of a pair.
    .replace(/[\ud800-\udbff]$/, '')
    .trim();
  return name === '.' || name === '..' ? '' : name;
}

/** In lower case and without parameters. */
function mediaTypeOf(mimeType: string): string {
  const type = (mimeType.split(';')[0] as string).trim().toLowerCase();
  const known = type.length <= MAX_NAME && /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/.test(type);
  return known ? type : 'application/octet-stream';
}
