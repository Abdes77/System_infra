// PDF renderer adapter (docs/design/part-10.md sections 2.10 and 4.1): a `BuiltDocument` becomes
// PDF bytes through Gotenberg's `/forms/chromium/convert/html` when PDF_RENDERER_URL is an
// http(s) address, or, locally and in tests, through a fake that keeps the HTML as one JSON file
// per call in FAKE_PDF_DIR (default .tmp/fake-pdf) and answers a small valid one-page PDF.
// A hosted environment (APP_ENV not development or test) without a renderer has none: `null`.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { BuiltDocument } from '@erp/print';

export interface RenderPdfInput {
  document: BuiltDocument;
  pdfa?: 'PDF/A-3b';
  embeds?: { name: string; contentType: string; bytes: Uint8Array }[];
  signal?: AbortSignal;
  /** Default 15,000. */
  timeoutMs?: number;
}

export interface RenderPdfResult {
  pdf: Uint8Array;
  pdfa: boolean;
  ms: number;
}

export type PdfRendererMode = 'gotenberg' | 'fake' | null;

export type PdfRendererErrorCode =
  | 'renderer_missing'
  | 'renderer_timeout'
  | 'renderer_refused'
  | 'renderer_failed';

/** A render that did not give a PDF. The message never holds the renderer's credentials. */
export class PdfRendererError extends Error {
  readonly code: PdfRendererErrorCode;
  constructor(code: PdfRendererErrorCode, message: string) {
    super(`pdf renderer: ${message}`);
    this.name = 'PdfRendererError';
    this.code = code;
  }
}

/** One document kept by the fake renderer. */
export interface FakePdf {
  html: string;
  headerHtml: string | null;
  footerHtml: string | null;
  at: string;
}

const DEFAULT_TIMEOUT_MS = 15_000;
/** An answer larger than this is cut off and counts as a failure. */
const MAX_ANSWER_BYTES = 50 * 1024 * 1024;
const GOTENBERG_ROUTE = '/forms/chromium/convert/html';

/** The environments that run only on a developer's machine or in CI (as billing/stripe.ts). */
const LOCAL_ENVS = new Set(['development', 'test']);
const isLocal = (): boolean => LOCAL_ENVS.has((process.env.APP_ENV ?? '').trim().toLowerCase());

const fakeDir = (): string => process.env.FAKE_PDF_DIR || '.tmp/fake-pdf';

/** The renderer's address when PDF_RENDERER_URL is an http or https address, else null. */
function rendererUrl(value: string): URL | null {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** Read on every call: `gotenberg`, `fake` (local only) or null (no renderer). */
export function pdfRendererMode(): PdfRendererMode {
  const value = (process.env.PDF_RENDERER_URL ?? '').trim();
  if (value === '' || value === 'fake') return isLocal() ? 'fake' : null;
  return rendererUrl(value) ? 'gotenberg' : null;
}

/** Renders the document; throws `PdfRendererError`. */
export async function renderPdf(input: RenderPdfInput): Promise<RenderPdfResult> {
  const mode = pdfRendererMode();
  if (mode === null) {
    throw new PdfRendererError('renderer_missing', 'no renderer is configured');
  }
  const started = performance.now();
  if (mode === 'fake') {
    if (input.signal?.aborted) throw new PdfRendererError('renderer_failed', 'aborted by caller');
    const pdf = await renderFake(input.document);
    return { pdf, pdfa: false, ms: Math.round(performance.now() - started) };
  }
  const value = (process.env.PDF_RENDERER_URL ?? '').trim();
  const { pdf, pdfa } = await renderGotenberg(rendererUrl(value) as URL, input);
  return { pdf, pdfa, ms: Math.round(performance.now() - started) };
}

// ---------- Gotenberg ----------

const mm = (n: number): string => `${Number(n.toFixed(3))}mm`;

/** The multipart form of one render (Gotenberg 8, Chromium HTML route). */
function gotenbergForm(input: RenderPdfInput): FormData {
  const doc = input.document;
  const form = new FormData();
  const html = (text: string, name: string) =>
    form.append('files', new Blob([text], { type: 'text/html' }), name);
  html(doc.html, 'index.html');
  if (doc.headerHtml !== null) html(doc.headerHtml, 'header.html');
  if (doc.footerHtml !== null) html(doc.footerHtml, 'footer.html');
  form.append('paperWidth', mm(doc.paper.widthMm));
  form.append('paperHeight', mm(doc.paper.heightMm));
  const m = doc.paper.marginsMm;
  form.append('marginTop', mm(m.top));
  form.append('marginBottom', mm(m.bottom));
  const [startSide, endSide] = doc.dir === 'rtl' ? ['Right', 'Left'] : ['Left', 'Right'];
  // The renderer's form field names for the side margins: 'margin' + the physical side.
  form.append(`margin${startSide}`, mm(m.start));
  form.append(`margin${endSide}`, mm(m.end));
  form.append('landscape', String(doc.paper.landscape));
  form.append('printBackground', 'true');
  form.append('preferCssPageSize', 'false');
  if (input.pdfa !== undefined) form.append('pdfa', input.pdfa);
  for (const embed of input.embeds ?? []) {
    form.append(
      'embeds',
      new Blob([embed.bytes as Uint8Array<ArrayBuffer>], { type: embed.contentType }),
      embed.name,
    );
  }
  return form;
}

/** A short, safe description of a fetch failure (no address, no header). */
function reasonOf(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  const code = typeof cause?.code === 'string' ? cause.code : null;
  const name = error instanceof Error ? error.name : 'Error';
  return code ? `${name} ${code}` : name;
}

async function renderGotenberg(
  url: URL,
  input: RenderPdfInput,
): Promise<{ pdf: Uint8Array; pdfa: boolean }> {
  const timeoutMs =
    typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
      ? input.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
  const failure = (error: unknown, during: string): PdfRendererError => {
    if (input.signal?.aborted) return new PdfRendererError('renderer_failed', 'aborted by caller');
    if (timeout.aborted) {
      return new PdfRendererError('renderer_timeout', `no answer within ${timeoutMs} ms`);
    }
    return new PdfRendererError('renderer_failed', `${during} failed (${reasonOf(error)})`);
  };

  const headers: Record<string, string> = {};
  const auth = process.env.PDF_RENDERER_AUTH;
  if (auth) headers.authorization = `Basic ${Buffer.from(auth, 'utf8').toString('base64')}`;
  const endpoint = `${url.href.replace(/\/+$/, '')}${GOTENBERG_ROUTE}`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: gotenbergForm(input),
      signal,
      redirect: 'error',
    });
  } catch (error) {
    throw failure(error, 'the request');
  }

  const status = response.status;
  if (status < 200 || status > 299) {
    await response.body?.cancel().catch(() => {});
    if (status >= 400 && status <= 499) {
      throw new PdfRendererError(
        'renderer_refused',
        `the renderer refused the document (${status})`,
      );
    }
    throw new PdfRendererError('renderer_failed', `the renderer answered ${status}`);
  }
  const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/pdf') {
    await response.body?.cancel().catch(() => {});
    throw new PdfRendererError(
      'renderer_failed',
      'the renderer answered something other than a PDF',
    );
  }
  const pdf = await readLimited(response, failure);
  const confirmed = (response.headers.get('x-standin-pdfa') ?? '').trim().toLowerCase() !== 'no';
  return { pdf, pdfa: input.pdfa !== undefined && confirmed };
}

/** The answer's bytes, at most `MAX_ANSWER_BYTES`. */
async function readLimited(
  response: Response,
  failure: (error: unknown, during: string) => PdfRendererError,
): Promise<Uint8Array> {
  const tooLarge = () =>
    new PdfRendererError('renderer_failed', `the answer is larger than ${MAX_ANSWER_BYTES} bytes`);
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_ANSWER_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_ANSWER_BYTES) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof PdfRendererError) throw error;
    throw failure(error, 'reading the answer');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

// ---------- the fake ----------

let fakeSequence = 0;

async function renderFake(doc: BuiltDocument): Promise<Uint8Array> {
  const dir = fakeDir();
  await mkdir(dir, { recursive: true });
  const kept: FakePdf = {
    html: doc.html,
    headerHtml: doc.headerHtml,
    footerHtml: doc.footerHtml,
    at: new Date().toISOString(),
  };
  fakeSequence = (fakeSequence + 1) % 1_000_000_000;
  const name = `${String(Date.now()).padStart(15, '0')}-${String(fakeSequence).padStart(9, '0')}-${randomUUID()}.json`;
  // Written under another name, then renamed: a reader never sees a half-written `.json` file.
  const part = join(dir, `${name}.part`);
  await writeFile(part, JSON.stringify(kept), 'utf8');
  await rename(part, join(dir, name));
  return fakePdf(doc);
}

/** The documents the fake kept, oldest first (tests and local use). */
export function readFakePdfs(): FakePdf[] {
  const dir = fakeDir();
  let names: string[];
  try {
    names = readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const out: FakePdf[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = readFileSync(join(dir, name), 'utf8');
    } catch (error) {
      // Another test run's prune of old files removed it after the listing.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    out.push(JSON.parse(text) as FakePdf);
  }
  return out;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '\u00a9',
  reg: '\u00ae',
  deg: '\u00b0',
  middot: '\u00b7',
  laquo: '\u00ab',
  raquo: '\u00bb',
  times: '\u00d7',
  eacute: '\u00e9',
  euro: '\u20ac',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return Object.hasOwn(ENTITIES, body.toLowerCase())
      ? (ENTITIES[body.toLowerCase()] as string)
      : whole;
  });
}

const BLOCK_TAGS =
  /^(p|div|br|hr|tr|li|ul|ol|dl|dt|dd|h[1-6]|table|thead|tbody|tfoot|caption|section|header|footer|main|article|figure|figcaption|blockquote|pre)$/i;

/** The visible text of a document, one entry per line (no style, title or script). */
function visibleLines(html: string): string[] {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|title|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g, (_tag, name: string) => {
      if (BLOCK_TAGS.test(name)) return '\n';
      return /^(td|th)$/i.test(name) ? ' ' : '';
    })
    .replace(/<![^>]*>/g, '');
  return decodeEntities(body)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '');
}

/** Latin-1 bytes of a line; other characters (and C0/C1 controls) become `?`. */
function latin1(line: string): Buffer {
  const bytes: number[] = [];
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0x3f;
    bytes.push(code < 0x20 || (code >= 0x7f && code < 0xa0) || code > 0xff ? 0x3f : code);
  }
  return Buffer.from(bytes);
}

const PT_PER_MM = 72 / 25.4;
const pt = (n: number): string => Number(n.toFixed(2)).toString();

/** A one-page PDF 1.4 in Helvetica showing the visible text of the document's body. */
function fakePdf(doc: BuiltDocument): Uint8Array {
  const p = doc.paper;
  const widthMm = p.landscape ? p.heightMm : p.widthMm;
  const heightMm = p.landscape ? p.widthMm : p.heightMm;
  const width = widthMm * PT_PER_MM;
  const height = heightMm * PT_PER_MM;
  const sideMm = doc.dir === 'rtl' ? p.marginsMm.end : p.marginsMm.start;
  const x = Math.max(0, sideMm) * PT_PER_MM;
  const y = Math.max(12, height - Math.max(0, p.marginsMm.top) * PT_PER_MM - 10);

  const content = ['BT', '/F1 10 Tf', '12 TL', `${pt(x)} ${pt(y)} Td`];
  visibleLines(doc.html).forEach((line, i) => {
    if (i > 0) content.push('T*');
    content.push(`<${latin1(line).toString('hex')}> Tj`);
  });
  content.push('ET', '');
  const stream = deflateSync(Buffer.from(content.join('\n'), 'latin1'));

  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 'latin1'),
    Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(width)} ${pt(height)}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,
      'latin1',
    ),
    Buffer.from(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      'latin1',
    ),
    Buffer.concat([
      Buffer.from(`<< /Length ${stream.byteLength} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
      stream,
      Buffer.from('\nendstream', 'latin1'),
    ]),
  ];

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let offset = parts[0]?.byteLength ?? 0;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(offset);
    const obj = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`, 'latin1'),
      body,
      Buffer.from('\nendobj\n', 'latin1'),
    ]);
    parts.push(obj);
    offset += obj.byteLength;
  });
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(offset),
    '%%EOF',
    '',
  ].join('\n');
  parts.push(Buffer.from(xref, 'latin1'));
  return new Uint8Array(Buffer.concat(parts));
}
