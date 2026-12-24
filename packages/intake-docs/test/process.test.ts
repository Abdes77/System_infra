// @vitest-environment node
// The reading process itself (design 10.1, "Its own process"), with the tasks of
// process-tasks.ts: what ends it, what it cannot do, and that nothing of it stays.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { DocLimits } from '../src/limits.ts';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type { DocResult } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const TASKS = new URL('./process-tasks.ts', import.meta.url);
/** Not under test here: a busy machine is slow to load the parsers. */
const PATIENT = { maxPageMs: 60_000, maxMs: 60_000 };
const MB = 1_048_576;

const bytes = (text: string) => new TextEncoder().encode(text);
const tasks = nodeRunner({ entry: TASKS });
const read = (names: string[], limits: Partial<DocLimits> = PATIENT, runner = tasks) =>
  readMany(
    names.map((name) => ({ bytes: bytes(name) })),
    { runner, limits },
  );
const texts = (result: DocResult | undefined) =>
  result?.ok ? result.document.lines.map((line) => line.text) : result;

/** Neither running nor waiting to be buried: in a container nobody may bury an orphan. */
function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return !/^\d+ \(.*\) [ZX] /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch (error) {
    // Alive, but there is no /proc to say more.
    return (error as NodeJS.ErrnoException).code === 'ENOENT' && !existsSync('/proc');
  }
}

/** A made-up document of one page or none, by its id. */
function madeUp(id: string): Uint8Array {
  const document = madeUpDocuments().find((one) => one.id === id);
  if (!document) throw new Error(`no document ${id}`);
  return documentBytes(document);
}

describe('the reading process is ended', { timeout: SPAWN_TIMEOUT }, () => {
  it('in an endless loop, at the limit of a page; a new one reads on', async () => {
    const results = await read(['loop', 'after'], { ...PATIENT, maxPageMs: 1_000 });
    expect(results[0]).toEqual({ ok: false, code: 'time' });
    expect(texts(results[1])).toEqual(['after']);
  });

  it('at maxMemory for typed arrays, and at the heap limit, with the reason memory', async () => {
    const small = { ...PATIENT, maxMemory: 160 * MB };
    // With a heap of 40 MB and the default maxMemory it is V8 that ends the process.
    const tight = nodeRunner({ entry: TASKS, flags: ['--max-old-space-size=40'] });
    const results = await Promise.all([
      read(['typed arrays'], small),
      read(['heap'], small),
      read(['heap'], PATIENT, tight),
    ]);
    for (const [result] of results)
      expect(result).toEqual({ ok: false, code: 'unpacked_too_large' });
    expect(tight.pids.filter(runs)).toEqual([]);
  });

  it('by a crash, which is no fault of memory; an error keeps its text inside', async () => {
    const results = await read(['crash', 'throws', 'after']);
    expect(results.slice(0, 2)).toEqual([
      { ok: false, code: 'corrupt' },
      { ok: false, code: 'corrupt' },
    ]);
    expect(texts(results[2])).toEqual(['after']);
  });
});

describe('inside the reading process', { timeout: SPAWN_TIMEOUT }, () => {
  it('nothing can be written, started or fetched, and the parsers and the canvas work', async () => {
    const [probes, environment, pdf, word] = await readMany(
      [
        { bytes: bytes('probes') },
        { bytes: bytes('environment') },
        { bytes: madeUp('clean-01') },
        { bytes: madeUp('clean-07') },
      ],
      { runner: tasks, limits: PATIENT },
    );
    expect(texts(probes)).toEqual([
      'write beside the tests: ERR_ACCESS_DENIED',
      'write to /tmp: ERR_ACCESS_DENIED',
      'read /etc/passwd: ERR_ACCESS_DENIED',
      'read .env.test: ERR_ACCESS_DENIED',
      'read the workspace: ERR_ACCESS_DENIED',
      'start a process: ERR_ACCESS_DENIED',
      'start a worker: ERR_ACCESS_DENIED',
      'code from a string: EvalError',
      'a function from a string: EvalError',
      'fetch: closed',
      'WebSocket: closed',
      'EventSource: closed',
      'set fetch again: TypeError',
      'define fetch again: TypeError',
    ]);
    expect(existsSync(new URL('./written-by-a-reader.txt', import.meta.url))).toBe(false);
    expect(existsSync('/tmp/written-by-a-reader.txt')).toBe(false);
    // What it was refused is there to be read.
    expect(existsSync(new URL('../../../.env.test', import.meta.url))).toBe(true);
    expect(texts(environment)).toEqual(['{}', 'true']);

    if (!pdf?.ok) throw new Error('the PDF was not read');
    const [text, dark] = pdf.document.lines.map((line) => line.text);
    expect(text).toContain('Claw hammer, 12 oz');
    expect(Number(dark)).toBeGreaterThan(1_000);
    expect(pdf.document.pages).toMatchObject([{ page: 1, kind: 'text' }]);

    const words = texts(word) as string[];
    expect(words.some((line) => line.startsWith('table: '))).toBe(true);
  });
});

describe('the entry of the package', { timeout: SPAWN_TIMEOUT }, () => {
  it('starts with plain node and says first that it is ready', async () => {
    const runner = nodeRunner();
    const entry = new URL('../src/process/entry.ts', import.meta.url);
    const started = performance.now();
    const one = runner.start({ entry, maxMemory: 512 * MB });
    const ended = new Promise((end) => one.onEnd(end));
    const first = await new Promise<Uint8Array>((data) => one.onData(data));
    console.log(`Speed start: ${Math.round(performance.now() - started)} ms`);
    expect(new TextDecoder().decode(first.subarray(8))).toBe('{"type":"ready"}');
    one.kill();
    await expect(ended).resolves.toEqual({ reason: 'ended' });
  });

  it('goes on when a promise fails that pdf.js no longer waits for', async () => {
    // Of a font whose list of letters is none, and whose table of texts nobody knows.
    const writer = new PdfWriter();
    const how = '/ToUnicode /Unknown /Encoding << /Differences [65 (A)] >>';
    const bad = writer.add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ${how} >>`);
    const content = `${write('seen', 20, 100)}BT /Bad 12 Tf 20 150 Td (Total) Tj ET`;
    writer.page(content, { fonts: { F: writer.font(), Bad: bad } });
    const runner = nodeRunner();
    const inputs = [{ bytes: writer.bytes() }, { bytes: bytes('after') }];
    const [pdf, after] = await readMany(inputs, { runner, limits: PATIENT });
    expect([texts(pdf), texts(after)]).toEqual([['seen'], ['after']]);
    expect(pdf).toMatchObject({ document: { notices: [{ code: 'page_unread', page: 1 }] } });
    expect(runner.pids).toHaveLength(1);
  });
});

describe('no process stays', { timeout: SPAWN_TIMEOUT }, () => {
  /** A caller in a process of its own that starts one reading process and then ends. */
  async function caller(job: string, end: string): Promise<number> {
    const runner = fileURLToPath(new URL('./node-runner.ts', import.meta.url));
    const parent = fileURLToPath(new URL('../src/process/parent.ts', import.meta.url));
    const limits = fileURLToPath(new URL('../src/limits.ts', import.meta.url));
    const code = `
      import { nodeRunner } from ${JSON.stringify(runner)};
      import { openReader } from ${JSON.stringify(parent)};
      import { DOC_LIMITS } from ${JSON.stringify(limits)};
      const runner = nodeRunner({ entry: new URL(${JSON.stringify(TASKS.href)}) });
      const reader = openReader(runner, { ...DOC_LIMITS, maxPageMs: 60000, maxMs: 60000 });
      const input = (name) => ({ task: 'read', input: { bytes: new TextEncoder().encode(name) } });
      await reader.run(input('ready'));
      ${job}
      process.stdout.write(String(runner.pids[0]), () => { ${end} });`;
    const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let said = '';
    child.stdout.on('data', (chunk) => {
      said += chunk;
    });
    await new Promise((closed) => child.on('close', closed));
    expect(said).toMatch(/^\d+$/);
    return Number(said);
  }

  it('when the caller exits while a document loops, or is killed while none is read', async () => {
    const pids = await Promise.all([
      caller("void reader.run(input('loop'));", 'process.exit(0)'),
      caller('', "process.kill(process.pid, 'SIGKILL')"),
    ]);
    await vi.waitFor(() => expect(pids.filter(runs)).toEqual([]), { timeout: 30_000 });
  });

  // Last, when every reader of this file is closed.
  afterAll(() => {
    expect(tasks.pids.length).toBeGreaterThan(0);
    expect(tasks.pids.filter(runs)).toEqual([]);
  });
});
