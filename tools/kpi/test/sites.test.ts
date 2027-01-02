// The command of the KPIs of the public pages, their judges, the comparison of two trees and the
// pure halves of the early reading. What needs a browser is proven by the commands themselves,
// never here.
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../../packages/site/src/examples/index.ts';
import * as product from '../../../packages/site/src/index.ts';
import { intrusions, remembering } from '../../../packages/site/test/support/read-page.ts';
import { repoRoot } from '../lib.mjs';
import * as kws1 from '../sites/kws1.mjs';
import { judge, kpi, STATES } from '../sites/kws2.mjs';
import * as kws3 from '../sites/kws3.mjs';
import {
  endLauncher,
  firstPictureOf,
  HEADERS,
  nearestWidth,
  PICTURE_BYTES,
  picturesOf,
  readRun,
  running,
  startServer,
} from '../sites/lib.mjs';
import { speedLine, weightLine } from '../sites/quick.mjs';
import { chooseKpis, readingRow, runSites } from '../sites.mjs';

let root = '';
let dir = '';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kpi-sites-'));
  dir = join(root, 'sites');
  for (const folder of [dir, join(root, 'docs'), join(root, 'autobuild')]) mkdirSync(folder);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('choosing the files', () => {
  const names = ['lib.mjs', 'kws10.mjs', 'kws2.mjs', 'quick.mjs', 'kws1.mjs', 'kws2.mjs.bak'];
  const ids = (argv: string[]) => chooseKpis(argv, names).map(({ id }) => id);

  it('takes all of them in the order of their number, or those asked for', () => {
    expect(ids([])).toEqual(['KWS1', 'KWS2', 'KWS10']);
    expect(ids(['--gate'])).toEqual(['KWS1', 'KWS2', 'KWS10']);
    expect(ids(['--only', 'KWS2', '--gate'])).toEqual(['KWS2']);
    expect(ids(['--only', 'KWS10,KWS1'])).toEqual(['KWS1', 'KWS10']);
    expect(ids(['--only=kws2'])).toEqual(['KWS2']);
    expect(chooseKpis(['--only', 'KWS1'], names)).toEqual([{ id: 'KWS1', file: 'kws1.mjs' }]);
  });

  it.each([[['--only', 'KWS3']], [['--only', 'KWS2,KWS3']], [['--only', 'lib']], [['--only']]])(
    'refuses %j',
    (argv) => {
      expect(() => chooseKpis(argv, names)).toThrow(/unknown KPI/);
    },
  );

  it('finds the three in the repository, and each says its own id', () => {
    const there = chooseKpis([], readdirSync(join(repoRoot, 'tools', 'kpi', 'sites')));
    expect(there.map(({ id }) => id)).toEqual(expect.arrayContaining(['KWS1', 'KWS2', 'KWS3']));
    expect([kws1.kpi.id, kpi.id, kws3.kpi.id]).toEqual(['KWS1', 'KWS2', 'KWS3']);
  });
});

describe('the command', () => {
  const printed: string[] = [];
  const put = (n: number, measure: string, id = `KWS${n}`) =>
    writeFileSync(
      join(dir, `kws${n}.mjs`),
      `export const kpi = { id: '${id}', target: 'none' };\nexport async function measure({ argv }) { ${measure} }\n`,
    );
  const run = (...argv: string[]) => {
    printed.length = 0;
    const log = (line: string) => printed.push(line);
    const env = { KWS_STEP: 'S1' };
    return runSites({ argv, root, dir, env, date: '2026-12-23', log, fail: log });
  };
  const kpis = () => JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8'));
  const rows = () =>
    readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
      .trim()
      .split('\n')
      .slice(2);
  const nothingRecorded = () => {
    expect(existsSync(join(root, 'autobuild', 'kpi.json'))).toBe(false);
    expect(existsSync(join(root, 'docs', 'KPI_LOG.md'))).toBe(false);
  };
  const HIT = "return { value: 0, pass: true, detail: 'a | b\\nc', reading: '0 of 5' };";
  const MISS = "return { value: 3, pass: false, detail: 'three', reading: '3 of 5' };";

  it('records a reading with its target, and writes its row', async () => {
    put(1, HIT);
    expect(await run('--gate')).toBe(0);
    expect(kpis()).toEqual({
      KWS1: { value: 0, target: 'none', pass: true, detail: 'a | b\nc' },
    });
    expect(rows()).toEqual(['| 2026-12-23 | S1 | KWS1 | 0 of 5 | target met; a / b c |']);
  });

  it('records a miss too, and fails for it only with --gate', async () => {
    put(1, MISS);
    expect(await run()).toBe(0);
    expect(await run('--gate')).toBe(1);
    expect(kpis().KWS1).toMatchObject({ value: 3, pass: false });
    expect(rows()).toHaveLength(2);
    expect(rows()[1]).toContain('| KWS1 | 3 of 5 | target missed; three |');
  });

  it('records nothing of a trial, and fails for its miss without --gate too', async () => {
    put(1, "return { value: 0, pass: true, detail: 'd', reading: null };");
    put(2, "return { value: 1, pass: false, detail: 'd', reading: null };");
    expect(await run('--only', 'KWS1')).toBe(0);
    expect(await run('--only', 'KWS2')).toBe(1);
    nothingRecorded();
  });

  it.each([
    ['an error', "throw new Error('no part: none')", 'KWS1', /no part: none/],
    ['no value', "return { value: null, pass: true, detail: '', reading: 'r' };", 'KWS1', /value/],
    ['the id of another', HIT, 'KWS7', /says it is KWS7/],
  ])('fails and records nothing on %s', async (_what, body, id, says) => {
    put(1, body, id);
    expect(await run()).toBe(1);
    expect(printed.join('\n')).toMatch(says);
    nothingRecorded();
  });

  it('goes on after one without a reading, and still fails', async () => {
    put(1, "throw new Error('broken')");
    put(2, HIT);
    expect(await run()).toBe(1);
    expect(Object.keys(kpis())).toEqual(['KWS2']);
  });

  it('runs nothing at all when an id is unknown', async () => {
    put(1, HIT);
    expect(await run('--only', 'KWS1,KWS9')).toBe(1);
    expect(printed.join('\n')).toContain('unknown KPI "KWS9"');
    nothingRecorded();
  });

  it('gives the arguments to the file, and names the running step without KWS_STEP', async () => {
    put(1, "return { value: argv.join(' '), pass: true, detail: '', reading: 'r' };");
    writeFileSync(join(root, 'autobuild', 'state.json'), '{"current":{"id":"S9"}}');
    const quiet = () => undefined;
    await runSites({ argv: ['--x'], root, dir, env: {}, log: quiet, fail: quiet });
    expect(kpis().KWS1.value).toBe('--x');
    expect(rows()[0]).toContain('| S9 | KWS1 |');
  });

  it('writes a row of five cells whatever the words are', () => {
    const row = readingRow('d', 's', 'KWS1', { pass: true, reading: 'a|b', detail: 'c\n|d' });
    expect(row.split('|')).toHaveLength(7);
  });
});

describe('the judge of KWS2', () => {
  const parts = [
    { key: 'hero', variants: ['plain', 'split'] },
    { key: 'text', variants: ['plain'] },
  ];
  const groups = ['design 1, en', 'design 1, ar'];
  type Result = { id: string; impact: string; help: string; nodes: object[] };
  type Scan = {
    group: string | null;
    address: string;
    state: string;
    sections: { id: string; part: string; variant: string }[];
    seen: string[];
    violations: Result[];
    incomplete: Result[];
  };
  const result = (impact: string, count = 1, id = 'region'): Result => ({
    id,
    impact,
    help: 'All content is in a landmark',
    nodes: Array.from({ length: count }, (_, i) => ({ target: [`#n${i}`], html: '<p>\n x</p>' })),
  });
  const scans = (): Scan[] =>
    groups.flatMap((group) =>
      parts.flatMap(({ key, variants }) =>
        STATES.map((state) => {
          const sections = variants.map((variant, i) => ({
            id: `${key}-0-${i}`,
            part: key,
            variant,
          }));
          const seen = sections.map(({ id }) => id);
          const address = `/${group}/${key}`;
          return { group, address, state, sections, seen, violations: [], incomplete: [] };
        }),
      ),
    );
  const judged = (all: Scan[], given = parts) =>
    judge({ parts: given, groups, scans: all, seconds: 12.4 });

  it('passes when every variant was visited and nothing was found', () => {
    const all = scans();
    all[0]?.incomplete.push(result('serious', 2, 'color-contrast'));
    all[1]?.incomplete.push(result('minor', 1, 'b'), result('serious', 1, 'color-contrast'));
    expect(judged(all)).toEqual({
      value: 0,
      pass: true,
      reading: '0 violations on 4 pages',
      detail:
        '4 pages, each at 390 px, with the menu open and at 1,280 px; 2 parts, 3 variants; incomplete 4 (b 1, color-contrast 3); 12 s',
      faults: [],
    });
  });

  it('says on how many pages the question on visits was shown, and judges it as strictly', () => {
    const [one] = scans() as [Scan];
    const shown = (state: string, violations: Result[] = []) => ({
      ...{ ...one, address: '/a/_s/c', sections: [], seen: [], question: true },
      ...{ state, violations },
    });
    const all = [...scans(), shown('390 px, the question'), shown('1,280 px, the question')];
    expect(judged(all)).toMatchObject({ value: 0, pass: true });
    expect(judged(all).detail).toContain('; the question on visits on 1 pages, at both widths, ');
    const bad = [...all, shown('390 px, the question', [result('minor')])];
    expect(judged(bad)).toMatchObject({ value: 1, pass: false });
  });

  it('says for what reasons a contrast was not decided', () => {
    const all = scans();
    const open = result('serious', 3, 'color-contrast');
    const why = ['bgOverlap', 'bgImage', 'bgOverlap'];
    open.nodes = open.nodes.map((node, i) => ({
      ...node,
      any: [{ data: { messageKey: why[i] } }],
    }));
    all[0]?.incomplete.push(open);
    expect(judged(all)).toMatchObject({ value: 0, pass: true });
    expect(judged(all).detail).toContain('; contrast undecided for bgImage 1, bgOverlap 2; ');
  });

  it('counts every element, of the lowest impact too, and names where it is', () => {
    const all = scans();
    all[4]?.violations.push(result('minor', 5));
    const { value, pass, faults } = judged(all);
    expect({ value, pass }).toEqual({ value: 5, pass: false });
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain('[minor] region');
    expect(faults[0]).toContain('/design 1, en/text, 390 px with the menu open');
    expect(faults[0]).toContain('and 2 more');
  });

  it('counts what it finds on a page of an example site', () => {
    const [one] = scans() as [Scan];
    const example = { ...one, group: null, address: '/craftsman/', sections: [], seen: [] };
    const all = [...scans(), { ...example, violations: [result('minor')] }];
    expect(judged(all)).toMatchObject({ value: 1, pass: false });
  });

  it.each([
    ['in one state', (s: Scan) => s.state !== '1,280 px'],
    ['in one direction', (s: Scan) => s.group !== 'design 1, ar'],
    ['at all', (s: Scan) => !s.address.endsWith('text')],
  ])('fails when a part was not visited %s', (_what, keep) => {
    const { value, pass, detail, faults } = judged(scans().filter(keep));
    expect({ value, pass }).toEqual({ value: 0, pass: false });
    expect(detail).toContain('not visited');
    expect(faults.join('\n')).toMatch(/text, variant plain, was not visited in design 1/);
  });

  it('fails when no page names a variant, or a part has none', () => {
    const more = [parts[0], { key: 'text', variants: ['plain', 'wide'] }] as typeof parts;
    expect(judged(scans(), more)).toMatchObject({ value: 0, pass: false });
    expect(judged(scans(), [...parts, { key: 'bare', variants: [] }]).pass).toBe(false);
  });

  it('fails when a section its page names was left out, though its variant is seen elsewhere', () => {
    const all = scans();
    all[0]?.sections.push({ id: 'hero-1-0', part: 'hero', variant: 'plain' });
    const { pass, faults } = judged(all);
    expect(pass).toBe(false);
    expect(faults).toEqual(['section hero-1-0 (hero, plain) is not on /design 1, en/hero, 390 px']);
  });

  it('gives no reading without a part or a page', () => {
    expect(() => judged(scans(), [])).toThrow(/^no part/);
    expect(() => judged([])).toThrow(/no page/);
  });

  it('judges the frame alone without any part, and as strictly', () => {
    const [one] = scans() as [Scan];
    const frame = { ...one, sections: [], seen: [] };
    const over = (violations: Result[]) =>
      judge({ parts: [], groups, scans: [{ ...frame, violations }], seconds: 1, frame: true });
    expect(over([])).toMatchObject({ value: 0, pass: true });
    expect(over([result('minor')])).toMatchObject({ value: 1, pass: false });
  });
});

describe('the judge of KWS1', () => {
  const runs = (score = 98, lcpMs = 1500) =>
    Array.from({ length: kws1.RUNS }, () => ({ score, lcpMs, picture: 38_000 }));
  const weight = (html = 3000, script = 500) => ({ html, style: 4000, script });
  const judged = (
    measured = [{ path: '/a/', runs: runs() }],
    weights = [{ path: '/a/', weight: weight() }],
  ) => kws1.judge({ measured, weights });

  it('passes at the targets, and names the worst page of each number', () => {
    const { value, pass, detail, reading } = judged(
      [
        { path: '/a/', runs: runs(95, 900) },
        { path: '/b/', runs: runs(99, 1800) },
      ],
      [
        { path: '/a/', weight: weight(41_000, 15_000) },
        { path: '/c/', weight: weight(10_000, 15_000) },
      ],
    );
    expect(value).toEqual({ score: 95, lcpMs: 1800, bytes: 60_000, scriptBytes: 15_000 });
    expect(pass).toBe(true);
    expect(detail).toContain('worst score 95 on /a/ (first picture 38.0 kB)');
    expect(detail).toContain('latest largest content 1.80 s on /b/');
    expect(detail).toContain('heaviest of 2 pages /a/: 60000 bytes, of them script 15000');
    expect(detail).toContain('pictures weigh 20 to 60 kB at 480 px and 60 to 150 kB at 960 px');
    expect(reading).toBe('95 points, largest content 1.80 s, 60.0 kB with 15.0 kB script');
  });

  it.each([
    ['94 points', judged([{ path: '/a/', runs: runs(94) }])],
    ['1,801 ms', judged([{ path: '/a/', runs: runs(98, 1801) }])],
    ['60,001 bytes', judged(undefined, [{ path: '/a/', weight: weight(55_501) }])],
    ['a script of 15,001 bytes', judged(undefined, [{ path: '/a/', weight: weight(9, 15_001) }])],
  ])('misses with %s', (_what, { pass }) => {
    expect(pass).toBe(false);
  });

  it('misses for one page among good ones, and counts the median, not the best run', () => {
    const good = { path: '/a/', runs: runs() };
    expect(judged([good, { path: '/b/', runs: runs(94) }, good]).pass).toBe(false);
    const mixed = [2000, 1700, 1900, 1750, 1850].map((lcpMs) => ({ ...runs()[0], lcpMs }));
    expect(judged([{ path: '/a/', runs: mixed as never }]).value.lcpMs).toBe(1850);
    const once = [2000, 1700, 1700, 1700, 2000].map((lcpMs) => ({ ...runs()[0], lcpMs }));
    expect(judged([{ path: '/a/', runs: once as never }]).pass).toBe(true);
  });

  it('gives no reading without a page, or with fewer runs', () => {
    expect(() => judged([])).toThrow(/no page/);
    expect(() => judged(undefined, [])).toThrow(/no page/);
    expect(() => judged([{ path: '/a/', runs: runs().slice(1) }])).toThrow(/4 runs, not 5/);
  });

  it('measures the front page and the heaviest other one, in the default language', () => {
    const page = (path: string, language: string, html: number) => ({
      page: { path },
      language,
      weight: weight(html),
    });
    const [front, about, menu] = [page('/', 'ar', 9), page('/about', 'ar', 5), page('/m', 'ar', 7)];
    const pages = [page('/', 'en', 1), page('/m', 'en', 99), about, front, menu];
    expect(kws1.pagesToMeasure(pages, 'ar')).toEqual([front, menu]);
    expect(() => kws1.pagesToMeasure([about], 'ar')).toThrow(/no front page/);
    expect(() => kws1.pagesToMeasure([front], 'ar')).toThrow(/no second page/);
  });
});

describe('the judge of KWS3', () => {
  const found = {
    documents: 10_000,
    exceptions: 0,
    intrusions: 0,
    refused: 0,
    pages: 9_900,
    compared: 200,
    parts: { hero: 200, text: 4_000 } as Record<string, number>,
    seconds: 61.4,
  };

  it('passes when nothing was found, and says how often each part was rendered', () => {
    expect(kws3.judge(found)).toEqual({
      value: { documents: 10_000, exceptions: 0, intrusions: 0 },
      pass: true,
      reading: '10000 documents, 0 exceptions, 0 intrusions',
      detail:
        '8000 hostile documents, 0 of them refused, and 2000 broken ones; 9900 pages read, 200 of them in Chromium too; parts by pages: hero 200, text 4000; 61 s',
    });
  });

  it.each([
    ['one intrusion', { intrusions: 1 }],
    ['one exception', { exceptions: 1 }],
    ['a hostile document that was refused', { refused: 1 }],
    ['a part that was never rendered', { parts: { hero: 0, text: 4_000 } }],
    ['a part that was rendered too rarely', { parts: { hero: 199, text: 4_000 } }],
    ['a document too few', { documents: 9_999 }],
    ['a page too few in the browser', { compared: 199 }],
  ])('misses with %s', (_what, change) => {
    expect(kws3.judge({ ...found, ...change }).pass).toBe(false);
  });

  it('names a part that is too rare, and gives no reading without a part', () => {
    const { detail } = kws3.judge({ ...found, parts: { hero: 0, text: 4_000 } });
    expect(detail).toContain('in fewer than 200 pages: hero');
    expect(() => kws3.judge({ ...found, parts: {} })).toThrow(/^no part/);
  });

  it('is for 10,000 documents, 200 of them in the browser', () => {
    expect(kws3.COUNTS).toEqual({ hostile: 8_000, broken: 2_000, inBrowser: 200 });
  });
});

describe('the eyes of KWS3', () => {
  const [example] = EXAMPLE_SITES;
  if (example === undefined) throw new Error('no example');
  const { doc } = example;
  const own = (path: string) => `/_s/${path}`;
  const raw: product.SiteBase = {
    style: own('site.css'),
    script: own('site.js'),
    chatScript: null,
    version: 'v',
    image: (id, width) => own(`image/${id}/${width}`),
    page: (key, language) => `https://site.example.com/${language}/${key}`,
    own,
    visits: null,
    signup: () => null,
    preview: false,
    footerSlot: null,
  };
  const read = (planted: string) => {
    const base = remembering(raw);
    const twin = product.renderPage({ doc, pageKey: 'home', language: 'sv', data: {}, base });
    const html = twin.replace('</main>', `${planted}</main>`);
    return intrusions(html, { base, doc, data: {}, twin }).map(({ kind }) => kind);
  };

  it('the reader finds what is planted, and nothing in an honest page', () => {
    expect(read('')).toEqual([]);
    expect(read('<p onclick="zq7()">a</p>')).toEqual(['handler', 'mark', 'skeleton']);
    expect(read('<img src="//zq7.example.com/x" alt="">')).toEqual(['address', 'skeleton']);
  });

  it('a page becomes a line for each element, comment and declaration', () => {
    const page = '<!DOCTYPE html><html><body><p b="2" A="1&amp;">x<!--c--></p><br></body></html>';
    expect(kws3.treeRead(page)).toEqual([
      '[0,"!doctype html"]',
      '[0,"html"]',
      '[1,"body"]',
      '[2,"p","a","1&","b","2"]',
      '[3,"comment","c"]',
      '[2,"br"]',
    ]);
  });

  it.each([
    ['another element', '<p>a</p>', '<b>a</b>', 'line 0'],
    ['an element more', '<p>a</p>', '<p>a</p><b></b>', 'read nothing'],
    ['an element less', '<p>a</p><b></b>', '<p>a</p>', 'built nothing'],
    ['another nesting', '<p><b></b></p>', '<p></p><b></b>', 'line 1'],
    ['the name of an attribute', '<p title="x">a</p>', '<p onclick="x">a</p>', 'onclick'],
    ['an address', '<a href="/a">a</a>', '<a href="/b">a</a>', '/b'],
    ['a comment', '<p>a</p>', '<!--a--><p>a</p>', 'comment'],
  ])('the comparison finds %s', (_what, one, other, says) => {
    const [read, built] = [kws3.treeRead(one), kws3.treeRead(other)];
    expect(kws3.firstDifference(read, built)).toContain(says);
    expect(kws3.firstDifference(read, [...read])).toBeNull();
  });

  it('a style sheet is one of an honest design in other colours, or it is reported', () => {
    const wrong = kws3.sheetReader(product);
    const colors = product.designFrom({ main: '#0a7f3c', accent: '#c02', dark: true });
    const design = { ...doc.design, colors };
    const css = product.siteCss(design);
    expect(wrong(css)).toEqual([]);
    expect(wrong(product.siteCss(null as never))).toEqual([]);
    for (const bad of [
      css.replace(colors.main, 'red'),
      css.replace(colors.main, `${colors.main};--x:1`),
      css.replace(':root{', ':root{--more:1;'),
      css.replace('color-scheme:dark', 'color-scheme:none'),
      `${css}p{color:red}`,
      `p{color:red}${css}`,
      css.replace('--radius:', '--radius:1px'),
      '',
    ]) {
      expect(wrong(bad)).toContain('no sheet of an honest design');
    }
    expect(wrong(`${css}p{background:url(//a.example.com)}`)).toContain('fetches //a.example.com');
    expect(wrong(`${css}</style>`)).toContain('holds <');
  });

  it('names every page and language a caller can ask for, whatever the document is', () => {
    const pages = [{ key: 'a' }, null, { key: 7 }, 'x', { key: 'b' }];
    expect(kws3.choices({ pages, languages: ['en', 3, 'ar'] } as never)).toEqual({
      keys: ['a', 'b'],
      languages: ['en', 'ar'],
    });
    for (const broken of [null, {}, { pages: 7, languages: 'en' }]) {
      expect(kws3.choices(broken as never)).toEqual({ keys: [], languages: [] });
    }
  });
});

describe('the pictures', () => {
  it('weigh what the readings promise, and any width gets the nearest', () => {
    expect(PICTURE_BYTES.get(480)).toEqual([20_000, expect.any(Number), 60_000]);
    expect(PICTURE_BYTES.get(960)).toEqual([60_000, expect.any(Number), 150_000]);
    expect([1, 480, 719, 721, 800, 1300, 99_999].map((w) => nearestWidth(w))).toEqual([
      480, 480, 480, 960, 960, 1440, 1920,
    ]);
  });

  it('are found in a document with their shape, which is kept that of a photograph', () => {
    const doc = {
      image: 'not-a-picture',
      pages: [{ a: { image: 'one', width: 800, height: 600 } }, null, 'x'],
      b: [{ image: 'two', width: 10_000, height: 1 }],
    };
    expect([...picturesOf(doc)]).toEqual([
      ['one', 1.33],
      ['two', 2.5],
    ]);
  });
});

describe('the server', () => {
  const site = {
    renderPage: (x: {
      pageKey: string;
      language: string;
      base: { page(k: string, l: string): string };
    }) => `<p>${x.pageKey} ${x.language} ${x.base.page('about', x.language)}</p>`.padEnd(2000),
    siteCss: () => 'p{margin:0}',
    SITE_FONTS: [{ file: 'fonts/a.woff2', source: 'a.woff2' }],
  };
  const doc = {
    languages: ['en', 'pt-BR'],
    design: {},
    pages: [
      { key: 'home', path: '/' },
      { key: 'about', path: '/about' },
    ],
    picture: { image: 'p1', width: 800, height: 600 },
  };
  const bytes = (n: number) => Buffer.alloc(n, 1).toString('base64');
  const drawing = (widths: [number, number][]) => ({
    newPage: async () => ({
      evaluate: async () => widths.map(([width, size]) => [width, bytes(size)]),
      close: async () => undefined,
    }),
  });
  const photo = [...PICTURE_BYTES].map(([w, [, aim]]) => [w, aim] as [number, number]);

  it('sends pages, style, fonts and pictures with the headers of the design', async () => {
    writeFileSync(join(root, 'a.woff2'), 'font');
    let origin = '';
    await running(async (defer: (end: () => unknown) => void) => {
      const server = await startServer(defer, { root, site, browser: drawing(photo) } as never);
      origin = server.origin;
      expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const pages = await server.add({ key: 'x', doc } as never);
      expect(pages.map((p: { path: string }) => p.path)).toEqual([
        '/x/',
        '/x/about',
        '/x/pt-br/',
        '/x/pt-br/about',
      ]);
      for (const [path, type, packed] of [
        ['/x/pt-br/about', 'text/html; charset=utf-8', 'gzip'],
        ['/x/_s/site.css', 'text/css; charset=utf-8', 'gzip'],
        ['/x/_s/site.js', 'text/javascript; charset=utf-8', null],
        ['/x/_s/fonts/a.woff2', 'font/woff2', null],
        ['/x/_s/image/p1/700', 'image/webp', null],
      ] as const) {
        const response = await fetch(origin + path);
        expect([path, response.status]).toEqual([path, 200]);
        expect(response.headers.get('content-type')).toBe(type);
        expect(response.headers.get('content-encoding')).toBe(packed);
        for (const [name, value] of Object.entries(HEADERS)) {
          expect(response.headers.get(name)).toBe(value);
        }
        await response.arrayBuffer();
      }
      const picture = await fetch(`${origin}/x/_s/image/p1/1`);
      expect((await picture.arrayBuffer()).byteLength).toBe(PICTURE_BYTES.get(480)?.[1]);
      expect(await (await fetch(`${origin}/x/about`)).text()).toContain(
        `about en ${origin}/x/about`,
      );
      for (const path of ['/', '/x/none', '/x/_s/image/p2/480', '/x/_s/image/p1/1e3']) {
        const response = await fetch(origin + path);
        expect([path, response.status]).toEqual([path, 404]);
        expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      }
      // The script of a page with the question on visits asks this, and then does nothing.
      const where = await fetch(`${origin}/_s/where`);
      expect([where.status, await where.json()]).toEqual([200, { do: 'nothing' }]);
      // The weight is what goes over the line.
      expect(pages[0]?.weight.html).toBeLessThan(200);
    });
    await expect(fetch(origin)).rejects.toThrow();
  });

  it('puts up a page that was rendered elsewhere, as it is, with what it needs', async () => {
    writeFileSync(join(root, 'a.woff2'), 'font');
    await running(async (defer: (end: () => unknown) => void) => {
      const server = await startServer(defer, { root, site, browser: drawing(photo) } as never);
      const base = server.baseOf('d', (page: string, language: string) => `/${language}/${page}`);
      expect(base.page('home', 'en')).toBe(`${server.origin}/d/en/home`);
      const url = await server.show({
        base,
        design: {},
        images: [['p', 1.5]],
        path: '/d/',
        html: '<b>as it is',
      } as never);
      const page = await fetch(url);
      expect(await page.text()).toBe('<b>as it is');
      expect(page.headers.get('content-security-policy')).toBe(HEADERS['content-security-policy']);
      for (const path of [base.style, base.script, base.own('fonts/a.woff2'), base.image('p', 9)]) {
        expect([path, (await fetch(server.origin + path)).status]).toEqual([path, 200]);
      }
    });
  });

  it('refuses a picture lighter than a photograph', async () => {
    writeFileSync(join(root, 'a.woff2'), 'font');
    await running(async (defer: (end: () => unknown) => void) => {
      const browser = drawing(photo.map(([w]) => [w, 900]));
      const server = await startServer(defer, { root, site, browser } as never);
      await expect(server.add({ key: 'x', doc } as never)).rejects.toThrow(/weighs 900 bytes/);
    });
  });
});

describe('the end of what was started', () => {
  it('comes after the work and after an error, the last first, even when one cannot end', async () => {
    const listening = process.listenerCount('SIGHUP');
    for (const fails of [false, true]) {
      const ended: number[] = [];
      const work = running(async (defer: (end: () => unknown) => void) => {
        defer(() => ended.push(1));
        defer(() => {
          throw new Error('of the test: cannot end');
        });
        defer(() => ended.push(2));
        if (fails) throw new Error('broken');
        return 'done';
      });
      if (fails) await expect(work).rejects.toThrow('broken');
      else expect(await work).toBe('done');
      expect(ended).toEqual([2, 1]);
    }
    expect(process.listenerCount('SIGHUP')).toBe(listening);
  });

  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const)('comes on %s', async (signal, code) => {
    const file = join(root, 'work.mjs');
    writeFileSync(
      file,
      `import { running } from ${JSON.stringify(join(repoRoot, 'tools/kpi/sites/lib.mjs'))};
await running(async (defer) => {
  defer(async () => { await new Promise((done) => setTimeout(done, 20)); console.log('ended'); });
  console.log('started');
  await new Promise((done) => setTimeout(done, 60_000));
});`,
    );
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (String(chunk).includes('started')) child.kill(signal);
    });
    expect(await once(child, 'close')).toEqual([code, null]);
    expect(out).toBe('started\nended\n');
  });
});

describe('the end of the browser of Lighthouse', () => {
  const launched = (exitCode: number | null, signalCode: string | null) => {
    const chromeProcess = Object.assign(new EventEmitter(), { exitCode, signalCode });
    const said: string[] = [];
    return { said, chromeProcess, kill: () => said.push('kill') };
  };

  it('waits until a running one is closed', async () => {
    const launcher = launched(null, null);
    const ended = endLauncher(launcher as never).then(() => launcher.said.push('ended'));
    await new Promise((done) => setTimeout(done, 20));
    expect(launcher.said).toEqual(['kill']);
    launcher.chromeProcess.emit('close');
    await ended;
    expect(launcher.said).toEqual(['kill', 'ended']);
  });

  it.each([
    ['exited', 1, null],
    ['was killed or crashed', null, 'SIGSEGV'],
  ])('does not wait for one that %s, and still clears its folder', async (_what, code, signal) => {
    const launcher = launched(code, signal);
    await endLauncher(launcher as never);
    expect(launcher.said).toEqual(['kill']);
  });

  it('has nothing to do for one that never started', async () => {
    await endLauncher({} as never);
  });
});

describe('the early reading', () => {
  const page = (language: string, html: number, script = 0) => ({
    site: 'craftsman',
    language,
    page: { key: 'home' },
    weight: { html, style: 1500, script },
  });
  const image =
    '<img class="a" src="/c/_s/image/door-1/960" srcset="x"><img src="/c/_s/image/b/480">';
  const lhr = {
    categories: { performance: { score: 0.957 } },
    audits: {
      'largest-contentful-paint': { numericValue: 1723.6 },
      'network-requests': {
        details: {
          items: [
            { url: 'http://h/c/_s/image/b/480', transferSize: 5 },
            { url: 'http://h/c/_s/image/door-1/960', transferSize: 99_609 },
          ],
        },
      },
    },
  };

  it('says the weight of a page in its heaviest language, with the script once there is one', () => {
    expect(weightLine([page('sv', 900), page('en', 2400)])).toBe(
      'craftsman home: 3.9 kB gzip: HTML 2.4 kB (en), style sheet 1.5 kB',
    );
    expect(weightLine([page('sv', 900, 3000)])).toBe(
      'craftsman home: 5.4 kB gzip: HTML 0.9 kB (sv), style sheet 1.5 kB, script 3.0 kB',
    );
  });

  it('reads score, largest content and the weight of the first picture of the page', () => {
    expect(firstPictureOf(image)).toBe('door-1');
    const run = readRun(lhr, image);
    expect(run).toEqual({ score: 96, lcpMs: 1724, picture: 99_609 });
    expect(speedLine({ site: 'craftsman', language: 'sv' }, run)).toBe(
      'craftsman front page (sv): 96 points, largest content 1.72 s, first picture 99.6 kB',
    );
    const bare = readRun(lhr, '<p>');
    expect(bare.picture).toBeNull();
    expect(speedLine({ site: 'a', language: 'sv' }, bare)).toContain('no picture');
  });

  it.each([
    ['an error of the run', { ...lhr, runtimeError: { message: 'NO_FCP' } }, /NO_FCP/],
    ['no score', { ...lhr, categories: { performance: { score: null } } }, /no score/],
    ['no largest content', { ...lhr, audits: {} }, /no largest content/],
    [
      'a picture that never came',
      { ...lhr, audits: { ...lhr.audits, 'network-requests': {} } },
      /was not loaded/,
    ],
    ['nothing', undefined, /no score/],
  ])('gives no reading for %s', (_what, given, says) => {
    expect(() => readRun(given as never, image)).toThrow(says);
  });
});
