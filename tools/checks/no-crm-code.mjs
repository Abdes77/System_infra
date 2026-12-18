// Fails when the words deal, contact, company or companies appear as identifiers or in strings
// in apps/**/src or packages/**/src: everything specific to the CRM lives in templates/crm, and
// the platform code knows record types only by id. Comments are not code and are not read;
// `companyName` is one identifier and not the word `company`. One exception: in
// packages/einvoice/src the exact string `cac:Contact` is the UBL element name of a party's contact
// (design part 15 section 4.2), not CRM code. A second exception (TINTS04): strings and
// identifiers in files under packages/server/src/integrations/adapters/ and in the three connector
// types packages/server/src/connectors/types/{hubspot,gohighlevel,housecall-pro}.ts are the vendor
// API vocabulary of HubSpot, GoHighLevel and Housecall Pro (their objects `contact`, `company`,
// `deal`), not CRM code of ours; building those words from parts to dodge the check would weaken
// it. Exact paths and one folder only: not the rest of integrations/, not other connector types,
// not test or spec files.
import { finish, lineOf, read, rootFromArgs, sourceFiles, tokens } from './lib.mjs';

const root = rootFromArgs();
const WORDS = new Set(['deal', 'contact', 'company', 'companies']);
const inString = /(?<![A-Za-z0-9_])(deal|contact|company|companies)(?![A-Za-z0-9_])/gi;
const ublContact = /(?<![A-Za-z0-9_:])cac:Contact(?![A-Za-z0-9_])/g;

const vendorApiFiles = new Set(
  ['hubspot', 'gohighlevel', 'housecall-pro'].map(
    (n) => `packages/server/src/connectors/types/${n}.ts`,
  ),
);
const vendorAdapters = 'packages/server/src/integrations/adapters/';
const isVendorApiFile = (rel) =>
  vendorApiFiles.has(rel) ||
  (rel.startsWith(vendorAdapters) &&
    !rel.includes('/__tests__/') &&
    !/\.(test|spec)\.[^/]+$/.test(rel));

const errors = [];
const files = sourceFiles(root, {
  extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'],
})
  .filter((f) => /^(apps|packages)\/[^/]+\/src\//.test(f))
  .filter((f) => !isVendorApiFile(f));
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
