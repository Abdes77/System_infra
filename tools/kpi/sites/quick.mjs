// `node tools/kpi/sites/quick.mjs`: an early reading of speed and weight of the example sites, for
// the steps that make parts. It is no KPI: it records nothing, judges nothing, and exits 1 only
// when it could not measure. The targets (KWS1): at least 95 points, largest content at most 1.8 s,
// HTML, style sheet and script of a page together at most 60 kB.
import { isMain, repoRoot } from '../lib.mjs';
import {
  builtScript,
  loadSite,
  runLighthouse,
  running,
  startBrowser,
  startLighthouseBrowser,
  startServer,
} from './lib.mjs';

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

/** The weight of a page in the language in which it is heaviest. `same`: that page in each one. */
export function weightLine(same) {
  const heaviest = same.reduce((a, b) => (b.weight.html > a.weight.html ? b : a));
  const { html, style, script } = heaviest.weight;
  const parts = [`HTML ${kB(html)} (${heaviest.language})`, `style sheet ${kB(style)}`];
  if (script > 0) parts.push(`script ${kB(script)}`);
  return `${heaviest.site} ${heaviest.page.key}: ${kB(html + style + script)} gzip: ${parts.join(', ')}`;
}

export function speedLine({ site, language }, { score, lcpMs, picture }) {
  const weighs = picture === null ? 'no picture' : `first picture ${kB(picture)}`;
  return `${site} front page (${language}): ${score} points, largest content ${(lcpMs / 1000).toFixed(2)} s, ${weighs}`;
}

async function main(defer) {
  const site = await loadSite(repoRoot);
  const browser = await startBrowser(defer);
  const script = await builtScript(repoRoot);
  const server = await startServer(defer, { root: repoRoot, site, browser, script });
  const fronts = [];
  for (const { key, doc } of site.EXAMPLE_SITES) {
    const pages = await server.add({ key, doc });
    for (const { key: page } of doc.pages) {
      console.log(weightLine(pages.filter((p) => p.page.key === page)));
    }
    const front = pages.find((p) => p.page.path === '/' && p.language === doc.languages[0]);
    if (front === undefined) throw new Error(`${key} has no front page`);
    fronts.push(front);
  }
  // The pictures are drawn; a second browser would only take time from the one that is measured.
  await browser.close();
  const port = await startLighthouseBrowser(defer);
  for (const front of fronts) console.log(speedLine(front, await runLighthouse(port, front)));
}

if (isMain(import.meta.url)) {
  try {
    await running(main);
  } catch (error) {
    console.error(`quick: not measured: ${error.stack ?? error}`);
    process.exitCode = 1;
  }
}
