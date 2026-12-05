// Verifies that every process.env.X and import.meta.env.X read in apps/** and packages/** names
// a variable that .env.example sets (an uncommented KEY=). Fixtures pass a folder holding a
// .env.example and the source files as the first argument.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeExtensions, finish, repoRoot, sourceFiles } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;

const errors = [];
const exampleFile = join(root, '.env.example');
if (!existsSync(exampleFile)) errors.push('.env.example is missing');
const declared = new Set(
  existsSync(exampleFile)
    ? [...readFileSync(exampleFile, 'utf8').matchAll(/^([A-Z_][A-Z0-9_]*)=/gm)].map((m) => m[1])
    : [],
);

const reads = /\b(?:process\.env|import\.meta\.env)\.([A-Za-z_][A-Za-z0-9_]*)/g;
const missing = new Map();
let scanned = 0;
for (const rel of sourceFiles(root, { extensions: codeExtensions })) {
  scanned++;
  const text = readFileSync(join(root, rel), 'utf8');
  for (const m of text.matchAll(reads)) {
    if (declared.has(m[1])) continue;
    const line = text.slice(0, m.index).split('\n').length;
    if (!missing.has(m[1])) missing.set(m[1], []);
    missing.get(m[1]).push(`${rel}:${line}`);
  }
}
for (const [name, places] of missing) {
  errors.push(`${name} is read in ${places.join(', ')} but missing from .env.example`);
}

finish('env-example', errors, `${declared.size} variables declared, ${scanned} source files read`);
