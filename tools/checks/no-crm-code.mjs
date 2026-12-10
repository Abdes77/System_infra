// Fails when the words deal, contact, company or companies appear as identifiers or in strings
// in apps/**/src or packages/**/src: everything specific to the CRM lives in templates/crm, and
// the platform code knows record types only by id. Comments are not code and are not read;
// `companyName` is one identifier and not the word `company`. One exception: in
// packages/einvoice/src the exact string `cac:Contact` is the UBL element name of a party's contact
// (design part 15 section 4.2), not CRM code.
import { finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const WORDS = new Set(['deal', 'contact', 'company', 'companies']);
const inString = /(?<![A-Za-z0-9_])(deal|contact|company|companies)(?![A-Za-z0-9_])/gi;
const ublContact = /(?<![A-Za-z0-9_:])cac:Contact(?![A-Za-z0-9_])/g;
const identifier = /[A-Za-z_$][\w$]*/y;

/** The identifiers and the string contents of a source text, comments left out: `{ at, text, string }`. */
export function tokens(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const start = i + 1;
      i++;
      while (i < text.length && text[i] !== c) i += text[i] === '\\' ? 2 : 1;
      out.push({ at: start, text: text.slice(start, i), string: true });
      i++;
    } else if (/[A-Za-z_$]/.test(c)) {
      identifier.lastIndex = i;
      const m = identifier.exec(text);
      out.push({ at: i, text: m[0], string: false });
      i += m[0].length;
    } else i++;
  }
  return out;
}

const errors = [];
const files = sourceFiles(root, {
  extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'],
}).filter((f) => /^(apps|packages)\/[^/]+\/src\//.test(f));
for (const rel of files) {
  const text = read(root, rel);
  for (const t of tokens(text)) {
    if (t.string) {
      const scanned = rel.startsWith('packages/einvoice/src/')
        ? t.text.replace(ublContact, (x) => ' '.repeat(x.length))
        : t.text;
      for (const m of scanned.matchAll(inString)) {
        errors.push(`${rel}:${lineOf(text, t.at + m.index)}: the word "${m[1]}" in a string`);
      }
    } else if (WORDS.has(t.text.toLowerCase())) {
      errors.push(`${rel}:${lineOf(text, t.at)}: the identifier "${t.text}"`);
    }
  }
}
finish('no-crm-code', errors, `${files.length} files`);
