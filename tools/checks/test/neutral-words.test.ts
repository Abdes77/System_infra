// The neutral-words check: an industry's word in code, catalogs, templates or tables fails it with
// the file, the line and the word; other words, comments, tests and the exempt places pass.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'neutral-words.mjs');
let root: string;

const put = (rel: string, text: string | Uint8Array) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const run = () => spawnSync('node', [script, root], { encoding: 'utf8' });
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());
const passes = () => {
  const r = run();
  expect(r.stderr).toBe('');
  expect(r.stdout).toMatch(/^neutral-words ok: \d+ files, \d+ exceptions/);
  expect(r.status).toBe(0);
};
const fails = (...lines: string[]) => {
  const r = run();
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('neutral-words check failed');
  expect(errorLines(r.stderr)).toEqual(lines);
};
const src = 'packages/records/src/a.ts';
const catalog = 'packages/i18n/locales/en.json';
const allow = (value: unknown) =>
  put(
    'tools/checks/neutral-words-allow.json',
    typeof value === 'string' ? value : JSON.stringify(value),
  );

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'neutral-words-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('neutral-words check', () => {
  it.each(['carrier', 'card', 'scar', 'template', 'boilerplate', 'bilägare', 'småbil'])(
    'passes: %s is another word',
    (word) => {
      put(src, `export const a = '${word} ${word}s';\n`);
      put(catalog, JSON.stringify({ [word]: `The ${word}` }));
      passes();
    },
  );

  it('passes: a comment is not read', () => {
    put(src, '// a car\n/* a boat */\nexport const a = 1;\n');
    put('packages/db/migrations/0001.sql', "-- car's\n/* boat /* tyre */ keel */\nselect 1;\n");
    put('packages/db/migrations/0002.sql', 'do $$ begin -- a truck\n  null; end $$;\n');
    passes();
  });

  it('passes: a test file is not read', () => {
    put('packages/records/test/car.test.ts', "export const a = 'car';\n");
    put('apps/client/e2e/boat.ts', "export const a = 'boat';\n");
    passes();
  });

  it('passes: each exempt place', () => {
    const code = "export const a = 'car';\n";
    for (const rel of [
      'packages/industry-packs/packs/car.ts',
      'packages/industry-packs/fixtures/car.ts',
      'packages/industry-packs/src/icons.ts',
      'packages/site/src/examples/car.ts',
      'packages/country-packs/packs/car.ts',
      'templates/crm/intake/fixtures/car.json',
      'docs/car.ts',
      'autobuild/car.ts',
      'packages/records/src/car.md',
      'packages/records/src/car.csv',
    ]) {
      put(rel, code);
    }
    passes();
  });

  it('passes: a word in an allowed file, counted by places', () => {
    put(src, "export const a = 'car cars';\nexport const b = 'a car';\n");
    allow([{ file: src, words: { car: 2 }, reason: 'A sample.' }]);
    passes();
  });

  it('passes: identifiers that only begin or end like a word, and capitals with one s', () => {
    put(src, 'const bilägare = 1;\nconst småbil = 1;\nexport const CARDs = [bilägare, småbil];\n');
    put('packages/records/src/b.ts', "export const a = 'car2 2car';\n");
    passes();
  });

  it('passes: a file of another kind, whose name is not read either', () => {
    put('packages/records/src/car.svg', '<svg>car</svg>');
    put('packages/records/src/boat.css', '.boat {}');
    passes();
  });

  it('passes: a number between the words of a phrase', () => {
    put(src, "export const number2drive = 'test 2 drive';\n");
    passes();
  });

  it('found: the es forms', () => {
    put(src, "export const a = 'buses boates';\nexport const b = 'garages vines';\n");
    fails(`${src}:1: "boat" (text)`, `${src}:2: "garage" (text)`, `${src}:2: "vin" (text)`);
  });

  it('found: a word after an escape in a string of code', () => {
    put(src, "export const a = '\\nbil\\ttyre';\nexport const b = `x\ny\\n\\u0062oat`;\n");
    fails(`${src}:1: "bil" (text)`, `${src}:1: "tyre" (text)`, `${src}:3: "boat" (text)`);
  });

  it('found: a word after an escape in a JSON text', () => {
    put(catalog, '{\n  "a": "one\\nbil"\n}\n');
    fails(`${catalog}:2: "bil" (text)`);
  });

  it('found: a name cut at its capital inside a string', () => {
    put(src, "export const a = 'carPicker';\nexport const b = 'VINNumber VINs';\n");
    fails(`${src}:1: "car" (text)`, `${src}:2: "vin" (text)`);
  });

  it('found: a phrase in a key of a catalog', () => {
    put(catalog, '{\n  "numberPlate": "x",\n  "test_drive": "y"\n}\n');
    fails(`${catalog}:2: "number plate" (text)`, `${catalog}:3: "test drive" (text)`);
  });

  it('found: a Swedish letter written as an escape or with a combining mark', () => {
    put(src, "export const a = 'b\\u00e5t';\nexport const b = 'ba\u030at';\n");
    put('packages/records/src/b.ts', 'export const ba\u030at = 1;\n');
    fails(
      `${src}:1: "båt" (text)`,
      `${src}:2: "båt" (text)`,
      'packages/records/src/b.ts:1: "båt" (identifier)',
    );
  });

  it('found: identifiers with Swedish letters', () => {
    put(src, 'export const båt = { däck: 1 };\n');
    fails(`${src}:1: "båt" (identifier)`, `${src}:1: "däck" (identifier)`);
  });

  it('found: a Swedish word in JSX text', () => {
    put('packages/ui/src/a.tsx', 'export const A = () => (\n  <p>En båt</p>\n);\n');
    fails('packages/ui/src/a.tsx:2: "båt" (identifier)');
  });

  it('found: a hit in a path has line 0', () => {
    put('packages/db/online/0300car.ts', 'export const a = 1;\n');
    put('templates/crm/number-plate/a.json', '{}');
    fails(
      'packages/db/online/0300car.ts:0: "car" (name)',
      'templates/crm/number-plate/a.json:0: "number plate" (name)',
    );
  });

  it('found: an exception with a number too low prints every place', () => {
    put(src, "export const a = 'car';\nexport const b = 'cars';\n");
    allow([{ file: src, words: { car: 1 }, reason: 'A sample.' }]);
    fails(
      `exception for ${src}: car: 1 places, 2 found`,
      `${src}:1: "car" (text)`,
      `${src}:2: "car" (text)`,
    );
  });

  it('found: an area without files in a workspace', () => {
    put('pnpm-workspace.yaml', 'packages: []\n');
    for (const rel of [
      'packages/records/src/a.ts',
      'apps/client/src/a.ts',
      'packages/i18n/locales/a.json',
      'packages/intake/dictionaries/a.json',
      'templates/a.json',
      'packages/db/migrations/a.sql',
    ]) {
      put(rel, rel.endsWith('.json') ? '{}' : '\n');
    }
    // an exempt file and a file of another kind do not fill their area
    put('packages/db/online/readme.md', 'x\n');
    fails('no files in packages/db/online');
    put('packages/db/online/a.ts', 'export const a = 1;\n');
    passes();
    rmSync(join(root, 'templates'), { recursive: true });
    put('templates/crm/intake/fixtures/a.json', '{}');
    fails('no files in templates');
  });

  it('found: every word and phrase of the list, alone', () => {
    const list = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'neutral-words.json'), 'utf8'),
    ) as { words: string[]; phrases: string[] };
    const all = [...list.words, ...list.phrases];
    put(src, all.map((w, i) => `export const a${i} = '${w}';\n`).join(''));
    fails(
      ...all.map((w, i) => {
        const short = all.find((s) => w === `${s}s` || w === `${s}es`) ?? w;
        return `${src}:${i + 1}: "${short}" (text)`;
      }),
    );
  });

  it('says the longest entry once, over white space, hyphens and cuts', () => {
    put(
      src,
      "export const a = 'Number  Plates';\nexport const b = 'trade-in car';\n" +
        "export const c = 'showroomFloor';\nexport const d = 'number, plate';\n",
    );
    fails(
      `${src}:1: "number plate" (text)`,
      `${src}:2: "trade-in car" (text)`,
      `${src}:3: "showroom floor" (text)`,
      `${src}:4: "plate" (text)`,
    );
  });

  it('reads the names and texts of SQL, also in a dollar-quoted body', () => {
    const rel = 'packages/db/migrations/0001.sql';
    put(
      rel,
      'create table t ("boatId" uuid, car2 text);\ndo $x$\n  begin\n' +
        "    raise notice 'a keel';\n  end\n$x$;\nselect E'\\ntyre', 'it''s a hull';\n",
    );
    fails(
      `${rel}:1: "boat" (identifier)`,
      `${rel}:1: "car" (identifier)`,
      `${rel}:4: "keel" (text)`,
      `${rel}:7: "tyre" (text)`,
      `${rel}:7: "hull" (text)`,
    );
  });

  it('ends a plain SQL text at its quote, also after a backslash', () => {
    const rel = 'packages/db/migrations/0001.sql';
    put(
      rel,
      "select 1 where a like 'x' escape '\\'; -- it's a car\ncreate table car2 (id int);\n" +
        "select E'a\\'s boat', 'c:\\', 1; -- a keel isn't here\nselect 'one\ntyre';\n",
    );
    fails(`${rel}:2: "car" (identifier)`, `${rel}:3: "boat" (text)`, `${rel}:5: "tyre" (text)`);
  });

  it('found: a word after a zero character, and in a very long JSON text', () => {
    put(src, "export const a = 'x\\0car';\n");
    put(catalog, JSON.stringify({ a: `${'x '.repeat(6e6)}boat` }));
    fails(`${catalog}:1: "boat" (text)`, `${src}:1: "car" (text)`);
  });

  it('found: a file that is not UTF-8, with the words it still shows', () => {
    const rel = 'packages/records/src/boat.ts';
    // a broken byte in a string of line 1, the word on line 2
    put(
      rel,
      Buffer.concat([
        Buffer.from("f('"),
        Buffer.from([0xff, 0xfe]),
        Buffer.from("');\nlet car;\n"),
      ]),
    );
    fails(`${rel}: not valid UTF-8`, `${rel}:0: "boat" (name)`, `${rel}:2: "car" (identifier)`);
    put('pnpm-workspace.yaml', 'packages: []\n');
    expect(run().stderr).not.toContain('no files in packages/*/src');
  });

  it('refuses an allow file that is no JSON or no list', () => {
    put(src, 'export const a = 1;\n');
    allow('[');
    expect(run().stderr).toContain('neutral-words-allow.json: not valid JSON');
    allow('{}');
    fails('tools/checks/neutral-words-allow.json: must be a list of { file, words, reason }');
  });

  it('refuses a bad entry', () => {
    put(src, "export const a = 'car';\n");
    const good = { file: src, words: { car: 1 }, reason: 'A sample.' };
    const at = 'tools/checks/neutral-words-allow.json: entry';
    allow([good, good]);
    fails(`${at} 1: the file ${src} stands twice`);
    allow([{ ...good, reason: ' ' }]);
    fails(`${at} 0 (${src}): no reason`);
    for (const word of ['cars', 'horse', '__proto__']) {
      allow(`[{"file":"${src}","words":{"car":1,"${word}":1},"reason":"A sample."}]`);
      fails(`${at} 0 (${src}): "${word}" is not a word of the list in its short form`);
    }
    for (const n of [0, 1.5, '1']) {
      put(src, 'export const a = 1;\n');
      allow([{ ...good, words: { car: n } }]);
      fails(`${at} 0 (${src}): the number of "car" must be a whole number of at least 1`);
    }
    allow([{ ...good, words: {} }]);
    fails(`${at} 0 (${src}): no words`);
    allow([null]);
    fails(`${at} 0 needs a file, words and a reason`);
  });
});
