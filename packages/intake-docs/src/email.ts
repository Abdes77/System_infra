// The reader of an e-mail (docs/design/part-40-documents.md 10.1, Q40.406): its subject, its body
// as lines and found tables, and its attachments with their bytes. Nothing the message points at is
// fetched, and no attachment is opened.
import type { Attachment, Email, PostalMimeOptions } from 'postal-mime';
import { Collector } from './collect.ts';
import { giveHtml } from './html.ts';
import type { DocLimits } from './limits.ts';
import type { Outcome } from './process/entry.ts';
import type { ReadContext } from './reader.ts';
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

/** The plain and the HTML text of one place in the body; '' when it has none. */
interface Body {
  plain: string;
  html: string;
}
/** A piece of the body that is read. */
interface Piece {
  isHtml: boolean;
  text: string;
}

const SEEN = /\S/;

export async function readEmail({ bytes, limits, resume, emit }: ReadContext): Promise<Outcome> {
  const parsed = await parse(bytes);
  if (!parsed) return { code: 'too_large' };
  const { email, bodies } = parsed;
  const collect = new Collector({ emit, limits, resume });

  const subject = (email.subject ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (/[^\s\p{Default_Ignorable_Code_Point}]/u.test(subject)) {
    collect.line({ text: subject, role: 'heading', page });
  }

  // The HTML body when it holds a table, else the plain one, else the HTML one.
  let preferHtml = true;
  if (bodies.some(({ plain }) => SEEN.test(plain))) {
    const tables = await tablesIn(bodies.map(({ html }) => html).join('\n'), limits);
    if (tables === null) return { code: 'too_large' };
    preferHtml = tables > 0;
  }

  const before = collect.numbers;
  let hidden = 0;
  for (const { isHtml, text } of piecesOf(bodies, preferHtml)) {
    if (!isHtml) {
      await giveText(text, collect, limits);
      continue;
    }
    const given = await giveHtml(text, collect, limits);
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
  // With a byte order mark the first header would not be seen as one.
  const marked = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let email: Email;
  try {
    email = await parser.parse(marked ? bytes.subarray(3) : bytes);
  } catch (error) {
    if (OVER_A_LIMIT.has((error as { code?: string }).code ?? '')) return null;
    throw error;
  }
  // Not in the parser's types: the text parts before it joins them. Its `text` and `html` turn
  // each kind into the other where one is missing, and HTML into text with what is hidden in it.
  const { textMap } = parser as unknown as {
    textMap: Map<unknown, Partial<Record<keyof Body, { value: string }[]>>>;
  };
  const join = (parts: { value: string }[] = []) => parts.map(({ value }) => value).join('\n');
  const bodies = [...textMap.values()].map(({ plain, html }) => ({
    plain: join(plain),
    html: join(html),
  }));
  return { email, bodies };
}

/** How many tables the reader of HTML finds in `html`; null when it is too large. */
async function tablesIn(html: string, limits: DocLimits): Promise<number | null> {
  if (!SEEN.test(html)) return 0;
  // A trial: nothing of what it gives is kept.
  const trial = new Collector({ emit: { part: async () => {} }, limits, resume: null });
  const given = await giveHtml(html, trial, limits);
  return given?.tables ?? null;
}

/** The body in its order: of each place the kind that is preferred, or the one it has. */
function piecesOf(bodies: Body[], preferHtml: boolean): Piece[] {
  const pieces: Piece[] = [];
  for (const { plain, html } of bodies) {
    const isHtml = SEEN.test(html) && (preferHtml || !SEEN.test(plain));
    const text = isHtml ? html : plain;
    if (!SEEN.test(text)) continue;
    const last = pieces.at(-1);
    // Neighbours of one kind are read as one: a table's name is then used only once.
    if (last?.isHtml === isHtml) last.text += `\n\n${text}`;
    else pieces.push({ isHtml, text });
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

/** The name of a file without its path, control characters and line ends; '' when none is left. */
function nameOf(filename: string | null): string {
  const name = (filename ?? '')
    .replace(/^.*[/\\]/s, '')
    .replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, '')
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
