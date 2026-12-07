// Fails on eval(, new Function( and import() with a non-literal argument in apps/** and
// packages/**: no code is ever built from data.
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const rules = [
  { name: 'eval(', re: /(?<![\w$])eval\s*\(/g },
  { name: 'new Function(', re: /\bnew\s+Function\s*\(/g },
  { name: 'Function(', re: /(?<![\w$.])Function\s*\(\s*['"`]/g },
  {
    name: 'import() with a non-literal argument',
    // a plain string, or a template without ${...}, closed by ")" is a literal
    re: /(?<![\w$.])import\s*\(\s*(?!(?:'[^'\n]*'|"[^"\n]*"|`[^`$\n]*`)\s*[,)])/g,
  },
];

const errors = [];
// .html too: an inline <script> in an index.html is code as well.
const files = sourceFiles(root, { extensions: [...codeExtensions, '.html'] });
for (const rel of files) {
  const text = read(root, rel);
  for (const r of rules) {
    for (const m of text.matchAll(r.re)) errors.push(`${rel}:${lineOf(text, m.index)}: ${r.name}`);
  }
}
finish('no-eval', errors, `${files.length} files`);
