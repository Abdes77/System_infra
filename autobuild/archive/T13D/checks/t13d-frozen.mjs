// Track T13D, step T13DS05 (Q13.49): permissions.md gains the clause on stored AI conversation
// text as a new item §5.5 (the design calls it §5.4, which main already uses for file bytes), with
// the design's wording, nothing else of the file changes, and docs/DECISIONS.md holds its
// `- CONTRACT` record line naming the step's review report. Plain node.
import { atBase, bad, finish, needs, ok, read } from './t13d-lib.mjs';

const FILE = 'docs/contracts/permissions.md';
const now = read(FILE);
const before = atBase(FILE) ?? '';
const clause = now.split('\n').find((l) => l.startsWith('- **5.5** AI conversation text'));
ok(Boolean(clause), `${FILE}: no line starting "- **5.5** AI conversation text"`);
if (clause) {
  needs(`${FILE} §5.5`, clause, [
    'decision 023',
    'shown only to the user who asked it',
    'access digest',
    'at most 200',
    '`getMany`',
    'withheld',
    'Components in answers hold references and are read again through the store',
  ]);
}
// Every line of the file at the track's start is still there, in the same order.
const kept = now.split('\n').filter((l) => l !== clause);
ok(kept.join('\n').trim() === before.trim(), `${FILE}: only the new §5.5 line may be added; other lines changed`);
const at = now.indexOf('- **5.5**');
ok(at > now.indexOf('- **5.4**') && at < now.indexOf('## 6.'), `${FILE}: §5.5 must follow §5.4 inside section 5`);

const decisions = read('docs/DECISIONS.md').split('\n');
const record = decisions.find(
  (l) => l.startsWith('- CONTRACT') && l.includes('`docs/contracts/permissions.md`') && l.includes('5.5'),
);
ok(Boolean(record), 'docs/DECISIONS.md has no "- CONTRACT" line for docs/contracts/permissions.md naming §5.5');
if (record) ok(record.includes('autobuild/reports/T13DS05.review.md'), 'the CONTRACT line must name the review autobuild/reports/T13DS05.review.md');
if (bad.length === 0) console.log(`clause: ${clause}`);
finish('t13d frozen clause');
