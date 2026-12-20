// tools/print/samples.mjs: sample documents for the owner to look at (docs/design/part-10.md
// sections 8 and 9; Q10.12).
//
//   pnpm print:samples      (tsx tools/print/samples.mjs)
//
// Every sample of packages/print/test/fixtures/samples.ts is built with `buildDocument` and
// rendered with `renderPdf` of packages/server/src/adapters/pdf.ts; the HTML and the PDF go to
// .tmp/print-samples/<name>.html and <name>.pdf. The renderer is PDF_RENDERER_URL when it is an
// http(s) address; else the stand-in on port 3120 when /health answers there; else this script
// starts tools/print/renderer.mjs on port 3120, waits for /health and stops it at the end (also
// on failure). The print templates of tools/print/samples/ follow, as template-<name>-<lang>.
// Not part of `pnpm verify`.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDocument } from '../../packages/print/src/html/index.ts';
import { SAMPLES } from '../../packages/print/test/fixtures/samples.ts';
import { renderPdf } from '../../packages/server/src/adapters/pdf.ts';
import { PORTS } from '../dev/lib.mjs';
import { buildTemplateSample, LANGS, templateNames } from './samples/build.mjs';

const OUT = '.tmp/print-samples';
const START_TIMEOUT_MS = 60_000;

const configured = (process.env.PDF_RENDERER_URL ?? '').trim();
const external = /^https?:\/\//i.test(configured);
const standIn = `http://127.0.0.1:${PORTS.pdfRenderer}`;

async function healthy(base) {
  try {
    const res = await fetch(new URL('/health', base), { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Starts the stand-in and waits until it answers; returns the child. */
async function startStandIn() {
  const child = spawn(
    process.execPath,
    ['tools/print/renderer.mjs', '--port', String(PORTS.pdfRenderer)],
    {
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  );
  let exited = false;
  child.once('exit', () => {
    exited = true;
  });
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited) throw new Error('print:samples: the stand-in renderer stopped while starting');
    if (await healthy(standIn)) return child;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill('SIGTERM');
  throw new Error(
    `print:samples: the stand-in renderer did not answer /health in ${START_TIMEOUT_MS / 1000} s`,
  );
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(() => child.kill('SIGKILL'), 7000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

let child = null;
let failed = false;
try {
  if (external) {
    console.log(`print:samples: rendering through ${new URL(configured).origin}`);
  } else {
    if (await healthy(standIn)) {
      console.log(`print:samples: using the stand-in already running on port ${PORTS.pdfRenderer}`);
    } else {
      console.log(`print:samples: starting the stand-in on port ${PORTS.pdfRenderer}`);
      child = await startStandIn();
    }
    process.env.PDF_RENDERER_URL = standIn;
  }

  mkdirSync(OUT, { recursive: true });
  const lines = [];
  for (const [name, input] of Object.entries(SAMPLES)) {
    const document = buildDocument(input);
    writeFileSync(join(OUT, `${name}.html`), document.html);
    const { pdf, ms } = await renderPdf({ document, timeoutMs: 60_000 });
    writeFileSync(join(OUT, `${name}.pdf`), pdf);
    lines.push(
      `${join(OUT, `${name}.html`)}`,
      `${join(OUT, `${name}.pdf`)}  (${pdf.length} bytes, ${ms} ms)`,
    );
  }
  // The print templates of tools/print/samples/, in English and in Arabic.
  let templates = 0;
  for (const name of templateNames()) {
    for (const lang of LANGS) {
      const file = `template-${name}-${lang}`;
      const { document } = buildTemplateSample(name, lang);
      writeFileSync(join(OUT, `${file}.html`), document.html);
      const { pdf, ms } = await renderPdf({ document, timeoutMs: 60_000 });
      writeFileSync(join(OUT, `${file}.pdf`), pdf);
      lines.push(
        `${join(OUT, `${file}.html`)}`,
        `${join(OUT, `${file}.pdf`)}  (${pdf.length} bytes, ${ms} ms)`,
      );
      templates += 1;
    }
  }
  console.log(
    `print:samples: wrote ${Object.keys(SAMPLES).length} samples and ${templates} template samples to ${OUT}/`,
  );
  for (const line of lines) console.log(`  ${line}`);
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
} finally {
  if (child) await stopChild(child);
}
process.exit(failed ? 1 : 0);
