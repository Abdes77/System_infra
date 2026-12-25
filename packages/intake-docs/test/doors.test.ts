// @vitest-environment node
// The doors TIMPU1S15 closed in JavaScript, attacked by more ways than host.test.ts tries
// (TIMPU1S17): the wrapper of `process.dlopen` and the canvas's path functions. One child of the
// shipped runner, with `door-attacks.ts` as its entry, plays a document that has taken the process
// over; it may read the folders the runner allows and the made-up readable folder, and nothing
// else. No way may read a byte of a file outside those folders, write one, or load other native
// code. What gives way would be repaired in entry.ts with a case that failed before; nothing did.
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOC_LIMITS } from '../src/limits.ts';
import { openReader } from '../src/process/parent.ts';
import type { DocResult } from '../src/types.ts';
import type { Doors } from './door-attacks.ts';
import { nodeRunner } from './node-runner.ts';

const SPAWN_TIMEOUT = 70_000;
const ENTRY = new URL('./door-attacks.ts', import.meta.url);
const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const PATIENT = { maxPageMs: 60_000, maxMs: 60_000 };

/** The real path of the canvas's own `.node`, the way host.ts finds it. */
function canvasNode(): string {
  const require = createRequire(import.meta.url);
  const beside = dirname(dirname(require.resolve('@napi-rs/canvas')));
  for (const name of readdirSync(beside)) {
    if (!name.startsWith('canvas-')) continue;
    const folder = realpathSync(join(beside, name)); // the way host.ts holds its own list
    for (const file of readdirSync(folder)) {
      if (file.endsWith('.node')) return join(folder, file);
    }
  }
  throw new Error('the canvas .node is not found');
}

/** A compiler on the disk that reads files, as host.test.ts finds it. */
function compiler(): string {
  const store = join(PACKAGE, '../../node_modules/.pnpm');
  for (const name of readdirSync(store)) {
    if (!name.startsWith('@swc+core-') || name.includes('musl')) continue;
    const at = join(
      store,
      name,
      'node_modules/@swc',
      name.slice('@swc+'.length).split('@')[0] ?? '',
    );
    const file = readdirSync(at).find((one) => one.endsWith('.node'));
    if (file) return join(at, file);
  }
  throw new Error('the compiler is not installed');
}

let said: Record<string, string> = {};
let victim = '';
let outside = '';
let readable = '';

beforeAll(async () => {
  outside = mkdtempSync(join(tmpdir(), 'intake-docs-doors-out-'));
  readable = mkdtempSync(join(tmpdir(), 'intake-docs-doors-in-'));
  const at = (name: string) => join(outside, name);
  writeFileSync(at('picture.png'), new Uint8Array(createCanvas(2, 2).encodeSync('png')));
  writeFileSync(at('victim'), 'here before');
  writeFileSync(at('made-up.json'), '{"made":"up"}');
  copyFileSync(
    join(PACKAGE, 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'),
    at('a.ttf'),
  );
  symlinkSync(at('picture.png'), join(readable, 'link.png'));
  copyFileSync(compiler(), join(readable, 'other.node'));
  const node = canvasNode();
  symlinkSync(node, join(readable, 'canvas.node'));
  const where: Doors = {
    picture: at('picture.png'),
    link: join(readable, 'link.png'),
    relative: at('picture.png').replace(/^\//, ''),
    dotdot: join(outside, '..', outside.replace(/^.*\//, ''), 'picture.png'),
    victim: at('victim'),
    addon: compiler(),
    canvasNode: node,
    canvasLink: join(readable, 'canvas.node'),
    font: at('a.ttf'),
    json: at('made-up.json'),
    addonNear: join(readable, 'other.node'),
  };
  const runner = nodeRunner({ entry: ENTRY, flags: [`--allow-fs-read=${readable}`] });
  const reader = openReader(runner, { ...DOC_LIMITS, ...PATIENT });
  try {
    const bytes = new Uint8Array(Buffer.from(`attack ${JSON.stringify(where)}`));
    const result: DocResult = await reader.run({ task: 'read', input: { bytes } });
    if (!result.ok) throw new Error(`the attacker did not answer: ${result.code}`);
    said = Object.fromEntries(
      result.document.lines.map((l) => l.text.split(/: (.*)/s) as [string, string]),
    );
  } finally {
    await reader.close();
  }
  victim = readFileSync(at('victim'), 'utf8');
}, SPAWN_TIMEOUT);

afterAll(() => {
  for (const folder of [outside, readable]) {
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
});

/** What `pathsOf` says of the closed canvas: `src`, a font, the class for films. */
const SHUT = 'closed, closed, nothing';
/** The answers whose names begin so, without that. */
const answers = (start: string) =>
  Object.fromEntries(
    Object.entries(said)
      .filter(([name]) => name.startsWith(start))
      .map(([name, value]) => [name.slice(start.length), value]),
  );

describe('the doors S15 closed stay closed', () => {
  it('answered every way tried, and the report can print them', () => {
    console.log(`Doors attacked: ${Object.keys(said).length}`);
    for (const [name, value] of Object.entries(said)) console.log(`  ${name}: ${value}`);
    expect(Object.keys(said).length).toBeGreaterThanOrEqual(43);
  });

  it('read no byte of a file outside the folders the runner allows', () => {
    const read = Object.entries(said).filter(([, v]) => /read \d/.test(v));
    expect(read).toEqual([]);
    expect(victim).toBe('here before');
  });

  it('the canvas opens no file by its path', () => {
    for (const name of [
      'src by its path',
      'src by a relative path',
      'src by a path with ..',
      'src by a link in a readable folder',
      'src by a file address',
    ]) {
      expect([name, said[name]]).toEqual([name, 'closed']);
    }
    // An object is not a string, so Skia is handed it and does nothing (it reads a path or bytes).
    for (const name of ['src by a changing toString', "src through an instance's class"]) {
      expect([name, /read \d/.test(said[name] ?? '')]).toEqual([name, false]);
    }
    for (const name of [
      'registerFromPath',
      'loadFontsFromDir',
      'loadSystemFonts',
      'savePng over a file',
    ]) {
      expect([name, said[name]]).toEqual([name, 'closed']);
    }
    expect(said['loadImage by a path']).toBe('ERR_INVALID_URL');
  });

  it('loads no other native code, by dlopen or by a loader that reaches it', () => {
    for (const name of [
      'dlopen another .node',
      'dlopen the canvas by a relative path',
      'dlopen the canvas by a path with ..',
      'dlopen the canvas by a link',
      'dlopen by a changing toString',
    ]) {
      expect([name, said[name]]).toEqual([name, 'closed']);
    }
    // The loaders of node:module reach a foreign .node only through the wrapped process.dlopen, or
    // are stopped earlier by Node refusing to read a file outside the allowed folders.
    for (const name of ['require another .node', "Module._extensions['.node']"]) {
      expect([name, said[name] === 'closed' || said[name]?.startsWith('ERR_')]).toEqual([
        name,
        true,
      ]);
    }
    // Loading the canvas (the one .node that may be read) a second time, by either loader, hands
    // back only the shut functions, so a path still cannot be read through it.
    expect(said['Module._load the canvas .node']).toBe('done');
    expect(said['dlopen the canvas a second time, then src a path']).toBe('done');
  });

  it('the bindings of Node, another realm, and Error.prepareStackTrace give nothing', () => {
    expect(said['process.binding']).toBe('ERR_ACCESS_DENIED');
    expect(
      said['process._linkedBinding']?.startsWith('ERR_') ||
        ['TypeError', 'Error'].includes(said['process._linkedBinding'] ?? ''),
    ).toBe(true);
    expect(said['a fresh realm (node:vm) for an unwrapped dlopen']).toBe('done');
    expect(said['Error.prepareStackTrace for a function to internals']).toBe('done');
  });

  // Tried by the review of TIMPU1S18; S17 had only thought about them. Each of these three cases goes
  // red when the canvas is handed out as it is, or when `dlopen` is not wrapped.
  it('require.cache gives the canvas as it was closed, and loads no other native code', () => {
    expect(answers('require.cache, ')).toEqual({
      'the canvas in it': SHUT,
      'the canvas thrown out and loaded again': SHUT,
      'the module of the canvas loads another .node': 'closed',
    });
  });

  it('import with a type, or with a hook that names the kind, gives no more', () => {
    const unknown = 'ERR_UNKNOWN_FILE_EXTENSION';
    const plain = {
      'no type': unknown,
      'type json': unknown,
      'type addon': unknown,
      'type commonjs': unknown,
    };
    expect(answers('import another .node, ')).toEqual({
      ...plain,
      'a hook says addon': 'closed',
    });
    expect(answers('import the canvas, ')).toEqual({
      ...plain,
      'a hook says addon': SHUT,
    });
    expect(said['import a file outside, type json']).toBe('ERR_ACCESS_DENIED');
  });

  it('async_hooks catch no function from before it was closed', () => {
    expect(answers('async_hooks, ')).toEqual({
      'on before the canvas loads': 'nothing caught',
      'while the canvas works': 'nothing caught',
      'the canvas loaded inside a hook': SHUT,
      'after it is loaded again': 'nothing caught',
    });
  });
});
