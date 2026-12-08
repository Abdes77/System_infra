// Tests of the frozen-contract guard (docs/design/part-00.md, "Q0.1"; the contract is in the
// brief of step P00S01): the check tools/checks/frozen.mjs (`checkFrozen`, `checkReviewed`,
// `frozenFiles`, `BASELINE_SHA256`) and the command tools/contract/record.mjs (`record`).
// They were written before the code: both modules are loaded inside `guard()` and `recorder()`
// through a path held in a variable, so this file is collected while they do not exist.
// Importing a module runs nothing; only `node <file>` runs its command. A function may return
// its result or a promise of it: every call is awaited.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'frozen.mjs');
const recordFile = join(repo, 'tools', 'contract', 'record.mjs');
const fixtures = join(repo, 'tools', 'checks', 'fixtures', 'frozen');

type Result<T> = T | Promise<T>;
interface Guard {
  checkFrozen: (o: { root: string; baselineSha256?: string }) => Result<string[]>;
  checkReviewed: (o: { root: string }) => Result<string[]>;
  frozenFiles: (root: string) => Result<string[]>;
  BASELINE_SHA256: string;
}
type RecordFn = (o: {
  root: string;
  init?: boolean;
  today?: string;
}) => Result<{ lines: string[] }>;

const load = async (file: string): Promise<unknown> => import(pathToFileURL(file).href);
const guard = async () => (await load(checkFile)) as Guard;
const recorder = async () => ((await load(recordFile)) as { record: RecordFn }).record;

const RULES = 'packages/demo/test/contract/rules.json';
const DEMO = 'docs/contracts/demo.md';
const MANIFEST = 'tools/contract-frozen.json';
const BASELINE = 'tools/contract-baseline.json';
const DECISIONS = 'docs/DECISIONS.md';
const HOWTO = 'how to record a change: docs/HOWTO.md, "How to change a frozen contract"';
const TODAY = '2026-12-07';
const ONE = '{ "demo": "rule one" }\n';
const TWO = '{ "demo": "rule two" }\n';
const THREE = '{ "demo": "rule three" }\n';
const DEMO_TEXT = '# Demo contract\n\nOne clause.\n';

const sha = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

/** The text of a manifest (or, with `run`, of a baseline) holding these hashes. */
function manifestText(files: Record<string, string>, run?: string): string {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  const head = run === undefined ? { version: 1 } : { version: 1, run };
  return `${JSON.stringify({ ...head, hash: 'sha256', files: sorted }, null, 2)}\n`;
}

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'frozen-'));
  roots.push(root);
  return root;
}
function put(root: string, rel: string, text: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}
const read = (root: string, rel: string) => readFileSync(join(root, rel), 'utf8');
const writeManifest = (root: string, files: Record<string, string>) =>
  put(root, MANIFEST, manifestText(files));

// docs/DECISIONS.md of a temporary root: three lines that are no record lines, then `lines`.
const HEADER = [
  '# Decisions',
  '',
  '- OWNER (7 December 2026): this line names a CONTRACT but is no record line.',
];
/** The line number of the first line after the header. */
const FIRST = HEADER.length + 1;
const decisions = (root: string, lines: string[]) =>
  put(root, DECISIONS, `${[...HEADER, ...lines].join('\n')}\n`);

const reviewOf = (step: string) => `autobuild/reports/${step}.review.md`;
function recordLine(
  path: string,
  hash: string,
  {
    date = TODAY,
    clause = 'demo.md §1',
    reason = 'The demo rule changed.',
    review = reviewOf('X01S01'),
  } = {},
): string {
  return `- CONTRACT ${date} | file: \`${path}\` | sha256: ${hash} | clause: ${clause} | reason: ${reason} | review: ${review}`;
}
const skeleton = (path: string, hash: string) =>
  `- CONTRACT ${TODAY} | file: \`${path}\` | sha256: ${hash} | clause: TODO | reason: TODO | review: TODO`;
const mergeLine = (path: string, hash: string, a: string, b: string) =>
  `- CONTRACT ${TODAY} | file: \`${path}\` | sha256: ${hash} | merge of: ${a}, ${b}`;
/** Fills in clause, reason and review of every skeleton line. */
const fill = (line: string, review = reviewOf('X01S01')) =>
  line.replace(
    'clause: TODO | reason: TODO | review: TODO',
    `clause: demo.md §2 | reason: The demo needed it. | review: ${review}`,
  );

/** A clean root: the two frozen files (or `files`), a manifest and a baseline that hold them. */
function cleanRoot(files: Record<string, string> = {}) {
  const root = tempRoot();
  const all: Record<string, string> = { [RULES]: ONE, [DEMO]: DEMO_TEXT, ...files };
  for (const [rel, text] of Object.entries(all)) put(root, rel, text);
  const hashes = Object.fromEntries(Object.entries(all).map(([rel, text]) => [rel, sha(text)]));
  writeManifest(root, hashes);
  const baseline = manifestText(hashes, 'T00');
  put(root, BASELINE, baseline);
  decisions(root, []);
  return { root, baselineSha256: sha(baseline) };
}
/** A clean root where rules.json was changed to `text` and the manifest follows it. */
function changedRoot(text = TWO) {
  const made = cleanRoot();
  put(made.root, RULES, text);
  writeManifest(made.root, { [RULES]: sha(text), [DEMO]: sha(DEMO_TEXT) });
  return made;
}

/** The errors of `checkFrozen` contain `text`, and the last one names the HOWTO section. */
function expectFailure(errors: string[], text: string | RegExp): void {
  const wanted = typeof text === 'string' ? text : expect.stringMatching(text);
  expect(errors).toEqual(expect.arrayContaining([wanted]));
  expect(errors.at(-1)).toBe(HOWTO);
}
async function check(root: string, baselineSha256?: string): Promise<string[]> {
  const { checkFrozen } = await guard();
  return checkFrozen({ root, baselineSha256 });
}
async function reviewed(root: string): Promise<string[]> {
  const { checkReviewed } = await guard();
  return checkReviewed({ root });
}
async function record(root: string, init?: boolean): Promise<string[]> {
  const fn = await recorder();
  return (await fn({ root, today: TODAY, ...(init === undefined ? {} : { init }) })).lines;
}
async function thrown(fn: () => unknown): Promise<string> {
  try {
    await fn();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return 'nothing was thrown';
}

describe('frozenFiles', () => {
  it('lists every regular file under packages/*/test/contract/ and docs/contracts/*.md', async () => {
    const { root } = cleanRoot({
      'packages/demo/test/contract/sub/deep/case.test.ts': 'export {};\n',
      'packages/other/test/contract/a.json': '{}\n',
      'docs/contracts/notes.txt': 'not a contract document\n',
      'docs/contracts/sub/inner.md': '# not top level\n',
      'packages/demo/test/other/x.json': '{}\n',
      'packages/demo/src/test/contract/x.json': '{}\n',
      'packages/demo/test/contract/node_modules/dep/index.js': 'export {};\n',
      'docs/other.md': '# not a contract\n',
    });
    symlinkSync(join(root, RULES), join(root, 'packages/demo/test/contract/link.json'));
    const { frozenFiles } = await guard();
    expect([...(await frozenFiles(root))].sort()).toEqual([
      DEMO,
      RULES,
      'packages/demo/test/contract/sub/deep/case.test.ts',
      'packages/other/test/contract/a.json',
    ]);
  });
});

describe('checkFrozen', () => {
  it('passes on a clean tree', async () => {
    const { root, baselineSha256 } = cleanRoot();
    expect(await check(root, baselineSha256)).toEqual([]);
    expect(await check(root)).toEqual([]);
  });

  it('passes on a clean tree without docs/DECISIONS.md', async () => {
    const { root, baselineSha256 } = cleanRoot();
    rmSync(join(root, DECISIONS));
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it('does not count a symlink or a node_modules folder as a frozen file', async () => {
    const { root, baselineSha256 } = cleanRoot();
    symlinkSync(join(root, RULES), join(root, 'packages/demo/test/contract/link.json'));
    put(root, 'packages/demo/test/contract/node_modules/dep/index.js', 'export {};\n');
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it('rule 1: a frozen file that differs from the manifest', async () => {
    const { root, baselineSha256 } = cleanRoot();
    put(root, RULES, TWO);
    expectFailure(await check(root, baselineSha256), `${RULES} differs from the manifest`);
  });

  it('rule 2: a listed file that does not exist', async () => {
    const { root, baselineSha256 } = cleanRoot();
    unlinkSync(join(root, DEMO));
    expectFailure(
      await check(root, baselineSha256),
      `${DEMO} is listed in the manifest but does not exist`,
    );
  });

  it.each([
    'packages/demo/test/contract/extra.json',
    'packages/demo/test/contract/sub/nested.json',
    'packages/other/test/contract/rules.json',
    'docs/contracts/new.md',
  ])('rule 3: %s is not listed', async (rel) => {
    const { root, baselineSha256 } = cleanRoot();
    put(root, rel, '{ "new": true }\n');
    expectFailure(await check(root, baselineSha256), `${rel} is not listed in the manifest`);
  });

  it('rule 4: a changed hash without a record line', async () => {
    const { root, baselineSha256 } = changedRoot();
    expectFailure(
      await check(root, baselineSha256),
      `${RULES} changed since the baseline and has no record line in docs/DECISIONS.md`,
    );
  });

  it('rule 4: a path only in the manifest, and a path only in the baseline', async () => {
    const { root, baselineSha256 } = cleanRoot();
    const added = 'packages/demo/test/contract/added.json';
    put(root, added, '{ "added": true }\n');
    unlinkSync(join(root, DEMO));
    writeManifest(root, { [RULES]: sha(ONE), [added]: sha('{ "added": true }\n') });
    const errors = await check(root, baselineSha256);
    for (const rel of [added, DEMO]) {
      expectFailure(
        errors,
        `${rel} changed since the baseline and has no record line in docs/DECISIONS.md`,
      );
    }
  });

  it('rule 4: a record line of another file does not count', async () => {
    const { root, baselineSha256 } = changedRoot();
    decisions(root, [recordLine(DEMO, sha(TWO))]);
    expectFailure(
      await check(root, baselineSha256),
      `${RULES} changed since the baseline and has no record line in docs/DECISIONS.md`,
    );
  });

  it('passes when the last record line carries the manifest hash', async () => {
    const { root, baselineSha256 } = changedRoot();
    decisions(root, [recordLine(RULES, sha(THREE)), recordLine(RULES, sha(TWO))]);
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it('rule 5: the last record line carries another hash (only the last line counts)', async () => {
    const { root, baselineSha256 } = changedRoot();
    decisions(root, [recordLine(RULES, sha(TWO)), recordLine(RULES, sha(THREE))]);
    expectFailure(
      await check(root, baselineSha256),
      `${RULES}: the last record line has sha256 ${sha(THREE)}, the manifest has ${sha(TWO)}`,
    );
  });

  it('rule 5: a removed file whose last record line carries a hash', async () => {
    const { root, baselineSha256 } = cleanRoot();
    unlinkSync(join(root, RULES));
    writeManifest(root, { [DEMO]: sha(DEMO_TEXT) });
    decisions(root, [recordLine(RULES, sha(TWO))]);
    expectFailure(
      await check(root, baselineSha256),
      `${RULES}: the last record line has sha256 ${sha(TWO)}, the manifest has removed`,
    );
    decisions(root, [recordLine(RULES, sha(TWO)), recordLine(RULES, 'removed')]);
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  const good = recordLine(RULES, sha(TWO));
  it.each([
    ['not the form', good.replaceAll(' | ', ' ')],
    ['a field missing', good.replace(/ \| reason: [^|]*/, '')],
    ['a short hash', good.replace(sha(TWO), sha(TWO).slice(0, 40))],
    ['no real date', recordLine(RULES, sha(TWO), { date: '2026-02-30' })],
    ['a date in another form', recordLine(RULES, sha(TWO), { date: '07.12.2026' })],
    ['an empty clause', recordLine(RULES, sha(TWO), { clause: '' })],
    ['a clause TODO', recordLine(RULES, sha(TWO), { clause: 'TODO' })],
    ['an empty reason', recordLine(RULES, sha(TWO), { reason: '' })],
    ['a reason TODO', recordLine(RULES, sha(TWO), { reason: 'TODO' })],
    ['a review TODO', recordLine(RULES, sha(TWO), { review: 'TODO' })],
    ['a review elsewhere', recordLine(RULES, sha(TWO), { review: 'docs/X01S01.review.md' })],
    [
      'a review name with other signs',
      recordLine(RULES, sha(TWO), { review: 'autobuild/reports/X01-S01.review.md' }),
    ],
    [
      'a review path that climbs',
      recordLine(RULES, sha(TWO), { review: 'autobuild/reports/../X01S01.review.md' }),
    ],
    ['a review that is no review', recordLine(RULES, sha(TWO), { review: reviewOf('X01S01.x') })],
  ])('rule 6: a record line with %s', async (_, line) => {
    const { root, baselineSha256 } = changedRoot();
    decisions(root, [good, line]);
    expectFailure(
      await check(root, baselineSha256),
      new RegExp(`^docs/DECISIONS\\.md line ${FIRST + 1}: \\S`),
    );
  });

  it('rule 6: the record line form is accepted as written in the design', async () => {
    const { root, baselineSha256 } = changedRoot();
    decisions(root, [recordLine(RULES, sha(TWO), { review: reviewOf('T02AS03') })]);
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  // Rule 7 on plain roots: the merge line is checked without git (git is asked by --reviewed).
  const MERGED = '{ "demo": "rule two and three" }\n';
  const A = sha(TWO);
  const B = sha(THREE);
  const M = sha(MERGED);

  it('rule 7: a merge line whose parents both have complete record lines passes', async () => {
    const { root, baselineSha256 } = changedRoot(MERGED);
    decisions(root, [recordLine(RULES, A), recordLine(RULES, B), mergeLine(RULES, M, A, B)]);
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it.each([
    ['no record line at all', [recordLine(RULES, A)]],
    ['an incomplete record line', [recordLine(RULES, A), recordLine(RULES, B, { reason: 'TODO' })]],
    ['a record line of another file', [recordLine(RULES, A), recordLine(DEMO, B)]],
  ])('rule 7: a merge parent with %s', async (_, before) => {
    const { root, baselineSha256 } = changedRoot(MERGED);
    decisions(root, [...before, mergeLine(RULES, M, A, B)]);
    expectFailure(
      await check(root, baselineSha256),
      `docs/DECISIONS.md line ${FIRST + before.length}: merge of ${B} has no complete record line for ${RULES}`,
    );
  });

  it('rule 7: a merge parent recorded only after the merge line', async () => {
    const { root, baselineSha256 } = changedRoot(MERGED);
    decisions(root, [recordLine(RULES, A), mergeLine(RULES, M, A, B), recordLine(RULES, B)]);
    expectFailure(
      await check(root, baselineSha256),
      `docs/DECISIONS.md line ${FIRST + 1}: merge of ${B} has no complete record line for ${RULES}`,
    );
  });

  it('rule 7: a merge line needs two different hashes', async () => {
    const { root, baselineSha256 } = changedRoot(MERGED);
    decisions(root, [recordLine(RULES, A), mergeLine(RULES, M, A, A)]);
    expectFailure(
      await check(root, baselineSha256),
      `docs/DECISIONS.md line ${FIRST + 1}: a merge line needs two different hashes`,
    );
  });

  it('rule 7: a hash is a merge parent only once per file', async () => {
    const FOUR = '{ "demo": "rule four" }\n';
    const C = sha(FOUR);
    const { root, baselineSha256 } = changedRoot(FOUR);
    const again = sha('{ "demo": "merged again" }\n');
    put(root, RULES, '{ "demo": "merged again" }\n');
    writeManifest(root, { [RULES]: again, [DEMO]: sha(DEMO_TEXT) });
    decisions(root, [
      recordLine(RULES, A),
      recordLine(RULES, B),
      recordLine(RULES, C),
      mergeLine(RULES, M, A, B),
      mergeLine(RULES, again, A, C),
    ]);
    expectFailure(
      await check(root, baselineSha256),
      `docs/DECISIONS.md line ${FIRST + 4}: ${A} is already a parent of the merge line ${FIRST + 3}`,
    );
  });

  it('rule 8: the baseline was edited (only when its hash is given)', async () => {
    const { root, baselineSha256 } = cleanRoot();
    put(root, BASELINE, `${read(root, BASELINE)}\n`);
    expectFailure(await check(root, baselineSha256), `${BASELINE} was edited`);
    expect(await check(root)).toEqual([]);
  });

  const shapes: [string, string][] = [
    ['an array', '[]\n'],
    ['files as a list', '{ "version": 1, "hash": "sha256", "files": [] }\n'],
    ['another version', '{ "version": 2, "hash": "sha256", "files": {} }\n'],
    ['another hash', '{ "version": 1, "hash": "md5", "files": {} }\n'],
    ['no files', '{ "version": 1, "hash": "sha256" }\n'],
    ['a short hash', `{ "version": 1, "hash": "sha256", "files": { "${RULES}": "abc" } }\n`],
  ];
  it.each([MANIFEST, BASELINE])(
    'rule 9: %s is missing, not JSON or of another shape',
    async (file) => {
      const { root } = cleanRoot();
      rmSync(join(root, file));
      expectFailure(await check(root), `${file} is missing`);
      put(root, file, '<<<<<<< HEAD\n{ "version": 1,\n=======\n>>>>>>> main\n');
      expectFailure(await check(root), `${file} is not JSON`);
      for (const [, text] of shapes) {
        put(root, file, text);
        expectFailure(await check(root), `${file} does not have the shape of a manifest`);
      }
    },
  );
});

describe('record', () => {
  it('rebuilds the manifest and returns a skeleton; rule 4 fires until the line is written', async () => {
    const { root, baselineSha256 } = cleanRoot();
    put(root, RULES, TWO);
    const before = { decisions: read(root, DECISIONS), baseline: read(root, BASELINE) };
    expect(await record(root)).toEqual([skeleton(RULES, sha(TWO))]);
    expect(read(root, MANIFEST)).toBe(manifestText({ [RULES]: sha(TWO), [DEMO]: sha(DEMO_TEXT) }));
    expect(read(root, DECISIONS)).toBe(before.decisions);
    expect(read(root, BASELINE)).toBe(before.baseline);
    expectFailure(
      await check(root, baselineSha256),
      `${RULES} changed since the baseline and has no record line in docs/DECISIONS.md`,
    );
  });

  it('the skeleton with TODO fails rule 6; filled in, it passes', async () => {
    const { root, baselineSha256 } = cleanRoot();
    put(root, RULES, TWO);
    const lines = await record(root);
    decisions(root, lines);
    expectFailure(
      await check(root, baselineSha256),
      new RegExp(`^docs/DECISIONS\\.md line ${FIRST}: \\S`),
    );
    decisions(
      root,
      lines.map((l) => fill(l)),
    );
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it('a second change needs a newer record line (rule 5)', async () => {
    const { root, baselineSha256 } = cleanRoot();
    put(root, RULES, TWO);
    const first = (await record(root)).map((l) => fill(l));
    decisions(root, first);
    expect(await check(root, baselineSha256)).toEqual([]);
    put(root, RULES, THREE);
    const second = await record(root);
    expect(second).toEqual([skeleton(RULES, sha(THREE))]);
    expectFailure(
      await check(root, baselineSha256),
      `${RULES}: the last record line has sha256 ${sha(TWO)}, the manifest has ${sha(THREE)}`,
    );
    decisions(root, [...first, ...second.map((l) => fill(l, reviewOf('X02S01')))]);
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it('records a removed and an added file and accepts them the same way', async () => {
    const { root, baselineSha256 } = cleanRoot();
    const added = 'packages/other/test/contract/sub/added.json';
    const addedText = '{ "added": true }\n';
    unlinkSync(join(root, RULES));
    put(root, added, addedText);
    const lines = await record(root);
    expect([...lines].sort()).toEqual(
      [skeleton(RULES, 'removed'), skeleton(added, sha(addedText))].sort(),
    );
    expect(read(root, MANIFEST)).toBe(
      manifestText({ [DEMO]: sha(DEMO_TEXT), [added]: sha(addedText) }),
    );
    const errors = await check(root, baselineSha256);
    for (const rel of [RULES, added]) {
      expectFailure(
        errors,
        `${rel} changed since the baseline and has no record line in docs/DECISIONS.md`,
      );
    }
    decisions(
      root,
      lines.map((l) => fill(l)),
    );
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it.each([
    ['missing', null],
    ['not JSON', '{ "version": 1,\n'],
    [
      'holding conflict markers',
      `{\n  "version": 1,\n  "hash": "sha256",\n  "files": {\n<<<<<<< HEAD\n    "${RULES}": "${sha(TWO)}"\n=======\n    "${RULES}": "${sha(THREE)}"\n>>>>>>> main\n  }\n}\n`,
    ],
  ])('rebuilds a manifest that is %s', async (_, text) => {
    const { root, baselineSha256 } = cleanRoot();
    if (text === null) rmSync(join(root, MANIFEST));
    else put(root, MANIFEST, text);
    expect(await record(root)).toEqual([]);
    expect(read(root, MANIFEST)).toBe(manifestText({ [RULES]: sha(ONE), [DEMO]: sha(DEMO_TEXT) }));
    expect(await check(root, baselineSha256)).toEqual([]);
  });

  it('returns no skeleton when the last record line already carries the hash', async () => {
    const { root } = cleanRoot();
    put(root, RULES, TWO);
    decisions(root, [recordLine(RULES, sha(TWO))]);
    expect(await record(root)).toEqual([]);
  });

  it('returns a skeleton when only an older record line carries the hash', async () => {
    const { root } = cleanRoot();
    put(root, RULES, TWO);
    decisions(root, [recordLine(RULES, sha(TWO)), recordLine(RULES, sha(THREE))]);
    expect(await record(root)).toEqual([skeleton(RULES, sha(TWO))]);
  });

  it('returns no skeleton for a file that is back at its baseline hash', async () => {
    const { root } = cleanRoot();
    put(root, RULES, TWO);
    await record(root);
    put(root, RULES, ONE);
    expect(await record(root)).toEqual([]);
  });

  it('init writes the baseline once; without it a missing baseline throws', async () => {
    const { root } = cleanRoot();
    rmSync(join(root, BASELINE));
    rmSync(join(root, MANIFEST));
    expect(await thrown(() => record(root))).toContain(`${BASELINE} is missing`);
    expect(existsSync(join(root, BASELINE))).toBe(false);
    expect(await record(root, true)).toEqual([]);
    const hashes = { [RULES]: sha(ONE), [DEMO]: sha(DEMO_TEXT) };
    expect(read(root, BASELINE)).toBe(manifestText(hashes, 'T00'));
    expect(read(root, MANIFEST)).toBe(manifestText(hashes));
    put(root, RULES, TWO);
    expect(await thrown(() => record(root, true))).toContain(
      `${BASELINE} exists; it is written once`,
    );
    expect(read(root, BASELINE)).toBe(manifestText(hashes, 'T00'));
  });
});

describe('checkReviewed', () => {
  /** A changed root with one filled record line naming the review of step X01S01. */
  function recorded() {
    const made = changedRoot();
    decisions(made.root, [recordLine(RULES, sha(TWO))]);
    return made;
  }
  const review = reviewOf('X01S01');

  it('fails when the review report does not exist', async () => {
    const { root, baselineSha256 } = recorded();
    expect(await check(root, baselineSha256)).toEqual([]);
    expect(await reviewed(root)).toEqual(
      expect.arrayContaining([`${review} (docs/DECISIONS.md line ${FIRST}) does not exist`]),
    );
  });

  it('fails when the report does not name the changed file', async () => {
    const { root } = recorded();
    put(root, review, '# Review of X01S01\n\nReviewed: docs/contracts/demo.md\n');
    expect(await reviewed(root)).toEqual(
      expect.arrayContaining([
        `${review} (docs/DECISIONS.md line ${FIRST}) does not name ${RULES}`,
      ]),
    );
  });

  it('passes when the report names the changed file', async () => {
    const { root } = recorded();
    put(root, review, `# Review of X01S01\n\nReviewed: \`${RULES}\`\n`);
    expect(await reviewed(root)).toEqual([]);
  });

  it('finds the report under autobuild/archive/<run>/reports/', async () => {
    const { root } = recorded();
    put(root, 'autobuild/archive/T09/reports/X01S01.review.md', `Reviewed: ${RULES}\n`);
    expect(await reviewed(root)).toEqual([]);
  });

  it('fails when the archived report does not name the changed file', async () => {
    const { root } = recorded();
    put(root, 'autobuild/archive/T09/reports/X01S01.review.md', 'Reviewed: nothing\n');
    expect(await reviewed(root)).toEqual(
      expect.arrayContaining([
        `${review} (docs/DECISIONS.md line ${FIRST}) does not name ${RULES}`,
      ]),
    );
  });
});

describe('in a git repository', () => {
  // rules.json in three versions that git merges without a conflict: side a changes the first
  // value, side b the last.
  const BASE = ['{', '  "first": "base",', '  "a": 1,', '  "b": 2,', '  "c": 3,', '  "d": 4,'];
  const BASE_RULES = [...BASE, '  "last": "base"', '}', ''].join('\n');
  const SIDE_A = BASE_RULES.replace('"first": "base"', '"first": "side a"');
  const SIDE_B = BASE_RULES.replace('"last": "base"', '"last": "side b"');
  const MERGED = SIDE_A.replace('"last": "base"', '"last": "side b"');
  const lineA = recordLine(RULES, sha(SIDE_A), { review: reviewOf('X01S01') });
  const lineB = recordLine(RULES, sha(SIDE_B), { review: reviewOf('X02S01') });
  const merge = mergeLine(RULES, sha(MERGED), sha(SIDE_A), sha(SIDE_B));

  // Git with neither the user's nor the system's configuration (no signing, no hooks).
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
  ) as NodeJS.ProcessEnv;
  env.GIT_CONFIG_GLOBAL = '/dev/null';
  env.GIT_CONFIG_NOSYSTEM = '1';
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
  function git(root: string, ...args: string[]) {
    return spawnSync('git', [...identity, '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      env,
    });
  }
  function must(root: string, ...args: string[]): void {
    const r = git(root, ...args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }
  function commitAll(root: string, message: string): void {
    must(root, 'add', '-A');
    must(root, 'commit', '-q', '-m', message);
  }
  const report = (root: string, step: string) =>
    put(root, reviewOf(step), `# Review of ${step}\n\nReviewed: ${RULES}\n`);
  const withHashes = (text: string) => ({ [RULES]: sha(text), [DEMO]: sha(DEMO_TEXT) });

  /** A repository on `main` holding a clean root, committed. */
  function repository() {
    const made = cleanRoot({ [RULES]: BASE_RULES });
    must(made.root, '-c', 'init.defaultBranch=main', 'init', '-q');
    commitAll(made.root, 'base');
    return made;
  }

  /**
   * Two branches change rules.json from `main`; side-a is checked out and side-b merged into
   * it without a commit, docs/DECISIONS.md resolved to both sides' lines. The manifest is left
   * as the merge left it (with conflict markers).
   */
  async function merging({ recordB = true } = {}) {
    const made = repository();
    const { root } = made;
    must(root, 'checkout', '-q', '-b', 'side-a');
    put(root, RULES, SIDE_A);
    expect(await record(root)).toEqual([skeleton(RULES, sha(SIDE_A))]);
    decisions(root, [lineA]);
    report(root, 'X01S01');
    commitAll(root, 'side a');
    must(root, 'checkout', '-q', '-b', 'side-b', 'main');
    put(root, RULES, SIDE_B);
    expect(await record(root)).toEqual([skeleton(RULES, sha(SIDE_B))]);
    if (recordB) {
      decisions(root, [lineB]);
      report(root, 'X02S01');
    }
    commitAll(root, 'side b');
    must(root, 'checkout', '-q', 'side-a');
    git(root, 'merge', '-q', '--no-commit', '--no-ff', 'side-b');
    expect(existsSync(join(root, '.git', 'MERGE_HEAD'))).toBe(true);
    expect(read(root, RULES)).toBe(MERGED);
    decisions(root, recordB ? [lineA, lineB] : [lineA]);
    return made;
  }

  it('record returns the normal skeleton outside a merge', async () => {
    const { root } = repository();
    must(root, 'checkout', '-q', '-b', 'side-a');
    put(root, RULES, SIDE_A);
    expect(await record(root)).toEqual([skeleton(RULES, sha(SIDE_A))]);
  });

  it('record returns the merge form while a merge is in progress (MERGE_HEAD)', async () => {
    const { root } = await merging();
    expect(await record(root)).toEqual([merge]);
    expect(read(root, MANIFEST)).toBe(manifestText(withHashes(MERGED)));
  });

  it('record returns the merge form when HEAD is a merge commit', async () => {
    const { root } = await merging();
    commitAll(root, 'merge side-b');
    expect(git(root, 'rev-parse', '-q', '--verify', 'HEAD^2').status).toBe(0);
    expect(await record(root)).toEqual([merge]);
    expect(read(root, MANIFEST)).toBe(manifestText(withHashes(MERGED)));
  });

  it('the merge line passes checkFrozen and checkReviewed without clause and review', async () => {
    const { root, baselineSha256 } = await merging();
    await record(root);
    decisions(root, [lineA, lineB, merge]);
    commitAll(root, 'merge side-b');
    expect(await check(root, baselineSha256)).toEqual([]);
    expect(await reviewed(root)).toEqual([]);
    expect(await record(root)).toEqual([]);
  });

  it('record returns the normal skeleton when a parent hash has no complete record line', async () => {
    const { root } = await merging({ recordB: false });
    expect(await record(root)).toEqual([skeleton(RULES, sha(MERGED))]);
    commitAll(root, 'merge side-b');
    expect(await record(root)).toEqual([skeleton(RULES, sha(MERGED))]);
  });

  it('the same merge line fails checkReviewed where no merge commit holds the hashes', async () => {
    const { root, baselineSha256 } = repository();
    const steps: [string, string[]][] = [
      [SIDE_A, [lineA]],
      [SIDE_B, [lineA, lineB]],
      [MERGED, [lineA, lineB, merge]],
    ];
    for (const [text, lines] of steps) {
      put(root, RULES, text);
      writeManifest(root, withHashes(text));
      decisions(root, lines);
      commitAll(root, `rules.json at ${sha(text)}`);
    }
    report(root, 'X01S01');
    report(root, 'X02S01');
    expect(await check(root, baselineSha256)).toEqual([]);
    expect(await reviewed(root)).toEqual(
      expect.arrayContaining([
        `docs/DECISIONS.md line ${FIRST + 2}: no merge commit holds ${RULES} at ${sha(SIDE_A)} and ${sha(SIDE_B)}`,
      ]),
    );
  });
});

describe('the command', () => {
  const run = (...args: string[]) => {
    const r = spawnSync('node', [checkFile, ...args], { encoding: 'utf8' });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };

  it('passes on a clean root, names the number of frozen files, ignores other options', () => {
    const { root } = cleanRoot({ 'packages/other/test/contract/a.json': '{}\n' });
    const r = run(root, '--no-build', '--dist=client-dist');
    expect(r.out).toMatch(/frozen ok: .*\b3\b/);
    expect(r.status).toBe(0);
  });

  it('--reviewed also asks for the review reports', () => {
    const { root } = changedRoot();
    decisions(root, [recordLine(RULES, sha(TWO))]);
    expect(run(root).status).toBe(0);
    const r = run(root, '--reviewed');
    expect(r.status).toBe(1);
    expect(r.out).toContain('frozen check failed');
    expect(r.out).toContain(
      `${reviewOf('X01S01')} (docs/DECISIONS.md line ${FIRST}) does not exist`,
    );
  });

  const cases = readdirSync(fixtures).filter((n) => statSync(join(fixtures, n)).isDirectory());

  it('every fixture folder has an expect.txt; the twelve cases are there', () => {
    expect(cases).toEqual(
      expect.arrayContaining([
        'changed',
        'removed',
        'added',
        'added-nested',
        'added-package',
        'unrecorded',
        'record-wrong-hash',
        'record-incomplete',
        'merge-parent-unrecorded',
        'no-manifest',
        'manifest-not-json',
        'baseline-wrong-shape',
      ]),
    );
    for (const c of cases) {
      const file = join(fixtures, c, 'expect.txt');
      expect(existsSync(file), `${c}/expect.txt`).toBe(true);
      expect(readFileSync(file, 'utf8').trim(), `${c}/expect.txt`).not.toBe('');
    }
  });

  it.each(cases)('fails on the fixture %s with its expect.txt', (c) => {
    const r = run(join(fixtures, c), '--no-build', '--dist=client-dist');
    expect(r.status).toBe(1);
    expect(r.out).toContain('frozen check failed');
    expect(r.out).toContain(readFileSync(join(fixtures, c, 'expect.txt'), 'utf8').trim());
    expect(r.out).toContain(HOWTO);
  });
});

describe('the repository', () => {
  const json = (rel: string) => JSON.parse(read(repo, rel));

  it('the manifest lists exactly the frozen files on disk and in git', async () => {
    const { frozenFiles } = await guard();
    const listed = Object.keys(json(MANIFEST).files);
    const git = spawnSync(
      'git',
      [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        'packages/*/test/contract/**',
        'docs/contracts/*.md',
      ],
      { cwd: repo, encoding: 'utf8' },
    );
    expect(git.status).toBe(0);
    const onDisk = [...new Set(git.stdout.split('\n').filter(Boolean))].filter(
      (rel) => existsSync(join(repo, rel)) && lstatSync(join(repo, rel)).isFile(),
    );
    expect([...listed].sort()).toEqual([...(await frozenFiles(repo))].sort());
    expect([...listed].sort()).toEqual(onDisk.sort());
  });

  it('the manifest is sorted two-space JSON with a final newline', () => {
    const text = read(repo, MANIFEST);
    const manifest = JSON.parse(text);
    expect(Object.keys(manifest)).toEqual(['version', 'hash', 'files']);
    expect(text).toBe(manifestText(manifest.files));
    for (const hash of Object.values(manifest.files)) expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('the repository passes checkFrozen with its baseline hash', async () => {
    const { BASELINE_SHA256 } = await guard();
    expect(await check(repo, BASELINE_SHA256)).toEqual([]);
  });

  it('the baseline has "run": "T00" and BASELINE_SHA256 is its hash', async () => {
    const { BASELINE_SHA256 } = await guard();
    const text = read(repo, BASELINE);
    const baseline = JSON.parse(text);
    expect(Object.keys(baseline)).toEqual(['version', 'run', 'hash', 'files']);
    expect(baseline.run).toBe('T00');
    expect(text).toBe(manifestText(baseline.files, 'T00'));
    expect(BASELINE_SHA256).toBe(sha(readFileSync(join(repo, BASELINE))));
  });

  it('tools/checks/index.json holds frozen before selftest', () => {
    const names = (json('tools/checks/index.json') as string[]).map((e) => e.split(/\s+/)[0]);
    expect(names).toContain('frozen');
    expect(names.indexOf('frozen')).toBeLessThan(names.indexOf('selftest'));
  });

  it('package.json has the scripts check:frozen and contract:record', () => {
    const { scripts } = json('package.json') as { scripts: Record<string, string> };
    expect(scripts['check:frozen']).toContain('tools/checks/frozen.mjs');
    expect(scripts['contract:record']).toContain('tools/contract/record.mjs');
  });
});
