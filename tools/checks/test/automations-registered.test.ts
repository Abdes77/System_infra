// The check `automations-registered` (TSI1S09) on small trees of its own, and on the repository.
// The plain violations are the fixtures of `pnpm check:selftest`; here are what must not be
// reported and the rules a single fixture does not show.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, '..', 'automations-registered.mjs');
const LIST = 'packages/server/src/automations/exceptions.json';
const SRC = 'packages/server/src/things';
const REASON = 'a person looks at every result of it';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function check(files: Record<string, string>, list?: unknown) {
  const root = mkdtempSync(join(tmpdir(), 'automations-'));
  made.push(root);
  const all = list === undefined ? files : { ...files, [LIST]: JSON.stringify(list) };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const r = spawnSync('node', [SCRIPT, root], { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const calls = "import { askText } from '../adapters/model.ts';\nexport const a = () => askText;\n";
const schedule = (name: string) =>
  `import { defineSchedule } from '@erp/jobs';\ndefineSchedule({ name: ${name}, job, everySeconds: 60 });\n`;

describe('automations-registered', () => {
  it('accounts for every caller and schedule of the repository', () => {
    // The figures come from the list, so that a track that adds or removes a line changes only it;
    // the check itself fails when the list and the code differ in either direction.
    const list = JSON.parse(readFileSync(join(import.meta.dirname, '../../..', LIST), 'utf8')) as {
      registered: { files: string[]; jobs: string[] }[];
      callers: unknown[];
      schedules: { jobs: string[] }[];
    };
    const files = list.registered.flatMap((e) => e.files).length + list.callers.length;
    const jobs = [...list.registered, ...list.schedules].flatMap((e) => e.jobs).length;
    expect(files).toBeGreaterThan(0);
    expect(jobs).toBeGreaterThan(0);
    const r = spawnSync('node', [SCRIPT], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain(
      `accounted for ${files} files that ask a model and ${jobs} schedules`,
    );
    expect(r.status).toBe(0);
  });

  it('does not report names that stand only in comments and strings', () => {
    const r = check({
      [`${SRC}/words.ts`]: [
        '// askModel, askText, runModelSteps, inboxModelTurn and defineSchedule( in a comment',
        '/* askModel({}) and defineSchedule({ name }) */',
        '/** {@link askModel} */',
        `export const a = 'askModel askText runModelSteps inboxModelTurn';`,
        'export const b = "defineSchedule({ name })";',
        'export const c = `askModel()`;',
        'export const d = /askModel|defineSchedule\\(/;',
      ].join('\n'),
      [`${SRC}/view.tsx`]: 'export const V = () => <p>askModel and defineSchedule()</p>;\n',
    });
    expect(r.out).toContain('accounted for 0 files that ask a model and 0 schedules');
    expect(r.status).toBe(0);
  });

  it('reads no test, adapter or automations-package file', () => {
    const r = check({
      'packages/server/test/a.ts': calls,
      [`${SRC}/a.test.ts`]: calls,
      'packages/server/src/adapters/model.ts': calls,
      'packages/automations/src/a.ts': calls,
      'packages/jobs/src/registry.ts': 'export function defineSchedule(def: unknown) {}\n',
      'packages/jobs/src/index.ts': "export { defineSchedule } from './registry.ts';\n",
    });
    expect(r.out).toContain('accounted for 0 files that ask a model and 0 schedules');
    expect(r.status).toBe(0);
  });

  it.each([
    ['a re-export', "export { askModel as turn } from '../adapters/model.ts';\n"],
    ['a namespace member', "import * as m from '../adapters/model.ts';\nm.askModel({});\n"],
    ['a dynamic import', "const { askText: t } = await import('../adapters/model.ts');\n"],
    ['a template', 'export const a = async () => `$' + '{await runModelSteps({})}`;\n'],
  ])('reports a model named by %s', (_, text) => {
    const r = check({ [`${SRC}/a.ts`]: text });
    expect(r.out).toContain(`${SRC}/a.ts: asks a model and is not accounted for`);
    expect(r.out).toContain('Make an automation improvable');
  });

  it('accepts a listed caller, listed schedules and a registered automation', () => {
    const r = check(
      {
        [`${SRC}/a.ts`]: calls,
        [`${SRC}/b.ts`]: calls,
        [`${SRC}/automation.ts`]: "export const T = defineAutomation({ key: 'things.ask' });\n",
        [`${SRC}/run.ts`]: 'registerAutomation(T, {});\n',
        [`${SRC}/names.ts`]: "export const SWEEP = 'things.sweep';\n",
        [`${SRC}/jobs.ts`]: `import { SWEEP as S } from './names.ts';\n${schedule('S')}`,
        [`${SRC}/more.ts`]:
          "import { defineSchedule as every } from '@erp/jobs';\nevery({ name: 'things.more' });\nexport const all = [1].every((x) => x > 0);\n",
      },
      {
        registered: [{ key: 'things.ask', files: [`${SRC}/a.ts`], jobs: ['things.sweep'] }],
        callers: [{ file: `${SRC}/b.ts`, reason: REASON, track: 'TSI5' }],
        schedules: [{ reason: REASON, jobs: ['things.more'] }],
      },
    );
    expect(r.out).toContain('accounted for 2 files that ask a model and 2 schedules');
    expect(r.status).toBe(0);
  });

  it.each([
    ['a constant that is not exported', `const N = 'a.b';\n${schedule('N')}`],
    ['a built name', schedule('`a.$' + '{kind}`')],
    ['a spread', `${schedule("'a.b', ...options")}`],
    [
      'a name that is built beside a job that is a string',
      "defineSchedule({ name: f(), job: 'a.b' });\n",
    ],
    [
      "a class method's parameter that has the name of a constant",
      "export const N = 'a.b';\nexport class A {\n  every(N: string) {\n    defineSchedule({ name: N });\n  }\n}\n",
    ],
    [
      'a constant of a switch that has the name of an exported one',
      "export const N = 'a.b';\nswitch (k) {\n  case 1:\n    const N = f();\n    defineSchedule({ name: N });\n}\n",
    ],
    [
      "a helper's parameter that has the name of a constant",
      `export const N = 'a.b';\nexport function every(N: string) {\n${schedule('N').split('\n')[1]}\n}\n`,
    ],
  ])('cannot read %s and says how to write it', (_, text) => {
    const r = check({ [`${SRC}/a.ts`]: text });
    expect(r.out).toContain('the name of this schedule cannot be read; write `defineSchedule(');
    expect(r.status).toBe(1);
  });

  it.each([
    ['handed on', "import { defineSchedule } from '@erp/jobs';\nhelper(defineSchedule);\n"],
    ['renamed for others', "export { defineSchedule as every } from '@erp/jobs';\n"],
    [
      'handed on under an alias',
      "import { defineSchedule as every } from '@erp/jobs';\nhelper(every);\n",
    ],
    [
      'exported under an alias',
      "import { defineSchedule as every } from '@erp/jobs';\nexport { every };\n",
    ],
  ])('reports defineSchedule %s', (_, text) => {
    const r = check({ [`${SRC}/a.ts`]: text });
    expect(r.out).toContain('defineSchedule is handed on or renamed');
    expect(r.status).toBe(1);
  });

  it('refuses a list with doubles, short reasons, odd tracks and entries without a thing', () => {
    const r = check(
      { [`${SRC}/a.ts`]: calls, [`${SRC}/jobs.ts`]: schedule("'things.sweep'") },
      {
        registered: [{ key: 'things.none', files: [`${SRC}/gone.ts`], jobs: ['things.gone'] }],
        callers: [
          { file: `${SRC}/a.ts`, reason: 'too short' },
          { file: `${SRC}/a.ts`, reason: REASON, track: 'tsi-5' },
        ],
        schedules: [{ reason: REASON, jobs: ['things.sweep', 'things.sweep'] }],
        caller: [],
      },
    );
    for (const text of [
      `${SRC}/gone.ts does not exist`,
      'no schedule "things.gone" exists',
      'no defineAutomation has the key "things.none"',
      'calls registerAutomation',
      'a reason of at least 20 characters',
      `${SRC}/a.ts is listed twice`,
      '"track" must be a track\'s id',
      'the job "things.sweep" is listed twice',
      'unknown part "caller"',
    ]) {
      expect(r.out).toContain(text);
    }
    expect(r.status).toBe(1);
  });
});
