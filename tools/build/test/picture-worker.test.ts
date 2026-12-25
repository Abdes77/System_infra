// The picture thread in a hosted function (TWS18S03c, tools/build/functions.mjs). A temporary app
// that calls `safePicture` is built; its function folder is copied to an empty place without
// node_modules and started with plain node, where it must still make pictures of a PNG, a JPEG and
// a WebP (so the thread and all its `.wasm` files are there). With one of them away or damaged it
// starts and answers `picture_unavailable`. An app without pictures gets nothing.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  gradient,
  jpegOf,
  pngOfRaster,
  readWebp,
  webpOf,
} from '../../../packages/server/test/images/files.ts';
import { buildFunctions, FUNCTION_DIR, HOSTED_ENTRY, repoRoot } from '../functions.mjs';

const WASM = [
  'mozjpeg_dec.wasm',
  'squoosh_png_bg.wasm',
  'squoosh_resize_bg.wasm',
  'webp_dec.wasm',
  'webp_enc_simd.wasm',
];

let root: string;
let away: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

/** A hosting project `apps/demo`, API-only, with the hosted entry given. */
function demoApp(entry: string[]) {
  put('apps/demo/vercel.json', '{}');
  put(`apps/demo/${HOSTED_ENTRY}`, `${entry.join('\n')}\n`);
}

/** The entry of an app with pictures: the posted file made safe, the files as base64. */
const PICTURE_ENTRY = [
  "import type { IncomingMessage, ServerResponse } from 'node:http';",
  `import { safePicture } from ${JSON.stringify(join(repoRoot, 'packages/server/src/images/safe.ts'))};`,
  'export default async (req: IncomingMessage, res: ServerResponse) => {',
  '  const parts: Buffer[] = [];',
  '  for await (const part of req) parts.push(part);',
  '  const made = await safePicture(Buffer.concat(parts), { widths: [60, 32] });',
  "  if ('error' in made) return res.end(JSON.stringify(made));",
  '  const files = made.files.map((f) => ({',
  '    width: f.width,',
  "    bytes: Buffer.from(f.bytes).toString('base64'),",
  '  }));',
  '  res.end(JSON.stringify({ width: made.width, height: made.height, files }));',
  '};',
];

/**
 * Serves the function beside this script on a local port and posts each given file to it. Before
 * that, `x:<path>` in the place of a file takes that path of the function away, `d:<path>` puts
 * nonsense there and `b:<path>` brings back what was there.
 */
const RUNNER = `
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
let packages = true;
try { import.meta.resolve('@jsquash/png/decode.js'); } catch { packages = false; }
const change = (step) => {
  const path = 'func/' + step.slice(2);
  if (step[0] === 'b') rmSync(path, { force: true });
  if (step[0] === 'b') return renameSync(path + '.away', path);
  renameSync(path, path + '.away');
  if (step[0] === 'd') writeFileSync(path, 'const nonsense = ;');
};
const steps = process.argv.slice(2);
while (/^[xdb]:/.test(steps[0])) change(steps.shift());
const { default: listener } = await import('./func/index.mjs');
const server = createServer(listener);
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const answers = [];
for (const file of steps) {
  if (/^[xdb]:/.test(file)) { change(file); continue; }
  const url = 'http://127.0.0.1:' + server.address().port;
  const res = await fetch(url, { method: 'POST', body: readFileSync(file) });
  answers.push(await res.json());
}
server.close();
console.log(JSON.stringify({ packages, answers }));
`;

type Answer = { width: number; height: number; files: { width: number; bytes: string }[] };

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'picture-build-'));
  away = mkdtempSync(join(tmpdir(), 'picture-away-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(away, { recursive: true, force: true });
});

/** Copies the function to the empty place, removes the app and gives the names of three pictures. */
async function moveAway(funcDir: string): Promise<string[]> {
  cpSync(funcDir, join(away, 'func'), { recursive: true });
  rmSync(root, { recursive: true, force: true });
  writeFileSync(join(away, 'run.mjs'), RUNNER);
  const picture = gradient(200, 100);
  const inputs = [pngOfRaster(picture), await jpegOf(picture), await webpOf(picture)];
  return inputs.map((bytes, i) => {
    writeFileSync(join(away, `in-${i}`), bytes);
    return `in-${i}`;
  });
}

/** Runs the steps (see `RUNNER`) in a new process of plain Node and gives the answers. */
function serve(steps: string[]): Answer[] {
  const run = spawnSync(process.execPath, ['--no-experimental-strip-types', 'run.mjs', ...steps], {
    cwd: away,
    env: { PATH: process.env.PATH },
    encoding: 'utf8',
    timeout: 30_000,
  });
  expect(run.status, run.stderr).toBe(0);
  const { packages, answers } = JSON.parse(run.stdout) as { packages: boolean; answers: Answer[] };
  expect(packages).toBe(false);
  return answers;
}

describe('the picture thread of a hosted function', () => {
  it('makes pictures from the function folder alone', async () => {
    demoApp(PICTURE_ENTRY);
    const out = await buildFunctions({ app: 'demo', root, cronMode: '' });
    const funcDir = join(out.outDir, FUNCTION_DIR);
    expect(readdirSync(funcDir).sort()).toEqual(
      ['.vc-config.json', 'index.mjs', 'picture-worker.mjs', 'wasm'].sort(),
    );
    expect(readdirSync(join(funcDir, 'wasm')).sort()).toEqual(WASM);
    expect(out.files.threads).toEqual([join(funcDir, 'picture-worker.mjs')]);
    expect([...(out.files.wasm ?? [])].sort()).toEqual(WASM.map((n) => join(funcDir, 'wasm', n)));
    expect(out.warnings).toEqual([]);
    // Nothing is left external: the thread imports modules of Node alone.
    const thread = readFileSync(join(funcDir, 'picture-worker.mjs'), 'utf8');
    for (const [, from] of thread.matchAll(/^import\s[^'"]*['"]([^'"]+)['"];/gm)) {
      expect(from).toMatch(/^node:/);
    }

    const names = await moveAway(funcDir);
    const answers = serve(names);
    expect(answers).toHaveLength(3);
    for (const answer of answers) {
      expect(answer).toMatchObject({ width: 200, height: 100 });
      expect(answer.files.map((f) => f.width)).toEqual([32, 60]);
      for (const file of answer.files) {
        const read = await readWebp(Buffer.from(file.bytes, 'base64'));
        expect([read.width, read.height]).toEqual([file.width, file.width / 2]);
      }
    }
  });

  describe('without one of its files', () => {
    let names: string[];
    const none = Array(3).fill({ error: 'picture_unavailable' });
    const all = Array(3).fill(expect.objectContaining({ width: 200, height: 100 }));
    beforeEach(async () => {
      demoApp(PICTURE_ENTRY);
      const out = await buildFunctions({ app: 'demo', root, cronMode: '' });
      names = await moveAway(join(out.outDir, FUNCTION_DIR));
    });

    it('starts without `wasm/`, says so, and works again when it is back', () => {
      expect(serve(['x:wasm', ...names, 'b:wasm', ...names])).toEqual([...none, ...all]);
    });

    it('takes one damaged file for a missing one', () => {
      const file = 'wasm/webp_enc_simd.wasm';
      expect(serve([`d:${file}`, ...names, `b:${file}`, ...names])).toEqual([...none, ...all]);
    });

    it('needs the files no more once they are compiled', () => {
      expect(serve([...names, 'x:wasm', ...names])).toEqual([...all, ...all]);
    });

    it.each(['x', 'd'])(
      'says so when the script of the thread goes (%s), until it is back',
      (how) => {
        const script = 'picture-worker.mjs';
        const steps = [`${how}:${script}`, ...names, `b:${script}`, ...names];
        expect(serve([...names, ...steps])).toEqual([...all, ...none, ...all]);
      },
    );
  });

  it('adds nothing to an app without pictures', async () => {
    demoApp(['export default (_req: unknown, res: { end(): void }) => res.end();']);
    const out = await buildFunctions({ app: 'demo', root, cronMode: '' });
    expect(readdirSync(join(out.outDir, FUNCTION_DIR)).sort()).toEqual([
      '.vc-config.json',
      'index.mjs',
    ]);
    expect(Object.keys(out.files).sort()).toEqual(['config', 'function', 'vcConfig']);
  });
});
