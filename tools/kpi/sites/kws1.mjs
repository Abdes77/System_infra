// KWS1: are the pages fast on a phone? Lighthouse and the weight, over the example sites.
//
// - Speed: of each example site, in its default language, the front page and the heaviest other
//   page, five runs each on the simulated phone Lighthouse has by default, the median of each number.
// - Weight: HTML, style sheet and script under gzip together, of every page in every language. The
//   heaviest page is the one that weighs most in this sense; pictures and fonts are not in it, but
//   in the speed.
// - Every page holds the question on visits, as with `sites.tracking` on: the heavier of the two.
// - Value: the worst page of each number, `{ score, lcpMs, bytes, scriptBytes }`.
// - It never flatters: the pages come with the headers of the design from a server that packs them
//   as they are packed for a visitor, the pictures weigh what photographs do (`PICTURE_BYTES`; the
//   server refuses others), and a run without a score or a largest content is no reading.
import {
  builtScript,
  loadSite,
  PICTURE_BYTES,
  runLighthouse,
  running,
  startBrowser,
  startLighthouseBrowser,
  startServer,
} from './lib.mjs';

export const RUNS = 5;
export const TARGETS = { score: 95, lcpMs: 1_800, bytes: 60_000, scriptBytes: 15_000 };

export const kpi = {
  id: 'KWS1',
  target:
    'every measured page at least 95 points and its largest content after at most 1,800 ms; every page at most 60,000 bytes gzip of HTML, style sheet and script, the script at most 15,000',
};

const bytesOf = ({ html, style, script }) => html + style + script;
const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;

/** The front page of a site and the heaviest of its other pages, in its default language. */
export function pagesToMeasure(pages, language) {
  const own = pages.filter((page) => page.language === language);
  const front = own.find(({ page }) => page.path === '/');
  if (front === undefined) throw new Error('a site has no front page');
  const others = own.filter((page) => page !== front);
  if (others.length === 0) throw new Error('a site has no second page');
  return [front, others.reduce((a, b) => (bytesOf(b.weight) > bytesOf(a.weight) ? b : a))];
}

export function median(numbers) {
  if (numbers.length % 2 === 0) throw new Error('a median of an even count');
  return [...numbers].sort((a, b) => a - b)[(numbers.length - 1) / 2];
}

/**
 * The reading.
 * - `measured`: `[{ path, runs: [{ score, lcpMs, picture }] }]`, the runs as `readRun` gives them.
 * - `weights`: `[{ path, weight: { html, style, script } }]` of every page.
 */
export function judge({ measured, weights }) {
  if (measured.length === 0 || weights.length === 0) throw new Error('no page was measured');
  const pages = measured.map(({ path, runs }) => {
    if (runs.length !== RUNS) throw new Error(`${path} has ${runs.length} runs, not ${RUNS}`);
    return {
      path,
      score: median(runs.map((run) => run.score)),
      lcpMs: median(runs.map((run) => run.lcpMs)),
      picture: runs[0].picture,
    };
  });
  const least = (of) => pages.reduce((a, b) => (of(b) < of(a) ? b : a));
  const slowest = least(({ score }) => score);
  const latest = least(({ lcpMs }) => -lcpMs);
  const heaviest = weights.reduce((a, b) => (bytesOf(b.weight) > bytesOf(a.weight) ? b : a));
  const value = {
    score: slowest.score,
    lcpMs: latest.lcpMs,
    bytes: bytesOf(heaviest.weight),
    scriptBytes: Math.max(...weights.map(({ weight }) => weight.script)),
  };
  const pass =
    value.score >= TARGETS.score &&
    value.lcpMs <= TARGETS.lcpMs &&
    value.bytes <= TARGETS.bytes &&
    value.scriptBytes <= TARGETS.scriptBytes;
  const first = ({ picture }) => (picture === null ? 'no picture' : `first picture ${kB(picture)}`);
  const range = (width) => {
    const [from, , to] = PICTURE_BYTES.get(width);
    return `${from / 1000} to ${to / 1000} kB at ${width} px`;
  };
  const detail = [
    `${pages.length} pages, the median of ${RUNS} runs each`,
    `worst score ${value.score} on ${slowest.path} (${first(slowest)})`,
    `latest largest content ${seconds(value.lcpMs)} on ${latest.path} (${first(latest)})`,
    `heaviest of ${weights.length} pages ${heaviest.path}: ${value.bytes} bytes, of them script ${heaviest.weight.script}`,
    `pictures weigh ${range(480)} and ${range(960)}`,
    ...pages.map(
      (page) => `${page.path} ${page.score} points, ${seconds(page.lcpMs)}, ${first(page)}`,
    ),
  ].join('; ');
  const reading = `${value.score} points, largest content ${seconds(value.lcpMs)}, ${kB(value.bytes)} with ${kB(value.scriptBytes)} script`;
  return { value, pass, detail, reading };
}

export async function measure({ root }) {
  const site = await loadSite(root);
  const script = await builtScript(root);
  return running(async (defer) => {
    const browser = await startBrowser(defer);
    const server = await startServer(defer, { root, site, browser, script });
    const chosen = [];
    const weights = [];
    for (const { key, doc } of site.EXAMPLE_SITES) {
      const pages = await server.add({ key, doc, visits: 'on' });
      weights.push(...pages);
      chosen.push(...pagesToMeasure(pages, doc.languages[0]));
    }
    // The pictures are drawn; a second browser would only take time from the one that is measured.
    await browser.close();
    const port = await startLighthouseBrowser(defer);
    const measured = [];
    for (const page of chosen) {
      const runs = [];
      while (runs.length < RUNS) runs.push(await runLighthouse(port, page));
      measured.push({ path: page.path, runs });
    }
    return judge({ measured, weights });
  });
}
