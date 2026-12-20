// tools/einvoice/samples.ts: the six sample e-invoices for the owner to validate once with an
// official Peppol BIS Billing 3.0 validator (docs/design/part-15.md section 8; Q15.15).
//
//   pnpm einvoice:samples      (tsx tools/einvoice/samples.ts)
//
// Every sample of packages/einvoice/test/samples.ts is checked with `checkInvoice`; when one has
// an issue of severity `error` the issues are printed and nothing is written (exit 1). Else
// `<name>.xml` = `toUbl(sample)` (UTF-8) is written to docs/samples/einvoice/ and every other
// file in that folder is removed. The files equal packages/einvoice/test/golden (a test proves
// it). Not part of `pnpm verify`.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkInvoice, toUbl } from '../../packages/einvoice/src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from '../../packages/einvoice/test/samples.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(root, 'docs', 'samples', 'einvoice');

let failed = false;
for (const name of SAMPLE_NAMES) {
  const doc = SAMPLES[name];
  if (!doc) throw new Error(`no sample ${name}`);
  for (const issue of checkInvoice(doc)) {
    if (issue.severity === 'error') {
      failed = true;
      console.error(`${name}: ${JSON.stringify(issue)}`);
    }
  }
}
if (failed) {
  console.error('einvoice samples: rule errors, nothing written');
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
const keep = new Set(SAMPLE_NAMES.map((n) => `${n}.xml`));
for (const file of readdirSync(OUT)) {
  if (!keep.has(file)) rmSync(join(OUT, file), { recursive: true, force: true });
}
for (const name of SAMPLE_NAMES) {
  const doc = SAMPLES[name];
  if (!doc) throw new Error(`no sample ${name}`);
  writeFileSync(join(OUT, `${name}.xml`), toUbl(doc), 'utf8');
  console.log(`docs/samples/einvoice/${name}.xml`);
}
console.log(`einvoice samples: ${SAMPLE_NAMES.length} written to docs/samples/einvoice`);
