// The build of the browser scripts and the check `site-script`, on made-up trees, and which places
// of a site the check `egress-only` leaves out. Sinks are written in pieces: `no-eval` reads this.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { repoRoot } from '../../checks/lib.mjs';
import { buildSiteScripts, SITE_SCRIPTS } from '../site-script.mjs';

const SITE = 'packages/site';
let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'site-script-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
}

function check(name: string) {
  const run = spawnSync('node', [join(repoRoot, 'tools/checks', `${name}.mjs`), root], {
    encoding: 'utf8',
  });
  return { status: run.status, out: `${run.stdout}${run.stderr}` };
}

const ENTRY = `${SITE}/src/client/index.ts`;
const CHAT = `${SITE}/src/parts/chat/browser.ts`;

describe('buildSiteScripts', () => {
  it('has the two limits', () => {
    expect(SITE_SCRIPTS.map(({ name, limit }) => [name, limit])).toEqual([
      ['site', 15_000],
      ['chat', 25_000],
    ]);
  });

  it('builds the site script of the repository, the same bytes each time', async () => {
    const [first, second] = [
      await buildSiteScripts({ root: repoRoot, write: false }),
      await buildSiteScripts({ root: repoRoot, write: false }),
    ];
    const site = first[0];
    expect(site?.name).toBe('site');
    expect(site?.sha256).toBe(second[0]?.sha256);
    expect(site?.gzip).toBeLessThanOrEqual(15_000);
    expect(site?.contents.toString()).not.toMatch(/sourceMappingURL|^export /m);
  });

  it('writes one file a script and the list, and leaves out a chat that is not there', async () => {
    write({ [ENTRY]: "document.title = 'a';\n", [`${SITE}/dist/chat.js`]: 'old' });
    const built = await buildSiteScripts({ root, write: true });
    const file = readFileSync(join(root, SITE, 'dist/site.js'));
    expect(JSON.parse(readFileSync(join(root, SITE, 'dist/scripts.json'), 'utf8'))).toEqual([
      {
        name: 'site',
        bytes: file.length,
        gzip: gzipSync(file, { level: 9 }).length,
        sha256: createHash('sha256').update(file).digest('hex'),
      },
    ]);
    expect(built.map((s: { name: string }) => s.name)).toEqual(['site']);
    expect(existsSync(join(root, SITE, 'dist/chat.js'))).toBe(false);
  });

  it('builds the chat once its file is there, and needs the site script', async () => {
    write({ [ENTRY]: "document.title = 'a';\n", [CHAT]: "document.title = 'b';\n" });
    const built = await buildSiteScripts({ root, write: false });
    expect(built.map((s: { name: string }) => s.name)).toEqual(['site', 'chat']);
    rmSync(join(root, ENTRY));
    await expect(buildSiteScripts({ root, write: false })).rejects.toThrow();
  });
});

describe('the check site-script', () => {
  const table = JSON.stringify([
    { path: 'src/client/ticket.ts', package: 'altcha-lib' },
    { path: 'src/parts/chat/browser', package: '@erp/inbox-widget-client' },
  ]);
  const uses = "import { solve } from 'altcha-lib';\ndocument.title = solve();\n";
  const library = {
    'node_modules/altcha-lib/package.json': '{ "name": "altcha-lib", "main": "index.js" }',
    'node_modules/altcha-lib/index.js': "export { solve } from './more.js';\n",
    'node_modules/altcha-lib/more.js': "export const solve = () => 'solved';\n",
    [`${SITE}/client-packages.json`]: table,
  };

  it('lets a file import the package the table names for it, with what that brings', () => {
    write({
      ...library,
      [ENTRY]: "import './ticket.ts';\n",
      [`${SITE}/src/client/ticket.ts`]: uses,
    });
    expect(check('site-script')).toMatchObject({ status: 0 });
  });

  it('refuses the same package in another file', () => {
    write({ ...library, [ENTRY]: "import './menu.ts';\n", [`${SITE}/src/client/menu.ts`]: uses });
    const run = check('site-script');
    expect(run.status).toBe(1);
    expect(run.out).toContain(`${SITE}/src/client/menu.ts imports altcha-lib`);
  });

  it('counts a package for the limit', () => {
    const noise = Array.from({ length: 700 }, (_, i) =>
      createHash('sha256').update(`${i}`).digest('base64'),
    ).join('');
    write({
      ...library,
      'node_modules/altcha-lib/more.js': `export const solve = () => '${noise}';\n`,
      [ENTRY]: "import './ticket.ts';\n",
      [`${SITE}/src/client/ticket.ts`]: uses,
    });
    const run = check('site-script');
    expect(run.status).toBe(1);
    expect(run.out).toContain('at most 15000 are allowed');
  });

  it.each([
    ['el.outerHTML = x;', 'innerHTML or outerHTML'],
    ["el['innerHTML'] = x;", 'innerHTML or outerHTML'],
    ["el['inner' + 'HTML'] = x;", 'innerHTML or outerHTML'],
    ['el.setHTMLUnsafe(x);', 'setHTML'],
    ['Document.parseHTMLUnsafe(x);', 'setHTML'],
    ['el.srcdoc = x;', 'srcdoc'],
    ["el.setAttribute('srcdoc', x);", 'srcdoc'],
    ["el.href = 'java' + 'script:' + x;", 'a javascript: address'],
    ["setTimeout('x()', 1);", 'a timer with a text'],
    ["el.insertAdjacentHTML('beforeend', x);", 'insertAdjacentHTML'],
    ['document.write(x);', 'document.write'],
    ['el.ownerDocument.write(x);', 'document.write'],
    ["window['document']?.['write'](x);", 'document.write'],
    ['new DOMParser();', 'DOMParser'],
    ['range.createContextualFragment(x);', 'createContextualFragment'],
    [`${'ev' + 'al'}(x);`, 'eval'],
    [`new ${'Func' + 'tion'}(x);`, 'new Function'],
    [`new window.${'Func' + 'tion'}(x);`, 'new Function'],
    [`${'imp' + 'ort'} /* x */ ('./other.ts');`, 'import('],
    ["el.setAttribute('onclick', x);", "setAttribute('on"],
    ["el['setAttribute']('onclick', x);", "setAttribute('on"],
    ["el.setAttributeNS(null, 'onclick', x);", "setAttribute('on"],
  ])('refuses %s, also in a file nothing imports', (line, what) => {
    write({
      [ENTRY]: "document.title = 'a';\n",
      [`${SITE}/src/parts/form/client.ts`]: `declare const el: any, x: string, range: any;\n${line}\n`,
    });
    const run = check('site-script');
    expect(run.status).toBe(1);
    expect(run.out).toContain(`${SITE}/src/parts/form/client.ts uses ${what}`);
  });

  it('takes only the exact places for browser code', () => {
    write({
      [ENTRY]: "import '../parts/chat/browser.more.ts';\n",
      [`${SITE}/src/parts/chat/browser.more.ts`]: "document.title = 'a';\n",
    });
    const run = check('site-script');
    expect(run.status).toBe(1);
    expect(run.out).toContain(`${ENTRY} imports ../parts/chat/browser.more.ts`);
  });

  it('does not read comments, and leaves the server side alone', () => {
    write({
      [ENTRY]: "// el.innerHTML = x\n/* new DOMParser() */\ndocument.title = 'a';\n",
      [`${SITE}/src/render/a.ts`]: 'el.innerHTML = x;\n',
    });
    expect(check('site-script')).toMatchObject({ status: 0 });
  });
});

describe('the check no-crm-code and a site', () => {
  const words = (word: string) =>
    `export const ${word} = '${word}';\nexport const other = 'a ${word}';\n`;

  it('lets in contact, company and companies in the sources of a site alone', () => {
    for (const word of ['contact', 'company', 'companies']) {
      write({ [`${SITE}/src/parts/a/index.tsx`]: words(word) });
      expect([word, check('no-crm-code').status]).toEqual([word, 0]);
      for (const place of [
        'packages/sites/src/a.ts',
        'packages/ui/src/a.ts',
        'apps/site/src/a.ts',
      ]) {
        write({ [place]: words(word) });
        const run = check('no-crm-code');
        expect([word, place, run.status]).toEqual([word, place, 1]);
        expect(run.out).toContain(`${place}:1: the identifier "${word}"`);
        expect(run.out).toContain(`${place}:2: the word "${word}" in a string`);
        expect(run.out).not.toContain(`${SITE}/src/`);
        rmSync(join(root, place));
      }
    }
  });

  it('refuses the fourth word there too, as an identifier and in a string', () => {
    write({ [`${SITE}/src/a.ts`]: words('deal') });
    const run = check('no-crm-code');
    expect(run.status).toBe(1);
    expect(run.out).toContain(`${SITE}/src/a.ts:1: the identifier "deal"`);
    expect(run.out).toContain(`${SITE}/src/a.ts:2: the word "deal" in a string`);
  });
});

describe('the check egress-only and a site', () => {
  const call = "export const ask = () => fetch('/_s/v');\n";

  it('leaves out the browser places', () => {
    write({
      [`${SITE}/src/client/a.ts`]: call,
      [`${SITE}/src/client/deep/a.ts`]: call,
      [`${SITE}/src/parts/form/client.ts`]: call,
      [CHAT]: call,
      [`${SITE}/src/parts/chat/browser/a.ts`]: call,
    });
    expect(check('egress-only')).toMatchObject({ status: 0 });
  });

  it.each([
    'src/a.ts',
    'src/clients/a.ts',
    'src/parts/form/client.tsx',
    'src/parts/form/client/a.ts',
    'src/parts/a/b/client.ts',
    'src/parts/chat/browsers.ts',
    'src/parts/form/browser.ts',
    'src/render/client.ts',
  ])('reads %s', (file) => {
    write({ [`${SITE}/${file}`]: call });
    expect(check('egress-only').status).toBe(1);
  });

  // What stands there is not read, so on the server it must not run.
  it.each([
    ['src/render/page.tsx', "import { ask } from '../client/a.ts';"],
    ['src/render/page.tsx', "import { ask } from '../client/a.js';"],
    ['src/render/page.tsx', "import { ask } from '../client';"],
    ['src/parts/form/index.tsx', "export { ask } from './client.ts';"],
    ['src/parts/chat/index.tsx', "import { ask } from './browser';"],
    ['../server/src/a.ts', "import { ask } from '../../site/src/client/a.ts';"],
    // The braces stay, and with them the import.
    ['src/render/page.tsx', "import { type Ask } from '../client/a.ts';"],
    ['src/render/page.tsx', "export { type Ask } from '../client/a.ts';"],
  ])('refuses in %s: %s', (file, line) => {
    write({ [`${SITE}/src/client/a.ts`]: call, [join(SITE, file)]: `${line}\n` });
    const run = check('egress-only');
    expect(run.status).toBe(1);
    expect(run.out).toContain('browser code of a site, in server code');
  });

  it('lets browser code import its own, and server code a type', () => {
    write({
      [`${SITE}/src/client/a.ts`]: `import './b.ts';\nexport type Ask = () => void;\n${call}`,
      [`${SITE}/src/client/b.ts`]: call,
      [`${SITE}/src/parts/form/client.ts`]: "import { ask } from '../../client/a.ts';\nask();\n",
      [`${SITE}/src/render/page.tsx`]: "import type { Ask } from '../client/a.ts';\n",
      [`${SITE}/src/render/other.ts`]: "import { client } from './client-list.ts';\n",
    });
    expect(check('egress-only')).toMatchObject({ status: 0 });
  });
});
