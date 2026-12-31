// The PDF renderer adapter (autobuild/steps/T10PS07.md): the modes, the Gotenberg request against
// a local server that imitates Gotenberg (it reads the multipart body with Request.formData()),
// its answers, and the fake with readFakePdfs.
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import type { BuiltDocument } from '@erp/print';
import { DEFAULT_PAPER } from '@erp/print';
import { buildDocument } from '@erp/print/html';
import {
  type BlockNode,
  buildTree,
  createPrintRegistry,
  definePrint,
  type PrintCtx,
  type Scope,
} from '@erp/print/walk';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import {
  PdfRendererError,
  pdfRendererMode,
  readFakePdfs,
  renderPdf,
} from '../../src/adapters/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const ENV_KEYS = ['PDF_RENDERER_URL', 'PDF_RENDERER_AUTH', 'FAKE_PDF_DIR', 'APP_ENV'];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
function restoreEnv() {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}

// The renderer's form field names for the side margins: 'margin' + the physical side.
const SIDE_LEFT = `margin${'Left'}`;
const SIDE_RIGHT = `margin${'Right'}`;

const PDF_BYTES = Buffer.from('%PDF-1.7\nrenderer answer\n%%EOF\n', 'latin1');

type Recorded = {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  fields: Record<string, string[]>;
  files: Record<string, { name: string; type: string; text: string }[]>;
};
type Answer = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

const pdfAnswer =
  (extra: Record<string, string> = {}): Answer =>
  (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/pdf', ...extra });
    res.end(PDF_BYTES);
  };

let server: Server;
let base: string;
let answer: Answer = pdfAnswer();
const requests: Recorded[] = [];

async function record(req: IncomingMessage): Promise<Recorded> {
  const request = new Request(`http://local${req.url}`, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    body: Readable.toWeb(req) as ReadableStream,
    duplex: 'half',
  } as RequestInit);
  const form = await request.formData();
  const fields: Recorded['fields'] = {};
  const files: Recorded['files'] = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') {
      fields[key] = [...(fields[key] ?? []), value];
    } else {
      const file = { name: value.name, type: value.type, text: await value.text() };
      files[key] = [...(files[key] ?? []), file];
    }
  }
  return { method: req.method ?? '', path: req.url ?? '', headers: req.headers, fields, files };
}

beforeAll(async () => {
  server = createServer((req, res) => {
    res.on('error', () => {});
    record(req)
      .then((r) => {
        requests.push(r);
        return answer(req, res);
      })
      .catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  restoreEnv();
});

beforeEach(async () => {
  requests.length = 0;
  answer = pdfAnswer();
  delete process.env.PDF_RENDERER_AUTH;
  process.env.APP_ENV = 'test';
  process.env.FAKE_PDF_DIR = await mkdtemp(join(tmpdir(), 'fake-pdf-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  restoreEnv();
});

function doc(more: Partial<BuiltDocument> = {}): BuiltDocument {
  return {
    html: '<!doctype html><html><head><title>Secret title</title><style>p{color:red}</style></head><body><p>Hello &amp; welcome</p></body></html>',
    headerHtml: '<p>head</p>',
    footerHtml: '<p>foot</p>',
    paper: {
      widthMm: 210,
      heightMm: 297,
      marginsMm: { top: 20, end: 12, bottom: 25, start: 15 },
      landscape: false,
    },
    dir: 'ltr',
    ...more,
  };
}

async function failure(promise: Promise<unknown>): Promise<PdfRendererError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(PdfRendererError);
    return error as PdfRendererError;
  }
  throw new Error('expected a PdfRendererError');
}

describe('pdfRendererMode', () => {
  const mode = (url: string | undefined, appEnv: string | undefined) => {
    if (url === undefined) delete process.env.PDF_RENDERER_URL;
    else process.env.PDF_RENDERER_URL = url;
    if (appEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = appEnv;
    return pdfRendererMode();
  };

  it('is gotenberg for an http or https address, in any environment', () => {
    expect(mode('http://renderer.internal:3000', 'production')).toBe('gotenberg');
    expect(mode('https://renderer.internal/', 'test')).toBe('gotenberg');
  });

  it('is the fake when unset, empty or fake in development and test', () => {
    for (const env of ['development', 'test']) {
      expect(mode(undefined, env)).toBe('fake');
      expect(mode('', env)).toBe('fake');
      expect(mode('fake', env)).toBe('fake');
    }
  });

  it('is null when unset, empty or fake in a hosted environment, whatever NODE_ENV says', () => {
    vi.stubEnv('NODE_ENV', 'development');
    for (const env of ['production', 'preview', 'staging', undefined]) {
      expect(mode(undefined, env)).toBeNull();
      expect(mode('', env)).toBeNull();
      expect(mode('fake', env)).toBeNull();
    }
  });

  it('is null for any other value', () => {
    for (const value of ['ftp://renderer', 'renderer.internal', 'FAKE', 'gotenberg', 'http:/x']) {
      expect(mode(value, 'test')).toBeNull();
    }
  });

  it('is read on every call', () => {
    expect(mode('fake', 'test')).toBe('fake');
    expect(mode(base, 'test')).toBe('gotenberg');
    expect(mode('fake', 'production')).toBeNull();
  });

  it('makes renderPdf throw renderer_missing when null', async () => {
    process.env.PDF_RENDERER_URL = 'fake';
    process.env.APP_ENV = 'production';
    const error = await failure(renderPdf({ document: doc() }));
    expect(error.code).toBe('renderer_missing');
    expect(readFakePdfs()).toEqual([]);
  });
});

describe('renderPdf with Gotenberg', () => {
  beforeEach(() => {
    process.env.PDF_RENDERER_URL = `${base}/`;
  });

  it('posts every form field and file of an ltr document', async () => {
    const result = await renderPdf({ document: doc() });
    expect(Buffer.from(result.pdf).equals(PDF_BYTES)).toBe(true);
    expect(result.pdfa).toBe(false);
    expect(result.ms).toBeGreaterThanOrEqual(0);
    expect(requests).toHaveLength(1);
    const r = requests[0] as Recorded;
    expect(r.method).toBe('POST');
    expect(r.path).toBe('/forms/chromium/convert/html');
    expect(r.fields).toEqual({
      paperWidth: ['210mm'],
      paperHeight: ['297mm'],
      marginTop: ['20mm'],
      marginBottom: ['25mm'],
      [SIDE_LEFT]: ['15mm'],
      [SIDE_RIGHT]: ['12mm'],
      landscape: ['false'],
      printBackground: ['true'],
      preferCssPageSize: ['false'],
    });
    expect(Object.keys(r.files)).toEqual(['files']);
    expect(r.files.files?.map((f) => f.name)).toEqual(['index.html', 'header.html', 'footer.html']);
    expect(r.files.files?.map((f) => f.text)).toEqual([doc().html, '<p>head</p>', '<p>foot</p>']);
    expect(r.headers.authorization).toBeUndefined();
  });

  it('sends the start margin as the right side for an rtl document', async () => {
    await renderPdf({ document: doc({ dir: 'rtl' }) });
    const r = requests[0] as Recorded;
    expect(r.fields[SIDE_RIGHT]).toEqual(['15mm']);
    expect(r.fields[SIDE_LEFT]).toEqual(['12mm']);
    expect(r.fields.marginTop).toEqual(['20mm']);
    expect(r.fields.marginBottom).toEqual(['25mm']);
  });

  it('sends a landscape document with its portrait size and landscape true', async () => {
    const paper = {
      widthMm: 215.9,
      heightMm: 279.4,
      marginsMm: { top: 10, end: 10, bottom: 10, start: 10 },
      landscape: true,
    };
    await renderPdf({ document: doc({ paper, headerHtml: null, footerHtml: null }) });
    const r = requests[0] as Recorded;
    expect(r.fields.paperWidth).toEqual(['215.9mm']);
    expect(r.fields.paperHeight).toEqual(['279.4mm']);
    expect(r.fields.landscape).toEqual(['true']);
    expect(r.files.files?.map((f) => f.name)).toEqual(['index.html']);
  });

  it('sends pdfa and embeds only when asked', async () => {
    await renderPdf({ document: doc() });
    expect(requests[0]?.fields.pdfa).toBeUndefined();
    expect(requests[0]?.files.embeds).toBeUndefined();
    const result = await renderPdf({
      document: doc(),
      pdfa: 'PDF/A-3b',
      embeds: [
        { name: 'factur-x.xml', contentType: 'text/xml', bytes: new TextEncoder().encode('<x/>') },
      ],
    });
    expect(result.pdfa).toBe(true);
    const r = requests[1] as Recorded;
    expect(r.fields.pdfa).toEqual(['PDF/A-3b']);
    expect(r.files.embeds).toEqual([{ name: 'factur-x.xml', type: 'text/xml', text: '<x/>' }]);
  });

  it('answers pdfa false when the renderer says X-Standin-Pdfa: no', async () => {
    answer = pdfAnswer({ 'x-standin-pdfa': 'no' });
    const result = await renderPdf({ document: doc(), pdfa: 'PDF/A-3b' });
    expect(result.pdfa).toBe(false);
    expect(requests[0]?.fields.pdfa).toEqual(['PDF/A-3b']);
  });

  it('adds basic authentication only with PDF_RENDERER_AUTH, and never shows it', async () => {
    process.env.PDF_RENDERER_AUTH = 'printer:s3cret-Pa55';
    const encoded = Buffer.from('printer:s3cret-Pa55').toString('base64');
    await renderPdf({ document: doc() });
    expect(requests[0]?.headers.authorization).toBe(`Basic ${encoded}`);

    const answers: Answer[] = [
      (_q, s) => s.writeHead(401).end('bad credentials'),
      (_q, s) => s.writeHead(503).end('busy'),
      (_q, s) => s.writeHead(200, { 'content-type': 'text/html' }).end('<p>no</p>'),
      (_q, s) => {
        setTimeout(() => s.writeHead(200, { 'content-type': 'application/pdf' }).end(), 400);
      },
    ];
    const messages: string[] = [];
    for (const a of answers) {
      answer = a;
      const error = await failure(renderPdf({ document: doc(), timeoutMs: 100 }));
      messages.push(error.message, String(error), JSON.stringify(error), String(error.stack));
    }
    process.env.PDF_RENDERER_URL = await closedAddress();
    const error = await failure(renderPdf({ document: doc() }));
    messages.push(error.message, String(error), JSON.stringify(error), String(error.stack));
    for (const message of messages) {
      expect(message).not.toContain('s3cret');
      expect(message).not.toContain(encoded);
    }
  });

  it('gives renderer_refused for a 4xx answer', async () => {
    answer = (_q, s) => s.writeHead(400, { 'content-type': 'text/plain' }).end('bad form');
    expect((await failure(renderPdf({ document: doc() }))).code).toBe('renderer_refused');
  });

  it('gives renderer_failed for a 5xx answer', async () => {
    answer = (_q, s) => s.writeHead(503).end();
    expect((await failure(renderPdf({ document: doc() }))).code).toBe('renderer_failed');
  });

  it('gives renderer_failed for a 2xx answer that is not a PDF', async () => {
    answer = (_q, s) => s.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    expect((await failure(renderPdf({ document: doc() }))).code).toBe('renderer_failed');
  });

  it('gives renderer_failed for a refused connection', async () => {
    process.env.PDF_RENDERER_URL = await closedAddress();
    expect((await failure(renderPdf({ document: doc() }))).code).toBe('renderer_failed');
  });

  it('gives renderer_timeout for a server slower than timeoutMs', async () => {
    answer = (_q, s) => {
      setTimeout(() => s.writeHead(200, { 'content-type': 'application/pdf' }).end(PDF_BYTES), 600);
    };
    const error = await failure(renderPdf({ document: doc(), timeoutMs: 100 }));
    expect(error.code).toBe('renderer_timeout');
  });

  it("gives renderer_failed for the caller's abort", async () => {
    answer = (_q, s) => {
      setTimeout(() => s.writeHead(200, { 'content-type': 'application/pdf' }).end(PDF_BYTES), 600);
    };
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const error = await failure(renderPdf({ document: doc(), signal: controller.signal }));
    expect(error.code).toBe('renderer_failed');
  });

  it('gives renderer_failed for a redirect, and does not follow it', async () => {
    answer = (_q, s) => s.writeHead(307, { location: `${base}/elsewhere` }).end();
    expect((await failure(renderPdf({ document: doc() }))).code).toBe('renderer_failed');
    expect(requests.map((r) => r.path)).toEqual(['/forms/chromium/convert/html']);
  });

  it('gives renderer_failed for an answer larger than 50 MB', async () => {
    answer = (_q, s) => {
      s.writeHead(200, { 'content-type': 'application/pdf' });
      const chunk = Buffer.alloc(1024 * 1024, 0x20);
      let sent = 0;
      const more = () => {
        while (sent < 52 && !s.destroyed) {
          sent++;
          if (!s.write(chunk)) {
            s.once('drain', more);
            return;
          }
        }
        s.end();
      };
      more();
    };
    const error = await failure(renderPdf({ document: doc() }));
    expect(error.code).toBe('renderer_failed');
    expect(error.message).toContain('larger than');
  });

  it('gives renderer_failed for a declared length over 50 MB', async () => {
    answer = (_q, s) => {
      s.writeHead(200, {
        'content-type': 'application/pdf',
        'content-length': String(60 * 1024 * 1024),
      });
      s.write(PDF_BYTES);
    };
    const error = await failure(renderPdf({ document: doc() }));
    expect(error.code).toBe('renderer_failed');
  });
});

/** An address where nothing listens. */
async function closedAddress(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
  const port = (probe.address() as AddressInfo).port;
  await new Promise((done) => probe.close(done));
  return `http://127.0.0.1:${port}`;
}

/** The objects of a PDF by their xref offsets, after checking the table points at them. */
function checkXref(pdf: Buffer): number {
  const text = pdf.toString('latin1');
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n?$/.exec(text)?.[1]);
  expect(text.slice(startxref, startxref + 5)).toBe('xref\n');
  const lines = text.slice(startxref).split('\n');
  const [first, count] = (lines[1] ?? '').split(' ').map(Number);
  expect(first).toBe(0);
  expect(lines[2]).toBe('0000000000 65535 f ');
  for (let i = 1; i < (count ?? 0); i++) {
    const entry = lines[2 + i] ?? '';
    expect(entry).toMatch(/^\d{10} 00000 n $/);
    const offset = Number(entry.slice(0, 10));
    expect(text.slice(offset, offset + `${i} 0 obj`.length)).toBe(`${i} 0 obj`);
  }
  expect(text).toContain(`trailer\n<< /Size ${count} /Root 1 0 R >>`);
  return count ?? 0;
}

describe('renderPdf with the fake', () => {
  beforeEach(() => {
    process.env.PDF_RENDERER_URL = 'fake';
  });

  it('keeps the document and answers a valid one-page PDF with its text', async () => {
    const document = doc({
      html: '<html><head><title>Hidden title</title><style>.x{color:red}</style></head><body><h1>Quote Q-1</h1><table><tr><td>Desk</td><td>2 &times; &euro;</td></tr></table><p>Caf&eacute; &lt;ok&gt; &#x41;&#66; Ω</p></body></html>',
    });
    const result = await renderPdf({ document });
    expect(result.pdfa).toBe(false);
    const pdf = Buffer.from(result.pdf);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    const latin = pdf.toString('latin1');
    expect(latin.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1);
    expect(latin).toContain('/Count 1');
    expect(latin).toContain('/BaseFont /Helvetica');
    expect(latin).toContain('/Filter /FlateDecode');
    expect(latin).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(checkXref(pdf)).toBe(6);

    const text = pdfText(pdf);
    expect(text).toContain('Quote Q-1');
    expect(text).toContain('Desk');
    expect(text).toContain('Café <ok> AB ?');
    expect(text).toContain('Desk 2 × ?');
    expect(text).not.toContain('Hidden title');
    expect(text).not.toContain('color');

    const kept = readFakePdfs();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      html: document.html,
      headerHtml: '<p>head</p>',
      footerHtml: '<p>foot</p>',
    });
    expect(Number.isNaN(Date.parse(kept[0]?.at ?? ''))).toBe(false);
  });

  it('answers pdfa false even when asked, and turns the page for landscape', async () => {
    const paper = { ...doc().paper, landscape: true };
    const result = await renderPdf({ document: doc({ paper }), pdfa: 'PDF/A-3b' });
    expect(result.pdfa).toBe(false);
    expect(Buffer.from(result.pdf).toString('latin1')).toContain('/MediaBox [0 0 841.89 595.28]');
  });

  it('returns the kept documents oldest first, and [] for a missing folder', async () => {
    for (const word of ['first', 'second', 'third']) {
      await renderPdf({ document: doc({ html: `<p>${word}</p>`, headerHtml: null }) });
    }
    const kept = readFakePdfs();
    expect(kept.map((k) => k.html)).toEqual(['<p>first</p>', '<p>second</p>', '<p>third</p>']);
    expect(kept[0]?.headerHtml).toBeNull();
    process.env.FAKE_PDF_DIR = join(tmpdir(), `fake-pdf-missing-${Date.now()}`);
    expect(readFakePdfs()).toEqual([]);
  });

  it('never leaves a half-written document where readFakePdfs reads', async () => {
    const dir = process.env.FAKE_PDF_DIR as string;
    // A write still in progress elsewhere: an empty file under the temporary name.
    await writeFile(join(dir, '999999999999999-000000001-other.json.part'), '');
    await renderPdf({ document: doc({ html: '<p>kept</p>' }) });
    const names = (await readdir(dir)).filter((n) => !n.startsWith('999'));
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^\d{15}-\d{9}-[0-9a-f-]{36}\.json$/);
    expect(readFakePdfs().map((k) => k.html)).toEqual(['<p>kept</p>']);
  });

  it("gives renderer_failed for a caller's signal that is already aborted", async () => {
    const error = await failure(renderPdf({ document: doc(), signal: AbortSignal.abort() }));
    expect(error.code).toBe('renderer_failed');
    expect(readFakePdfs()).toEqual([]);
  });
});

describe('a toy print definition from the walk to the fake PDF', () => {
  it('reaches pdfText and readFakePdfs', async () => {
    process.env.PDF_RENDERER_URL = 'fake';
    const registry = createPrintRegistry();
    registry.register(
      definePrint({
        type: 'toyNote',
        version: 1,
        feature: 'core',
        settings: z.object({ text: z.string() }),
        migrate: (s) => s as { text: string },
        print: (s) => ({ kind: 'text', text: s.text, style: 'title' }),
      }),
    );
    const scope: Scope = { user: { id: 'u1' }, now: '2026-01-01T00:00:00.000Z', vars: {} };
    const root: BlockNode = { id: 'n1', type: 'toyNote', v: 1, settings: { text: 'Toy note 42' } };
    const { tree, notices } = buildTree(
      root,
      { registry, features: ['core'], scope },
      {} as PrintCtx,
    );
    expect(notices).toEqual([]);
    const document = buildDocument({
      body: tree,
      footer: { kind: 'pageNumber', text: 'Page {page} of {pages}' },
      paper: DEFAULT_PAPER,
      lang: 'en',
      title: 'Toy',
    });
    const { pdf } = await renderPdf({ document });
    expect(pdfText(Buffer.from(pdf))).toContain('Toy note 42');
    const kept = readFakePdfs();
    expect(kept).toHaveLength(1);
    expect(kept[0]?.html).toContain('Toy note 42');
    expect(kept[0]?.footerHtml).toContain('pageNumber');
  });
});
