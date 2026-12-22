// Track T13E, check of the documents (T13ES09, Q13.64). Plain node; not product code. Each
// document gets added lines only (no line of the merge base with origin/main is removed from it), and the words each
// must hold are the facts a reader acts on.
import { readFileSync } from 'node:fs';
import { git, mergeBase } from './t13e-lib.mjs';

const base = mergeBase();
const bad = [];
const read = (f) => readFileSync(f, 'utf8');
function needs(file, words) {
  const text = read(file);
  for (const w of words) if (!text.includes(w)) bad.push(`${file} does not mention ${w}`);
}
needs('docs/ARCHITECTURE.md', ['proposeDraftOps', 'aiBuilder.propose', 'templates.aiPropose', 'block-catalogue.json', 'ai:catalogue', 'builder.propose', 'kind_not_allowed', 'runModelSteps']);
needs('docs/HOWTO.md', ['pnpm ai:catalogue']);
needs('docs/THREAT_MODEL.md', ['aiBuilder.propose', 'kind_not_allowed']);
needs('docs/DECISIONS.md', ['## Final build, track T13E', 'T13ES09']);
for (const f of ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/THREAT_MODEL.md', 'docs/DECISIONS.md']) {
  for (const row of git(['diff', '--numstat', base, '--', f]).split('\n').filter(Boolean)) {
    const [, removed] = row.split('\t');
    if (removed !== '0') bad.push(`${f}: ${removed} line(s) of the merge base removed or rewritten (added lines only)`);
  }
}
if (bad.length) {
  console.error(`T13E documents check failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('T13E documents check ok');
