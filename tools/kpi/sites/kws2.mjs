// KWS2: can everybody read and use the pages? axe-core over every page, in Chromium.
//
// What a part is measured with:
// - Pages: `showcaseSite` (`packages/site/src/examples/showcase.ts`): a page for each part with
//   every variant of every sample of `samples.ts`, in three designs, in `en` and in `ar` (right to
//   left); and every page of the example sites in each of their languages.
// - Each page three times: 390 px wide, the same with the menu open, and 1,280 px wide, under the
//   headers of the design (no style or script inside a page), with reduced motion.
// - Rules: all of axe-core with every impact, `minor` too, also those it has switched off or calls
//   experimental (`target-size`, a paragraph that poses as a heading, …). Two kinds are left out:
//   `color-contrast-enhanced` (7:1, level AAA; our colours promise 4.5:1, level AA) and the rules
//   axe-core itself calls deprecated.
// - Value: the elements axe names, counted once for each rule and state of a page. Target 0. What
//   axe cannot decide (`incomplete`) is counted by rule in the detail and does not fail; that of
//   `color-contrast` also by the reason axe gives.
// - It never passes when a part or a variant was not visited: every variant must be on a page, with
//   a height, in each design, language and state, and no section may be missing that its page
//   names. Without any part there is no reading at all.
//
// `--frame`: only the frame, the header, menu and footer around the sections: the showcase's page
// without a section and the pages of the example sites without theirs. Records nothing.
import { builtScript, loadSite, running, startBrowser, startServer } from './lib.mjs';

export const kpi = {
  id: 'KWS2',
  target: '0 axe violations over every part, variant, design and direction',
};

/** Rules axe-core has but does not run by itself. */
const SWITCHED_ON = [
  'css-orientation-lock',
  'focus-order-semantics',
  'hidden-content',
  'identical-links-same-purpose',
  'meta-refresh-no-exceptions',
  'p-as-heading',
  'table-fake-caption',
  'target-size',
  'td-has-header',
];
const OPTIONS = {
  resultTypes: ['violations', 'incomplete'],
  rules: Object.fromEntries(SWITCHED_ON.map((id) => [id, { enabled: true }])),
};
export const STATES = ['390 px', '390 px with the menu open', '1,280 px'];
const PAGES_AT_ONCE = 3;
const LANGUAGES = ['en', 'ar'];

// ---------- the judge ----------

const elements = (results) => results.reduce((sum, { nodes }) => sum + nodes.length, 0);

/** Counts by name, in the order of the names: `a 1, b 3`. */
const listed = (counts) =>
  [...counts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, count]) => `${name} ${count}`)
    .join(', ');

function mustHaveParts(parts) {
  if (parts.length === 0) throw new Error('no part: `PARTS` of packages/site is empty');
}

/** The variants that a showcase did not show in every state, and the sections that are missing. */
function notVisited(parts, groups, scans) {
  const seen = new Set();
  const lost = [];
  for (const { group, address, state, sections, seen: ids } of scans) {
    for (const { id, part, variant } of sections) {
      if (ids.includes(id)) seen.add([group, state, part, variant].join('\n'));
      else lost.push(`section ${id} (${part}, ${variant}) is not on ${address}, ${state}`);
    }
  }
  for (const { key, variants } of parts) {
    if (variants.length === 0) lost.push(`the part ${key} has no variant`);
    for (const variant of variants) {
      for (const group of groups) {
        for (const state of STATES) {
          if (seen.has([group, state, key, variant].join('\n'))) continue;
          lost.push(`${key}, variant ${variant}, was not visited in ${group}, ${state}`);
        }
      }
    }
  }
  return lost;
}

/**
 * The reading of what was scanned, and `faults`, a line for each thing that is wrong.
 * - `parts`: `[{ key, variants }]`; none throws, except for the frame alone (`frame`).
 * - `groups`: the showcases; each must show every variant.
 * - `scans`: one for each page and state: `{ group, address, state, sections: [{ id, part, variant
 *   }] (what the page should show), seen: [id] (what it showed), violations, incomplete }`, the
 *   last two as axe gives them. `group` is null for a page of an example site.
 */
export function judge({ parts, groups, scans, seconds, frame = false }) {
  if (!frame) mustHaveParts(parts);
  if (scans.length === 0) throw new Error('no page was scanned');
  const faults = frame ? [] : notVisited(parts, groups, scans);
  const missing = faults.length;
  let value = 0;
  const undecided = new Map();
  const reasons = new Map();
  const count = (counts, name, more) => counts.set(name, (counts.get(name) ?? 0) + more);
  for (const { address, state, violations, incomplete } of scans) {
    value += elements(violations);
    for (const { id, impact, help, nodes } of violations) {
      const where = nodes.slice(0, 3).map(({ target, html }) => {
        return `\n    ${target.join(' ')}  ${html.replace(/\s+/g, ' ').slice(0, 160)}`;
      });
      const more = nodes.length > 3 ? `\n    and ${nodes.length - 3} more` : '';
      faults.push(`[${impact}] ${id}: ${help}: ${address}, ${state}${where.join('')}${more}`);
    }
    for (const result of incomplete) {
      count(undecided, result.id, result.nodes.length);
      if (result.id !== 'color-contrast') continue;
      for (const { any = [] } of result.nodes) {
        for (const { data } of any) if (data?.messageKey) count(reasons, data.messageKey, 1);
      }
    }
  }
  const pages = new Set(scans.map(({ address }) => address)).size;
  const variants = parts.reduce((sum, part) => sum + part.variants.length, 0);
  const open = [...undecided.values()].reduce((sum, some) => sum + some, 0);
  const detail = [
    `${pages} pages, each at 390 px, with the menu open and at 1,280 px`,
    frame ? 'the frame alone' : `${parts.length} parts, ${variants} variants`,
    ...(missing > 0 ? [`${missing} times a part, a variant or a section was not visited`] : []),
    `incomplete ${open}${open > 0 ? ` (${listed(undecided)})` : ''}`,
    ...(reasons.size > 0 ? [`contrast undecided for ${listed(reasons)}`] : []),
    `${Math.round(seconds)} s`,
  ].join('; ');
  const reading = `${value} violations on ${pages} pages`;
  return { value, pass: value === 0 && missing === 0, detail, reading, faults };
}

// ---------- the scan ----------

/** Runs in the page: the ids of the sections that are there and have a height. */
const shownSections = () =>
  [...document.querySelectorAll('main > section.part')]
    .filter((section) => section.getBoundingClientRect().height > 0)
    .map((section) => section.id.slice('s-'.length));

async function openMenu(page, address) {
  const menu = page.locator('details.menu-narrow');
  await menu.locator('summary').click();
  const links = menu.locator('a');
  const open = await menu.evaluate((element) => element.open);
  if (!open || !(await links.first().isVisible())) {
    throw new Error(`the menu of ${address} does not open`);
  }
}

/** One page in its three states. A page that did not arrive whole is no page to judge. */
async function scanPage(AxeBuilder, page, job, broken) {
  const { group, url, path: address, page: wanted, menu } = job;
  const sections = wanted.sections.map(({ id, part, variant }) => ({ id, part, variant }));
  const scans = [];
  const mustBeWhole = () => {
    if (broken.length > 0) throw new Error(`${address} is broken: ${broken.join('; ')}`);
  };
  const scan = async (state) => {
    mustBeWhole();
    const seen = await page.evaluate(shownSections);
    const { violations, incomplete } = await new AxeBuilder({ page }).options(OPTIONS).analyze();
    // Pictures further down arrive while it reads.
    mustBeWhole();
    scans.push({ group, address, state, sections, seen, violations, incomplete });
  };
  for (const [width, height, state] of [
    [390, 844, STATES[0]],
    [1280, 800, STATES[2]],
  ]) {
    broken.length = 0;
    await page.setViewportSize({ width, height });
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready.then(() => null));
    await scan(state);
    // Without entries there is no menu, and the state is that of the closed one.
    if (width === 390) {
      if (menu) await openMenu(page, address);
      await scan(STATES[1]);
    }
  }
  return scans;
}

/** Every page of `jobs`, three at a time in one browser. */
async function scanAll(browser, jobs) {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const waiting = [...jobs];
  const scans = [];
  const worker = async () => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    const broken = [];
    page.on('response', (r) => r.status() >= 400 && broken.push(`${r.status()} ${r.url()}`));
    page.on('requestfailed', (request) => {
      const why = request.failure()?.errorText;
      // A picture still on its way when the page is left.
      if (why !== 'net::ERR_ABORTED') broken.push(`${why} ${request.url()}`);
    });
    page.on('pageerror', (error) => broken.push(error.message));
    page.on('console', (m) => m.type() === 'error' && broken.push(m.text()));
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      scans.push(...(await scanPage(AxeBuilder, page, job, broken)));
    }
    await context.close();
  };
  await Promise.all(Array.from({ length: PAGES_AT_ONCE }, worker));
  return scans;
}

const withoutSections = (doc, pages = doc.pages) => ({
  ...doc,
  pages: pages.map((page) => ({ ...page, sections: [] })),
});

/** `measure` over the sources given, for a trial with other parts; `faults` are not printed. */
export async function measureSite(site, { root, frame = false }) {
  const { PARTS, EXAMPLE_SITES, SHOWCASE_DESIGNS, showcaseSite } = site;
  if (!frame) mustHaveParts(PARTS);
  const start = performance.now();
  return running(async (defer) => {
    const browser = await startBrowser(defer);
    const script = await builtScript(root);
    const server = await startServer(defer, { root, site, browser, script });
    const jobs = [];
    const add = async (group, given) => {
      const pages = await server.add(given);
      jobs.push(...pages.map((page) => ({ ...page, group, menu: given.doc.nav.length > 0 })));
    };
    const groups = [];
    for (const [i, design] of SHOWCASE_DESIGNS.entries()) {
      for (const language of LANGUAGES) {
        const { doc, data } = showcaseSite(design, language);
        const group = `design ${i + 1}, ${language}`;
        groups.push(group);
        const key = `design-${i + 1}-${language}`;
        const shown = frame ? withoutSections(doc, doc.pages.slice(0, 1)) : doc;
        await add(group, { key, doc: shown, data, languages: [language] });
      }
    }
    for (const { key, doc } of EXAMPLE_SITES) {
      await add(null, { key, doc: frame ? withoutSections(doc) : doc });
    }
    const scans = await scanAll(browser, jobs);
    if (scans.length !== jobs.length * STATES.length) throw new Error('a page was not scanned');
    const seconds = (performance.now() - start) / 1000;
    return judge({ parts: PARTS, groups, scans, seconds, frame });
  });
}

export async function measure({ argv, root }) {
  const frame = argv.includes('--frame');
  const { faults, ...result } = await measureSite(await loadSite(root), { root, frame });
  for (const fault of faults) console.error(fault);
  return frame ? { ...result, reading: null } : result;
}
