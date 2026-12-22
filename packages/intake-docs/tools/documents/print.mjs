// The two producers of the made-up PDFs: Chromium (the browser of the browser suites) and
// LibreOffice, which prints the Word file of the same data. They write different PDFs: Chromium
// gives one text item per glyph, LibreOffice whole words with fonts of its own.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { browserUse } from '../../../../tools/e2e/browser.mjs';
import { toHtml } from './html.mjs';
import { toWord } from './word.mjs';

/** Every PDF bears this date instead of the hour it was made. */
const DATE = '20260101000000';

/**
 * The dates of a PDF set to DATE, and the marks LibreOffice makes from the hour (`/ID`,
 * `/DocChecksum`) to zeros, digit for digit, so that no offset in the file moves.
 */
function withoutClock(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  const zeros = (found) => found.replace(/[0-9A-F]{32}/g, '0'.repeat(32));
  const fixed = text
    .replace(/(\/(?:CreationDate|ModDate) ?\(D:)\d{14}/g, `$1${DATE}`)
    .replace(/\/ID \[\s*<[0-9A-F]{32}>\s*<[0-9A-F]{32}>\s*\]|\/DocChecksum \/[0-9A-F]{32}/g, zeros);
  return new Uint8Array(Buffer.from(fixed, 'latin1'));
}

/** Prints documents one after another; `close` ends the browser. The browser starts when needed. */
export function printer(scratch) {
  let browser = null;

  async function byChromium(data) {
    if (browser === null) {
      const use = browserUse();
      browser = await chromium.launch(
        use.channel ? { channel: use.channel } : { ...use.launchOptions },
      );
    }
    const context = await browser.newContext({ offline: true });
    try {
      const page = await context.newPage();
      await page.setContent(toHtml(data, { print: true }));
      const failed = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].filter((font) => font.status === 'error').length;
      });
      if (failed > 0) throw new Error(`${data.id}: a font did not load`);
      return await page.pdf({ preferCSSPageSize: true, printBackground: true });
    } finally {
      await context.close();
    }
  }

  function byLibreOffice(data) {
    mkdirSync(scratch, { recursive: true });
    const folder = mkdtempSync(join(scratch, 'word-'));
    try {
      const word = join(folder, `${data.id}.docx`);
      writeFileSync(word, toWord(data));
      // A profile of its own: another LibreOffice may be running, and no setting of a user counts.
      const profile = `-env:UserInstallation=file://${join(folder, 'profile')}`;
      const args = [profile, '--headless', '--convert-to', 'pdf', '--outdir', folder, word];
      const run = spawnSync('soffice', args, { encoding: 'utf8', timeout: 120_000 });
      if (run.status !== 0) {
        throw new Error(`${data.id}: LibreOffice: ${run.error?.message ?? run.stderr}`);
      }
      return readFileSync(join(folder, `${data.id}.pdf`));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  return {
    async print(data) {
      if (data.producer === 'chromium') return withoutClock(await byChromium(data));
      if (data.producer === 'libreoffice') return withoutClock(byLibreOffice(data));
      throw new Error(`${data.id}: unknown producer ${data.producer}`);
    },
    close: async () => browser?.close(),
  };
}
