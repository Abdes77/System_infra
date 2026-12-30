// @vitest-environment node
// The import rules of the package (TIMPU1S01). A file under `src` imports only its own files
// (relative, ending in `.ts`, so that plain node runs them), the dependencies of package.json and
// a few Node modules that only name paths, bytes and the process it runs in. It never imports a
// workspace package, and nothing the package ships starts a process or a thread but one file:
// src/process/host.ts, which the owner allowed on 22 December 2026 (docs/DECISIONS.md).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

const DEPENDENCIES = Object.keys(manifest.dependencies);
/** The one way a file may name a workspace package (Q40.430): such a line is gone when Node runs the
 * file, so the reading process loads nothing of it. */
const TABLE_TYPES = /^(?:import|export) type \{[\w\s,]*\} from '@erp\/intake';$/gm;
const NODE_MODULES = ['node:url', 'node:path', 'node:fs', 'node:buffer', 'node:process'];
/** The clock of the reading process: `node:vm` counts the time of a script beside the thread that
 * runs it. It can also run text as code, so no other file may import it. */
const CLOCK = 'src/process/clock.ts';
const CLOCK_MODULES = ['node:async_hooks', 'node:vm'];
const STARTERS = ['child_process', 'worker_threads', 'cluster'];
/** Named anywhere in a file of `src`, a comment included, these are refused. */
const NEVER_NAMED = ['child_process', 'worker_threads', 'node:cluster', 'getBuiltinModule'];

/** The one file that may take `spawn`, and nothing else, from the module that starts processes. */
const HOST = 'src/process/host.ts';
/** The one file that may import it: `childRunner` starts any entry with any flags. */
const RUNNER = 'src/process/runner.ts';
const SPAWN = /^import \{ (?:type ChildProcess, )?spawn \} from 'node:child_process';$/m;
/** Named anywhere in that file, a comment included, these are refused: the check `egress-only` does
 * not read it. The first are the other ways to start something, the second those to the network. */
const NEVER_IN_HOST = [
  /\b(?:exec|execSync|execFile|execFileSync|fork|spawnSync|_forkChild|binding|dlopen)\s*\(/,
  /\bcluster\b|\bshell\s*:|\bprocess\s*\.\s*env\b/,
  /\b(?:node:)?(?:net|tls|https?|http2|dgram|dns|inspector|module|vm|undici)(?:\/\w+)?['"`]/,
  /\bfetch\b|\bWebSocket\b|\bEventSource\b|\bcreateRequire\b/,
];

/** Functions of the canvas that open a file by its path. It is native code: only JavaScript of the
 * entry takes them away. */
const CANVAS_FILES =
  /\b(?:savePng|loadImage|registerFromPath|loadFontsFromDir|loadSystemFonts|loadFromFile)\b/;
/** The entry names them where it closes them, and nowhere else. */
const ENTRY = 'src/process/entry.ts';
const SHUT = /\bshut\([\w.]+, '\w+'\);/g;

/** What an import, export-from, dynamic import, require or `import.meta.resolve` names. */
function specifiers(source: string): string[] {
  const out: string[] = [];
  // Comments go, strings stay: a string such as 'image/*' opens no comment.
  source = source.replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1|\/\*[\s\S]*?\*\/|\/\/.*/g, (found) =>
    found.startsWith('/') ? '' : found,
  );
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\.meta\.resolve\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of source.matchAll(re)) out.push(m[1] as string);
  // A call whose argument is not one string literal cannot be checked, so it is none we allow.
  const computed =
    /\b(?:import|require|import\.meta\.resolve)\s*\((?!\s*(?:'[^']+'|"[^"]+")\s*\))/g;
  for (const _ of source.matchAll(computed)) out.push('(computed)');
  return out;
}

/** `files` maps a path relative to the package folder (`src/index.ts`) to its source. */
function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, whole] of Object.entries(files)) {
    let source = whole;
    if (file === HOST) {
      // Its one import goes, once; whatever else names the module is refused as everywhere.
      source = whole.replace(SPAWN, '');
      for (const word of NEVER_IN_HOST) {
        const found = word.exec(source);
        if (found) errors.push(`${file} names ${found[0]}`);
      }
    }
    for (const word of NEVER_NAMED) {
      if (source.includes(word)) errors.push(`${file} names ${word}`);
    }
    const opens = CANVAS_FILES.exec(file === ENTRY ? source.replace(SHUT, '') : source);
    if (opens) errors.push(`${file} names ${opens[0]}, which opens files`);
    for (const spec of specifiers(source.replace(TABLE_TYPES, ''))) {
      const bare = spec.replace(/^node:/, '').split('/')[0] as string;
      if (STARTERS.includes(bare)) {
        errors.push(`${file} imports ${spec}: the package starts no process and no thread`);
      } else if (spec.startsWith('./') || spec.startsWith('../')) {
        const joined = posix.normalize(posix.join(posix.dirname(file), spec));
        if (!joined.startsWith('src/')) errors.push(`${file} imports ${spec}, which leaves src`);
        else if (!spec.endsWith('.ts')) errors.push(`${file} imports ${spec}, not ending in .ts`);
        else if (joined === HOST && file !== RUNNER) {
          errors.push(`${file} imports ${spec}: only ${RUNNER} may`);
        }
      } else if (
        !NODE_MODULES.includes(spec) &&
        !(file === CLOCK && CLOCK_MODULES.includes(spec)) &&
        !DEPENDENCIES.some((name) => spec === name || spec.startsWith(`${name}/`))
      ) {
        errors.push(`${file} imports ${spec}, which is no dependency of the package`);
      }
    }
  }
  return errors;
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

const refused = (source: string, file = 'src/a.ts') => importViolations({ [file]: source });

describe('imports of packages/intake-docs/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.keys(files)).toContain('src/testing/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('depends on the eight packages of the track and on no workspace package', () => {
    expect([...DEPENDENCIES].sort()).toEqual([
      '@napi-rs/canvas',
      'fflate',
      'file-type',
      'htmlparser2',
      'image-dimensions',
      'officeparser',
      'pdfjs-dist',
      'postal-mime',
    ]);
  });

  it('accepts its own files, its dependencies and the allowed Node modules', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';\nimport { join } from 'node:path';",
      'src/a.ts':
        "// import x from '@erp/db';\nimport { unzipSync } from 'fflate';\n" +
        "const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');\n" +
        "const at = import.meta.resolve('pdfjs-dist/package.json');",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses a workspace package, another package and another Node module', () => {
    expect(refused("import { x } from '@erp/db';")).toHaveLength(1);
    expect(refused("export * from '@erp/records';")).toHaveLength(1);
    expect(refused("import Big from 'big.js';")).toHaveLength(1);
    expect(refused("import x from 'fflate-extra';")).toHaveLength(1);
    expect(refused("import { get } from 'node:os';")).toHaveLength(1);
    expect(refused("import { readFileSync } from 'fs';")).toHaveLength(1);
    expect(refused("const at = import.meta.resolve('@erp/db');")).toHaveLength(1);
  });

  it('takes types alone from @erp/intake, and nothing at run time', () => {
    const workspace = Object.keys(manifest.devDependencies).filter((name) => /^@erp\//.test(name));
    expect(workspace).toEqual(['@erp/intake']);
    expect(refused("import type { Cell } from '@erp/intake';")).toEqual([]);
    expect(refused("export type { Cell, SourceTable } from '@erp/intake';")).toEqual([]);
    for (const line of [
      "import { x } from '@erp/intake';",
      "import { type X } from '@erp/intake';",
      "import type from '@erp/intake';",
      "import '@erp/intake';",
      "export { x } from '@erp/intake';",
      "export * from '@erp/intake';",
      "const x = await import('@erp/intake');",
      "const x = require('@erp/intake');",
      "const at = import.meta.resolve('@erp/intake');",
      "import type { X } from '@erp/intake/src/table.ts';",
    ]) {
      expect(refused(line), line).toHaveLength(1);
      expect(refused(`import type { Cell } from '@erp/intake';\n${line}`), line).toHaveLength(1);
    }
  });

  it('refuses a path leaving src, an absolute path and a path not ending in .ts', () => {
    expect(refused("import x from '../test/x.ts';")).toHaveLength(1);
    expect(refused("import x from '../../package.json';", 'src/sub/a.ts')).toHaveLength(1);
    expect(refused("import x from '/etc/x.ts';")).toHaveLength(1);
    expect(refused("import x from './b';")).toHaveLength(1);
  });

  it('refuses a computed import', () => {
    // Put together from two strings: the check `no-eval` refuses such a call written in a file.
    expect(refused(`const m = await ${'import'}(name);`)).toHaveLength(1);
    expect(refused('const m = require(name);')).toHaveLength(1);
    expect(refused(`const m = await ${'import'}('node:' + name);`)).toHaveLength(1);
    expect(refused("const at = import.meta.resolve('@erp/' + name);")).toHaveLength(1);
  });

  it('sees an import between strings that look like the ends of a comment', () => {
    const source = "const a = 'image/*';\nimport { x } from '@erp/db';\nconst b = '*/';";
    expect(refused(source)).toHaveLength(1);
    expect(refused("/* import x from '@erp/db'; */ const a = 1; // require(name)")).toEqual([]);
  });

  it('refuses child_process, worker_threads and cluster by name', () => {
    for (const name of STARTERS) {
      for (const spec of [name, `node:${name}`]) {
        const found = refused(`import x from '${spec}';`);
        expect(found.join('\n'), spec).toContain(`imports ${spec}: the package starts no process`);
      }
    }
    expect(refused('// uses child_process')).toEqual(['src/a.ts names child_process']);
    expect(refused('process.getBuiltinModule(name);')).toHaveLength(1);
  });

  const ALLOWED = "import { type ChildProcess, spawn } from 'node:child_process';\n";

  it('lets src/process/host.ts alone take spawn', () => {
    expect(refused(ALLOWED, HOST)).toEqual([]);
    expect(refused("import { spawn } from 'node:child_process';", HOST)).toEqual([]);
    for (const neighbour of [
      'src/process/parent.ts',
      'src/process/runner.ts',
      'src/process/host.js',
      'src/process/host/index.ts',
      'src/host.ts',
      'src/a/src/process/host.ts',
    ]) {
      expect(refused(ALLOWED, neighbour), neighbour).toHaveLength(2);
    }
  });

  it('lets src/process/runner.ts alone import host.ts, and nothing open files by the canvas', () => {
    expect(refused("import { childRunner } from './host.ts';", RUNNER)).toEqual([]);
    expect(refused("import { childRunner } from './process/host.ts';")).toHaveLength(1);
    expect(refused("export * from './host.ts';", 'src/process/parent.ts')).toHaveLength(1);
    expect(refused("const { childRunner } = await import('./process/host.ts');")).toHaveLength(1);
    expect(refused('await canvas.savePng(path);')).toHaveLength(1);
    expect(refused('GlobalFonts.registerFromPath(path);')).toHaveLength(1);
    // The entry may name them to close them, not to call them.
    expect(refused("shut(GlobalFonts, 'registerFromPath');", ENTRY)).toEqual([]);
    expect(refused("shut(GlobalFonts, 'registerFromPath');")).toHaveLength(1);
    expect(refused('await canvas.savePng(path);', ENTRY)).toHaveLength(1);
  });

  it('lets only the clock import what runs text as code', () => {
    for (const spec of CLOCK_MODULES) {
      expect(refused(`import x from '${spec}';`, CLOCK), spec).toEqual([]);
      expect(refused(`import x from '${spec}';`), spec).toHaveLength(1);
      expect(refused(`import x from '${spec}';`, ENTRY), spec).toHaveLength(1);
    }
  });

  it('refuses another starter in host.ts, and the module in any other way', () => {
    for (const more of [
      "import { exec } from 'node:child_process';",
      "import * as all from 'node:child_process';",
      "import { spawn as go } from 'node:child_process';",
      "export { spawn } from 'node:child_process';",
      "const all = await import('node:child_process');",
      "const all = require('child_process');",
      ALLOWED,
      "import { Worker } from 'node:worker_threads';",
      "import cluster from 'node:cluster';",
      "process.getBuiltinModule('os');",
      "process.binding('spawn_sync');",
      'child.fork (file);',
      "spawn('ls', { shell: true });",
      'spawn(program, { env: process.env });',
    ]) {
      expect(refused(ALLOWED + more, HOST), more).not.toEqual([]);
    }
  });

  it('refuses the network in host.ts, which `egress-only` does not read', () => {
    for (const name of ['net', 'tls', 'http', 'https', 'http2', 'dgram', 'dns', 'module']) {
      for (const spec of [name, `node:${name}`]) {
        expect(refused(`${ALLOWED}import x from '${spec}';`, HOST), spec).not.toEqual([]);
        // Also where no import is seen.
        expect(refused(`${ALLOWED}load("${spec}");`, HOST), spec).not.toEqual([]);
      }
    }
    for (const call of ["fetch('a')", "globalThis['fetch']", 'new WebSocket(a)', 'EventSource']) {
      expect(refused(ALLOWED + call, HOST), call).not.toEqual([]);
    }
  });
});
