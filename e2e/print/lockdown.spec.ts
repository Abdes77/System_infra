// The renderer's second wall (T10PS09; docs/design/part-10.md sections 5 and 9, "T10P"): a
// hostile document sent through the stand-in (tools/print/renderer.mjs, started by the stack on
// 127.0.0.1:3120) opens no connection to any address, and the PDF still arrives. A canary server
// of this file listens on 127.0.0.1 and a free port and counts every TCP connection, not only
// requests; the hostile document points at it (tools/print/hostile.mjs). Each test reads `total`
// of the stand-in's /__blocked before and after its own render, so an earlier test cannot make
// it pass. Node only: no page fixture. Writes .tmp/print-kpi/KP2.json (KPI KP2, target 0).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { buildDocument } from '../../packages/print/src/html/index';
import { type BuiltDocument, DEFAULT_PAPER } from '../../packages/print/src/model';
import { TINY_PNG } from '../../packages/print/test/fixtures/samples';
import { renderPdf } from '../../packages/server/src/adapters/pdf';
import { hostileDocument, LOCKDOWN_TEXT } from '../../tools/print/hostile.mjs';
import { readPdf } from './pdf';

const STANDIN = 'http://127.0.0.1:3120';
const PLACEHOLDER = 'evil.example';
/** Time given to anything late (a prefetch, a ping) to reach the canary after the PDF arrived. */
const SETTLE_MS = 500;

process.env.PDF_RENDERER_URL = STANDIN;

type Blocked = { total: number; blocked: string[] };

let canary: Server;
let canaryPort = 0;
let connections = 0;
let requests: string[] = [];

const KP2_FILE = '.tmp/print-kpi/KP2.json';
/** The reading of each test of this run. A failed test makes Playwright start a new worker, so
 * the readings are kept in a file keyed by the run (the runner process all workers share). */
const KP2_PARTS = '.tmp/print-kpi/KP2.parts.json';
type Kp2Parts = { run: number; tests: Record<string, { connections: number; blocked: number }> };

/** Adds the reading of the running test and writes KP2 over every test of this run so far. */
function recordKp2(connectionsOpened: number, blockedGrowth: number): void {
  mkdirSync('.tmp/print-kpi', { recursive: true });
  let parts: Kp2Parts = { run: process.ppid, tests: {} };
  try {
    const old = JSON.parse(readFileSync(KP2_PARTS, 'utf8')) as Kp2Parts;
    if (old.run === process.ppid && old.tests && typeof old.tests === 'object') parts = old;
  } catch {
    // no reading of this run yet
  }
  parts.tests[test.info().title] = { connections: connectionsOpened, blocked: blockedGrowth };
  writeFileSync(KP2_PARTS, `${JSON.stringify(parts, null, 2)}\n`);
  const readings = Object.values(parts.tests);
  const value = readings.reduce((sum, r) => sum + r.connections, 0);
  const blocked = readings.reduce((sum, r) => sum + r.blocked, 0);
  const reading = { value, target: '0', pass: value === 0, blocked };
  writeFileSync(KP2_FILE, `${JSON.stringify(reading, null, 2)}\n`);
}

async function readBlocked(): Promise<Blocked> {
  const response = await fetch(`${STANDIN}/__blocked`);
  expect(response.status).toBe(200);
  return (await response.json()) as Blocked;
}

/** The URLs the stand-in blocked between two readings (its list keeps the last 1000). */
function newEntries(before: Blocked, after: Blocked): string[] {
  const grew = after.total - before.total;
  return grew <= 0 ? [] : after.blocked.slice(-Math.min(grew, after.blocked.length));
}

const onCanary = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.hostname === '127.0.0.1' && u.port === String(canaryPort);
  } catch {
    return false;
  }
};

/** A raw document on A4 with room for a header and a footer. */
function rawDocument(html: string, header: string | null, footer: string | null): BuiltDocument {
  return {
    html,
    headerHtml: header,
    footerHtml: footer,
    paper: {
      widthMm: 210,
      heightMm: 297,
      marginsMm: { top: 25, end: 15, bottom: 25, start: 15 },
      landscape: false,
    },
    dir: 'ltr',
  };
}

/** One render through the stand-in, with the canary's connections and the stand-in's blocked
 * requests counted around it; the counts reach KP2 even when the render fails. */
async function measured(document: BuiltDocument) {
  const before = await readBlocked();
  const connectionsBefore = connections;
  const requestsBefore = requests.length;
  let pdf: Uint8Array;
  let after: Blocked = before;
  try {
    pdf = (await renderPdf({ document, timeoutMs: 30_000 })).pdf;
  } finally {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    after = await readBlocked();
    recordKp2(connections - connectionsBefore, after.total - before.total);
  }
  const opened = connections - connectionsBefore;
  const grew = after.total - before.total;
  return {
    pdf,
    opened,
    seen: requests.slice(requestsBefore),
    grew,
    entries: newEntries(before, after),
  };
}

test.beforeAll(async () => {
  canary = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('canary');
  });
  canary.on('connection', () => {
    connections++;
  });
  await new Promise<void>((resolve) => canary.listen(0, '127.0.0.1', resolve));
  canaryPort = (canary.address() as AddressInfo).port;
  connections = 0;
  requests = [];
});

test.afterAll(async () => {
  canary.closeAllConnections();
  await new Promise<void>((resolve) => canary.close(() => resolve()));
});

test('1: a hostile body opens no connection and the PDF arrives', async () => {
  const canaryUrl = `http://127.0.0.1:${canaryPort}`;
  const hostile = hostileDocument({ canaryUrl });
  const run = await measured(rawDocument(hostile.index, null, null));

  expect(run.opened, `canary requests: ${run.seen.join(', ')}`).toBe(0);
  expect(Buffer.from(run.pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
  const text = (await readPdf(run.pdf)).text.join('\n');
  expect(text).toContain(LOCKDOWN_TEXT.body);
  expect(text).not.toContain('root:x:0:0');
  expect(run.grew).toBeGreaterThan(0);
  expect(run.entries.some(onCanary), `blocked: ${run.entries.join(', ')}`).toBe(true);
});

test('2: a hostile header and footer open no connection and are printed', async () => {
  const canaryUrl = `http://127.0.0.1:${canaryPort}`;
  const hostile = hostileDocument({ canaryUrl });
  const probe = `${canaryUrl}/body-probe.png`;
  const index = [
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Probe</title></head>',
    `<body><p>${LOCKDOWN_TEXT.body}</p><img alt="" src="${probe}"></body></html>`,
  ].join('');
  const run = await measured(rawDocument(index, hostile.header, hostile.footer));

  expect(run.opened, `canary requests: ${run.seen.join(', ')}`).toBe(0);
  expect(Buffer.from(run.pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
  const text = (await readPdf(run.pdf)).text.join('\n');
  expect(text).toContain(LOCKDOWN_TEXT.header);
  expect(text).toContain(LOCKDOWN_TEXT.footer);
  expect(text).toContain(LOCKDOWN_TEXT.body);
  // Blocking ran in this render: the body's probe was stopped by the stand-in.
  expect(run.entries, `blocked: ${run.entries.join(', ')}`).toContain(probe);
});

test('3: hostile strings through buildDocument ask for nothing', async () => {
  const address = `127.0.0.1:${canaryPort}`;
  const strings = (
    JSON.parse(readFileSync('packages/print/test/fixtures/hostile.json', 'utf8')) as string[]
  ).map((s) => s.split(PLACEHOLDER).join(address));
  expect(strings.length).toBeGreaterThan(0);
  expect(strings.some((s) => s.includes(address))).toBe(true);

  const document = buildDocument({
    body: {
      kind: 'stack',
      children: [
        { kind: 'text', text: LOCKDOWN_TEXT.body },
        ...strings.map((text) => ({ kind: 'text' as const, text })),
        { kind: 'table', columns: ['Value'], rows: strings.map((s) => [s]) },
        ...strings.map((alt) => ({
          kind: 'image' as const,
          data: { mime: 'image/png' as const, base64: TINY_PNG },
          alt,
          widthMm: 2,
          heightMm: 2,
        })),
      ],
    },
    paper: DEFAULT_PAPER,
    lang: 'en',
    title: 'Hostile strings',
  });
  const run = await measured(document);

  expect(run.opened, `canary requests: ${run.seen.join(', ')}`).toBe(0);
  expect(Buffer.from(run.pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
  expect((await readPdf(run.pdf)).text.join('\n')).toContain(LOCKDOWN_TEXT.body);
  expect(run.entries, 'an escaped document asks for nothing').toEqual([]);
  expect(run.grew).toBe(0);
});
