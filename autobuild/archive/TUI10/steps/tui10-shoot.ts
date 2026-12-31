// Takes the pictures of track TUI10: `node autobuild/steps/tui10-checks.mjs shoot [<name>...]`, while
// `pnpm dev:stack --target e2e` runs. The list is autobuild/reports/TUI10-screens/shots.ts, which the
// steps extend (this file is not edited):
//   import type { Page } from '@playwright/test';
//   export const shots: Record<string, { user: string; open(page: Page, host: string): Promise<void> }> = {
//     'print-dialog': { user: 'admin@gallery.test', open: async (page, host) => { … } },
//   };
// `open` starts on a signed-in page and ends when the screen stands. Each name gives
// <name>-desktop.png (1440 px wide) and <name>-phone.png (390 px), at most 200 kB.
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

let root = dirname(fileURLToPath(import.meta.url));
while (!existsSync(join(root, 'pnpm-workspace.yaml'))) root = dirname(root);
Object.assign(process.env, parseEnv(readFileSync(join(root, '.env.e2e'), 'utf8')));

interface Shot {
  user: string;
  open(page: Page, host: string): Promise<void>;
}
const load = (path: string) => import(pathToFileURL(join(root, path)).href);

async function main(): Promise<void> {
  const { chromium } = await import('@playwright/test');
  const { browserUse } = await load('tools/e2e/browser.mjs');
  const { signIn, tenantHost } = await load('e2e/helpers.ts');
  const { shots } = (await load('autobuild/reports/TUI10-screens/shots.ts')) as { shots: Record<string, Shot> };
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(shots);
  const host = tenantHost('gallery');
  const { launchOptions, ...rest } = browserUse();
  const browser = await chromium.launch({ ...rest, ...launchOptions });
  let failed = false;
  try {
    for (const [width, size] of [
      ['desktop', { width: 1440, height: 900 }],
      ['phone', { width: 390, height: 844 }],
    ] as const) {
      const pages = new Map<string, Page>();
      for (const name of names) {
        const shot = shots[name];
        if (!shot) throw new Error(`shots.ts has no "${name}"`);
        let page = pages.get(shot.user);
        if (!page) {
          page = await (await browser.newContext({ viewport: size })).newPage();
          await signIn(page, shot.user, host);
          pages.set(shot.user, page);
        }
        const file = join(root, 'autobuild/reports/TUI10-screens', `${name}-${width}.png`);
        try {
          await shot.open(page, host);
          await page.screenshot({ path: file, animations: 'disabled' });
          const kb = Math.round(statSync(file).size / 1000);
          console.log(`${name}-${width}.png ${kb} kB${kb > 200 ? ' TOO LARGE' : ''}`);
          if (kb > 200) failed = true;
        } catch (error) {
          failed = true;
          console.error(`${name}-${width}: ${String(error).slice(0, 600)}`);
        }
      }
    }
  } finally {
    await browser.close();
  }
  if (failed) process.exitCode = 1;
}
await main();
