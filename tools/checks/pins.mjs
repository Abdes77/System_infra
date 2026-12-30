// Fails on a version range, on a dependency not taken from the catalog, and on a catalog
// major version that differs from SPEC section 4.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Major version (or 0.minor for 0.x packages) named by SPEC section 4.
const allowedMajor = {
  typescript: '7',
  turbo: '2',
  '@biomejs/biome': '2',
  vite: '8',
  'create-better-t-stack': '3.49',
  react: '19',
  'react-dom': '19',
  '@tanstack/react-router': '1',
  '@tanstack/react-query': '5',
  shadcn: '4',
  tailwindcss: '4',
  hono: '4',
  '@orpc/server': '1',
  '@orpc/contract': '1',
  '@orpc/client': '1',
  // The OpenAPI generator and its Zod 4 converter of pnpm api:openapi (T09DS02, design part 9 2.3; MIT).
  '@orpc/openapi': '1',
  '@orpc/zod': '1',
  zod: '4',
  'drizzle-orm': '0.45',
  'drizzle-kit': '0.31',
  'better-auth': '1',
  stripe: '23',
  '@better-auth/stripe': '1',
  '@tanstack/react-table': '9',
  'react-querybuilder': '8',
  recharts: '3',
  'react-email': '6',
  i18next: '27',
  'react-i18next': '18',
  'vite-plugin-pwa': '2',
  vitest: '5',
  '@playwright/test': '1',
  'squawk-cli': '2',
  'dependency-cruiser': '18',
  'license-checker-rseidelsohn': '5',
  // Speed and weight of the public pages in tools/kpi/sites (TWS7S12b; Apache-2.0, development only).
  lighthouse: '13',
  // The Workers runtime that runs the script runtime's own files in a test (review R6, M2; Apache-2.0,
  // development only).
  workerd: '1',
  '@sentry/node': '11',
  // Parser of dependency-cruiser: it cannot read TypeScript 7 itself (S003, docs/DECISIONS.md).
  '@swc/core': '1',
  // Wide characters for the text length of an ad (TADWS01, `@erp/ads-text`; MIT).
  'get-east-asian-width': '1',
  '@puckeditor/core': '0.24',
  ai: '7',
  // The Anthropic provider of `ai` 7 for the AI chat (S096, docs/DECISIONS.md; Apache-2.0).
  '@ai-sdk/anthropic': '4',
  // The Bedrock provider of `ai` 7 for the EU route of askModel (T13C, T13CS08; Apache-2.0).
  '@ai-sdk/amazon-bedrock': '5',
  // The PostgreSQL driver of packages/db (Unlicense; S007, docs/DECISIONS.md).
  postgres: '4',
  // The job queue inside PostgreSQL (decision 016, T02AS01; MIT, needs Node 22.12).
  'pg-boss': '12',
  '@react-pdf/renderer': '4',
  // Bundles the hosted function of each app (tools/build/functions.mjs, TDEPS01; MIT).
  esbuild: '0.28',
  // Vercel's route merging, emulated by tools/build/test (TDEPS01; Apache-2.0, development only).
  '@vercel/routing-utils': '6',
  // Not named in SPEC section 4: companions of the stack, kept on the major their host needs.
  // Accessibility scan of `pnpm test:a11y` (S080); MPL-2.0, development only.
  '@axe-core/playwright': '4',
  '@vitejs/plugin-react': '6',
  '@hono/node-server': '2',
  '@types/node': '22',
  '@types/react': '19',
  '@types/react-dom': '19',
  tsx: '4',
  'happy-dom': '21',
  'radix-ui': '1',
  'lucide-react': '1',
  'class-variance-authority': '0.7',
  clsx: '2',
  'tailwind-merge': '3',
  sonner: '2',
  cmdk: '1',
  'react-day-picker': '10',
  '@dnd-kit/core': '6',
  'react-hook-form': '7',
  'date-fns': '4',
  'tw-animate-css': '1',
  // Draws the authenticator enrolment QR code of the admin app (S071; MIT, no dependencies).
  'qrcode-generator': '2',
  // Reads the type and pixel size of an uploaded theme icon from its header (T04S21; MIT, no
  // dependencies).
  'image-dimensions': '2',
  // The zip of the spreadsheet writer of @erp/print (T10PS05; MIT, no dependencies).
  fflate: '0.8',
  // Reads the text and pages of rendered PDFs in the browser suite e2e/print (T10PS09; Apache-2.0, development only).
  'pdfjs-dist': '6',
  // Parser library of packages/formula, only its /parse entry imports it (T07B, design 2.12; Apache-2.0).
  chevrotain: '13',
  // Exact decimals of packages/formula (T07B, design 2.15; MIT).
  'big.js': '7',
  // Types of big.js, which ships none (T07B; MIT, development only).
  '@types/big.js': '7',
  // The s3 driver of the nightly copy, tools/backup/s3.mjs (T01CS09; Apache-2.0, development only),
  // and the object store of packages/server/src/adapters/object-store.ts (T03S14; Apache-2.0).
  '@aws-sdk/client-s3': '3',
  '@aws-sdk/lib-storage': '3',
  // Presigned links of the object store (T03S14, design part 3 section 4.5; Apache-2.0).
  '@aws-sdk/s3-request-presigner': '3',
  // Finds the type of an upload by its first bytes (T03S15, design part 3 section 4.4; MIT).
  'file-type': '22',
  // Finds the tracks and the length of a sound, packages/server/src/voice/sound.ts only (TAS3S03a,
  // design part 46 section 4.4; MIT).
  'music-metadata': '13',
  // In-memory IndexedDB for the device store tests of @erp/runtime (T13AS04; Apache-2.0, development only).
  'fake-indexeddb': '6',
  // JSON Schema validator of the country-pack schema test (T14CS04; MIT, development only).
  ajv: '8',
  // IMAP and SMTP clients of packages/server/src/adapters/mail-socket.ts only (TINBS04, design
  // part 36 D6; MIT and MIT-0).
  imapflow: '2',
  nodemailer: '10',
  // Fake IMAP and SMTP servers of the server tests (TINBS04; MIT and MIT-0, development only).
  imapkit: '5',
  'smtp-server': '3',
  // Reads a raw email (parseEmail) and turns an HTML email into text (TINBS05, design part 36;
  // MIT-0 and MIT).
  'postal-mime': '4',
  htmlparser2: '12',
  // Types of the schema.org data of the public pages, packages/site/src/structured.ts (TWS7S07;
  // Apache-2.0, development only).
  'schema-dts': '2',
  // robots.txt rules of the knowledge base crawl, packages/knowledge/src/robots.ts only (TKNWS01,
  // design part 37 M1; MIT).
  'robots-parser': '3',
  // Normalizes a phone number to E.164 for lead resolution (TINBS07, design part 36 13 L2; MIT).
  'libphonenumber-js': '1',
  // Passkeys of the client and staff sign-in, the Better Auth plugin (T05S01, design part 5 2.1; MIT).
  '@better-auth/passkey': '1',
  // The browser side of passkeys, for the deferred sign-in screens (T05S01; MIT).
  '@simplewebauthn/browser': '13',
  // CBOR and COSE helpers of the software authenticator in the server tests (T05S01; MIT, development only).
  '@simplewebauthn/server': '13',
  // TOTP codes of the authenticator stand-in in the server tests (T05S01; MIT, development only).
  '@better-auth/utils': '0.5',
  // Signs the identity tokens of the Google and Microsoft stand-ins in the server tests (T05S01; MIT, development only).
  jose: '6',
  // SHA-256 of the rollup definition hash of @erp/records, browser-safe (TS9MS02, design part 32
  // 2.7; MIT, no dependencies), and of the value hash of @erp/settings-registry (TSETS01).
  '@noble/hashes': '2',
  // Word files of @erp/intake-docs (TIMPU1S01; MIT), its text recognition left out by an override.
  officeparser: '8',
  // Draws PDF pages and re-encodes pictures in @erp/intake-docs (TIMPU1S01; MIT).
  '@napi-rs/canvas': '1',
  // Zone offsets (only tzOffset) of @erp/intake (TIMPKS01; MIT, no dependencies).
  '@date-fns/tz': '1',
  // UTC context for date-fns parsing in @erp/intake, free of the process's zone (TIMPKS01; MIT).
  '@date-fns/utc': '2',
  // Likeness of header names in @erp/intake, packages/intake (TIMPKS01; MIT, no dependencies).
  leven: '4',
  // Reads the CSV file of leads in the advertising wire packages (tracks TADT and TADB; MIT).
  'csv-parse': '7',
  // Median, MAD and Poisson of the test reference of @erp/ads-signals (TADN; ISC, development only).
  'simple-statistics': '8',
  // Registered domain of a host name, for the business keys of @erp/finder (TLFKS01a; MIT).
  tldts: '7',
  // Readers of customer files, packages/intake-files only (part 40, TIMPRS01; each MIT).
  // Guesses the encoding of a text file.
  chardet: '2',
  // Decodes old encodings to Unicode.
  'iconv-lite': '0.7',
  // Finds the separator of a CSV file.
  papaparse: '5',
  // Reads the cells of an Excel workbook.
  'read-excel-file': '9',
  // Tells a number format of Excel that shows a date or elapsed time (TIMPRS04; MIT, no dependencies).
  numfmt: '4',
  // Scans the XML of a workbook against the limits before it is read.
  saxen: '11',
  // Unpacks zip archives.
  yauzl: '3',
  // Types of papaparse and yauzl, which ship none (MIT, development only).
  '@types/papaparse': '5',
  '@types/yauzl': '3',
  // Property tests of @erp/experiment-rules (TAB7S01) and @erp/automations (TSI0), and generated histories in the tests of
  // @erp/ads (TADKS01); MIT, development only.
  'fast-check': '5',
  // VAT numbers with their check digits, packages/knowledge (TWS11S01c; MIT, no dependencies).
  jsvat: '2',
  // Reads style sheets for the brand colours, packages/knowledge (TWS11S01a; MIT, no dependencies).
  '@csstools/css-tokenizer': '4',
  // What counts as one emoji when a post's text is counted, @erp/posts (TPO9S03a; MIT, no dependencies).
  'emoji-regex': '11',
  // The top-level domains that exist, to find an address in a post's text (TPO9S03a; MIT, no dependencies).
  tlds: '1',
  // The OIDC relying party of company sign-on (T12ES01, design part 12 2.16; MIT).
  'openid-client': '6',
  // The SAML service provider of company sign-on (T12ES01, design part 12 2.16; MIT).
  '@node-saml/node-saml': '5',
  // Signs the SAML responses of the stand-in tools/idp-mock/saml.mjs (T12ES01; MIT, development only).
  'xml-crypto': '6',
  // Reads the open data of places for the monthly import of the finder's catalogue, in tools/ only
  // (TLFCS01, design part 39 section 1.4; MIT).
  '@duckdb/node-api': '2',
  // Reads the codes in the worker of the code reader, packages/ui/src/components/code-reader/package
  // only (TIP10S03; Apache-2.0). It is imported by its files, which no version promises: exact pin.
  '@zxing/library': '0.23',
  // Draws the codes of the tests of the code reader (TIP10S03; MIT, development only). Not `bwip-js`,
  // the same code with the font Inconsolata: its licence, OFL-1.1, is not on our list.
  '@bwip-js/generic': '4',
  // The sum a browser solves at the door of the websites, made and checked by packages/server/src/sites/door
  // and solved by its browser part (TWS18S02, design part 45 section 13; MIT, no dependencies).
  'altcha-lib': '2',
  // Decode, shrink and encode foreign pictures again in the thread of packages/server/src/images
  // (TWS18S03, design part 45 Q45.1804; Apache-2.0, WebAssembly, no native code).
  '@jsquash/jpeg': '1',
  '@jsquash/png': '3',
  '@jsquash/resize': '2',
  '@jsquash/webp': '1',
  // Checks the query texts of the monday.com and Jobber fakes against a schema (TIMPVDS01b, TIMPVJS02; MIT, development only).
  graphql: '17',
};

// A package whose every version carries a suffix, with the one exact form it must match. Every
// other package keeps x.y.z (docs/DECISIONS.md, "Final build, track TLFC").
const exactForms = {
  '@duckdb/node-api': /^\d+\.\d+\.\d+-r\.\d+$/,
};

const errors = [];
const exact = /^\d+\.\d+\.\d+$/;

// Catalog
const yaml = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8');
const lines = yaml.split('\n');
const start = lines.findIndex((l) => l.trim() === 'catalog:');
if (start < 0) errors.push('pnpm-workspace.yaml has no catalog:');
const catalog = {};
for (let i = start + 1; i < lines.length; i++) {
  const l = lines[i];
  if (l.trim() === '' || l.trim().startsWith('#')) continue;
  if (!/^\s/.test(l)) break;
  const m = l.match(/^\s+(?:['"]([^'"]+)['"]|([^:\s]+)):\s*(\S+)\s*$/);
  if (!m) {
    errors.push(`unreadable catalog line: ${l}`);
    continue;
  }
  catalog[m[1] ?? m[2]] = m[3];
}
for (const [name, ver] of Object.entries(catalog)) {
  const form = Object.hasOwn(exactForms, name) ? exactForms[name] : exact;
  if (!form.test(ver)) errors.push(`catalog ${name}: "${ver}" is not an exact version`);
  const major = allowedMajor[name];
  if (major === undefined) {
    errors.push(`catalog ${name}: not in the SPEC section 4 list`);
    continue;
  }
  if (!(ver === major || ver.startsWith(`${major}.`))) {
    errors.push(`catalog ${name}: ${ver} is outside major ${major}`);
  }
}

// Manifests
const manifests = [join(root, 'package.json')];
for (const d of ['apps', 'packages']) {
  const base = join(root, d);
  if (!existsSync(base)) continue;
  for (const n of readdirSync(base)) {
    const f = join(base, n, 'package.json');
    if (existsSync(f)) manifests.push(f);
  }
}
for (const f of manifests) {
  const pkg = JSON.parse(readFileSync(f, 'utf8'));
  const rel = f.slice(root.length + 1);
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
      if (spec === 'workspace:*') continue;
      if (spec !== 'catalog:') errors.push(`${rel}: ${name} is "${spec}", expected "catalog:"`);
      else if (!(name in catalog)) errors.push(`${rel}: ${name} is not in the catalog`);
    }
  }
}

if (errors.length) {
  console.error(`pins check failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `pins ok: ${Object.keys(catalog).length} catalog entries, ${manifests.length} manifests`,
);
