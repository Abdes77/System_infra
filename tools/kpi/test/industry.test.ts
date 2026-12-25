// Tests of `node tools/kpi/industry.mjs`: the options, the folder, the exports, the judge, what is
// written and the command itself. Every root is a temporary folder; no figure is measured.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkExports, checkFolder, judge, main, parseArgs, targetOf } from '../industry.mjs';
import { readKpi, repoRoot } from '../lib.mjs';

const fixtures = join(repoRoot, 'tools', 'kpi', 'test', 'industry-fixtures');
const HEADER = '| Date | Step | KPI | Reading | Note |\n| --- | --- | --- | --- | --- |\n';
const GOOD = { read: 95, wrong: 0, uses: 50 };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'industry-test-'));
  mkdirSync(join(root, 'docs'));
  mkdirSync(join(root, 'autobuild'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const give = (answer: unknown) => writeFileSync(join(root, 'answer.json'), JSON.stringify(answer));
const logFile = () => join(root, 'docs', 'KPI_LOG.md');
const log = () => readFileSync(logFile(), 'utf8');

async function run(kase: string, argv: string[], folder = join(fixtures, kase)) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    root,
    folder,
    out: (line: string) => out.push(line),
    err: (line: string) => err.push(line),
    step: 'S1',
    day: '2026-12-25',
    proc: { on: () => {}, exitCode: 0 },
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

/** A temporary folder of figures holding these files. */
function folderOf(files: Record<string, string>): string {
  const folder = mkdtempSync(join(root, 'figures-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

const figure = { key: 'count', says: 'count', atMost: 0 };
const good = { id: 'KIP1', track: 'TIP1', title: 'T', figures: [figure], measure: () => ({}) };
const faultsOf = (change: Record<string, unknown>) =>
  checkExports({ ...good, ...change }, 'KIP1').join('; ');

/** The real command in a copy of the tools under the temporary root, on the files of a case. */
function command(kase: string | null, argv: string[], env: Record<string, string> = {}) {
  for (const file of ['kpi/industry.mjs', 'kpi/lib.mjs', 'kpi/k3.mjs', 'db/lib.mjs']) {
    mkdirSync(join(root, 'tools', file, '..'), { recursive: true });
    copyFileSync(join(repoRoot, 'tools', file), join(root, 'tools', file));
  }
  if (kase !== null) {
    cpSync(join(fixtures, kase), join(root, 'tools', 'kpi', 'industry'), { recursive: true });
  }
  return spawnSync(process.execPath, [join(root, 'tools', 'kpi', 'industry.mjs'), ...argv], {
    encoding: 'utf8',
    env: { ...process.env, INDUSTRY_STEP: 'S9', ...env },
    timeout: 4000,
  });
}

/** An earlier pass of TIP1-KIP1, as stored; answers the text of the file. */
function storePass(): string {
  const text = `${JSON.stringify({ 'TIP1-KIP1': { value: 0, target: 't', pass: true } })}\n`;
  writeFileSync(join(root, 'autobuild', 'kpi.json'), text);
  writeFileSync(logFile(), HEADER);
  return text;
}

describe('options', () => {
  it('args: the ids of --only keep their order, with --gate and --no-write', () => {
    expect(parseArgs(['--only', 'KIP2,KIP1', '--gate', '--no-write'])).toEqual({
      only: ['KIP2', 'KIP1'],
      isList: false,
      isGate: true,
      isNoWrite: true,
      isQuick: false,
    });
  });
  it('args: a run needs --only or --list', () => {
    for (const argv of [[], ['--gate'], ['--no-write'], ['--quick']]) {
      expect(() => parseArgs(argv)).toThrow('no figure named');
    }
  });
  it('args: an unknown option is refused', () => {
    expect(() => parseArgs(['--only', 'KIP1', '--bogus'])).toThrow('unknown option');
    expect(() => parseArgs(['KIP1'])).toThrow('unknown option');
  });
  it('args: a value that is missing is refused', () => {
    for (const argv of [['--only'], ['--only', '--gate'], ['--only', '']]) {
      expect(() => parseArgs(argv)).toThrow('needs a value');
    }
  });
  it('args: an id twice, or --only twice, is refused', () => {
    expect(() => parseArgs(['--only', 'KIP1,KIP1'])).toThrow('twice');
    expect(() => parseArgs(['--only', 'KIP1', '--only', 'KIP2'])).toThrow('twice');
  });
  it('args: an id of the wrong form is refused', () => {
    for (const id of ['KIP01', 'kip1', 'KIP1000', 'KIP', 'KIP1,', '../KIP1']) {
      expect(() => parseArgs(['--only', id])).toThrow('no id of a figure');
    }
  });
  it('args: --list stands alone and --quick not with --gate', () => {
    expect(parseArgs(['--list']).isList).toBe(true);
    expect(() => parseArgs(['--list', '--gate'])).toThrow('alone');
    expect(() => parseArgs(['--list', '--only', 'KIP1'])).toThrow('alone');
    expect(() => parseArgs(['--only', 'KIP1', '--quick', '--gate'])).toThrow('not with --gate');
  });
  it('args: an id without a file says which there are, with and without --gate', async () => {
    for (const argv of [
      ['--only', 'KIP99'],
      ['--only', 'KIP1,KIP99', '--gate'],
    ]) {
      const ran = await run('pair', argv);
      expect(ran.code).toBe(1);
      expect(ran.err).toContain('no file tools/kpi/industry/KIP99.mjs; there are: KIP1, KIP2');
      expect(ran.out).toBe('');
    }
    expect(readKpi(root)).toEqual({});
  });
});

describe('the folder', () => {
  it('folder: a missing folder counts as empty', async () => {
    expect(checkFolder(join(root, 'nowhere'))).toEqual({ ids: [], faults: [] });
    const ran = await run('', ['--list'], join(root, 'nowhere'));
    expect(ran).toMatchObject({ code: 0, out: 'no figure yet' });
  });
  it('folder: every wrong name fails by name', () => {
    const names = ['kip1.mjs', 'KIP01.mjs', 'KIP1.ts', 'KIP1-old.mjs', 'KIP1000.mjs', '.hidden'];
    const { faults } = checkFolder(folderOf(Object.fromEntries(names.map((n) => [n, '']))));
    for (const name of names) expect(faults).toContain(`${name} is not named KIP<n>.mjs`);
  });
  it('folder: two names that differ only in case fail', () => {
    const { faults } = checkFolder(folderOf({ 'KIP1.mjs': '', 'Kip1.mjs': '' }));
    expect(faults).toContain('KIP1.mjs and Kip1.mjs differ only in case');
  });
  it('folder: folders in it are not looked into, and ids stand by number', () => {
    const folder = folderOf({ 'KIP10.mjs': '', 'KIP2.mjs': '' });
    mkdirSync(join(folder, 'helpers'));
    writeFileSync(join(folder, 'helpers', 'anything.ts'), '');
    expect(checkFolder(folder)).toEqual({ ids: ['KIP2', 'KIP10'], faults: [] });
  });
  it('folder: a wrong name stops the run before anything is imported', async () => {
    const folder = folderOf({ 'KIP1.mjs': 'throw new Error("imported");', 'notes.txt': '' });
    const ran = await run('', ['--only', 'KIP1'], folder);
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('notes.txt is not named');
    expect(ran.err).not.toContain('imported');
  });
  it('folder: only the files asked for are imported', async () => {
    const folder = folderOf({
      'KIP1.mjs': readFileSync(join(fixtures, 'pair', 'KIP1.mjs'), 'utf8'),
      'KIP2.mjs': 'this is not JavaScript {',
    });
    expect((await run('', ['--only', 'KIP1'], folder)).code).toBe(0);
    const broken = await run('', ['--only', 'KIP2'], folder);
    expect(broken.code).toBe(1);
    expect(broken.err).toContain('KIP2.mjs cannot be imported');
  });
});

describe('the exports', () => {
  it('contract: a good file has no fault', () => {
    expect(checkExports(good, 'KIP1')).toEqual([]);
  });
  it('contract: id must be the name of the file', () => {
    expect(faultsOf({ id: 'KIP2' })).toContain('id must be');
    expect(faultsOf({ id: undefined })).toContain('id must be');
  });
  it('contract: track, title and measure are checked', () => {
    for (const track of ['T', 'tip1', 'TIP-1', 'TIP12345678', 7]) {
      expect(faultsOf({ track })).toContain('track must be');
    }
    expect(faultsOf({ title: ' ' })).toContain('title must be');
    expect(faultsOf({ measure: 1 })).toContain('measure must be');
  });
  it('contract: figures are a list of 1 to 8', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...figure, key: `k${i}` }));
    expect(faultsOf({ figures: many(8) })).toBe('');
    for (const figures of [[], many(9), {}, undefined]) {
      expect(faultsOf({ figures })).toContain('1 to 8');
    }
    expect(faultsOf({ figures: [null] })).toContain('must be an object');
  });
  it('contract: keys are unique and of their form', () => {
    expect(faultsOf({ figures: [figure, figure] })).toContain('stands twice');
    for (const key of ['Count', 'a-b', `a${'b'.repeat(40)}`, '']) {
      expect(faultsOf({ figures: [{ ...figure, key }] })).toContain('.key must match');
    }
  });
  it('contract: each figure has exactly one finite target, a text and maybe a unit', () => {
    for (const change of [
      { atMost: undefined },
      { atLeast: 1 },
      { atMost: Number.NaN },
      { atMost: Number.POSITIVE_INFINITY },
      { atMost: '0' },
    ]) {
      expect(faultsOf({ figures: [{ ...figure, ...change }] })).toContain('exactly one of');
    }
    expect(faultsOf({ figures: [{ ...figure, says: '' }] })).toContain('.says');
    expect(faultsOf({ figures: [{ ...figure, unit: 1 }] })).toContain('.unit');
  });
  it('contract: every fault is named at once', () => {
    const faults = checkExports({}, 'KIP1');
    for (const word of ['id', 'track', 'title', 'measure', 'figures']) {
      expect(faults.some((fault: string) => fault.startsWith(word))).toBe(true);
    }
  });
  it('contract: a wrong export exits 1 and nothing is measured', async () => {
    const folder = folderOf({ 'KIP1.mjs': "export const id = 'KIP2';" });
    for (const argv of [
      ['--only', 'KIP1'],
      ['--only', 'KIP1', '--gate'],
    ]) {
      const ran = await run('', argv, folder);
      expect(ran.code).toBe(1);
      expect(ran.err).toContain('KIP1.mjs: id must be');
      expect(ran.err).toContain('measure must be a function');
    }
    expect(readKpi(root)).toEqual({});
  });
});

describe('the judge', () => {
  const three = [
    { key: 'read', says: 'pictures read', atLeast: 95, unit: '%' },
    { key: 'wrong', says: 'read wrongly', atMost: 0 },
    { key: 'uses', says: 'uses', exactly: 50 },
  ];
  const passOf = (change: Record<string, unknown>) =>
    judge(three, { values: { ...GOOD, ...change } }).pass;

  it('judge: one figure at its limit is met and just past it is not', async () => {
    give({ values: { accepted: 0 } });
    expect((await run('one', ['--only', 'KIP1', '--gate'])).code).toBe(0);
    give({ values: { accepted: 1 } });
    expect((await run('one', ['--only', 'KIP1', '--gate'])).code).toBe(1);
  });
  it('judge: atLeast at its limit and just under it', () => {
    expect(passOf({})).toBe(true);
    expect(passOf({ read: 94.999 })).toBe(false);
  });
  it('judge: atMost at its limit and just over it', () => {
    expect(passOf({ wrong: -1 })).toBe(true);
    expect(passOf({ wrong: 0.001 })).toBe(false);
  });
  it('judge: exactly at its value and one to either side', () => {
    expect([passOf({ uses: 49 }), passOf({ uses: 50 }), passOf({ uses: 51 })]).toEqual([
      false,
      true,
      false,
    ]);
  });
  it('judge: a value that is missing, null, NaN, infinite or a text is a miss', () => {
    for (const wrong of [undefined, null, Number.NaN, Number.NEGATIVE_INFINITY, '0']) {
      expect(judge(three, { values: { ...GOOD, wrong } })).toMatchObject({
        pass: false,
        value: 95,
        isUnreadable: false,
      });
    }
  });
  it('judge: the value is null when the first figure was not measured', () => {
    expect(judge(three, { values: { wrong: 0, uses: 50 } })).toMatchObject({
      value: null,
      pass: false,
    });
  });
  it('judge: a key that no figure declares is a miss', () => {
    const verdict = judge(three, { values: { ...GOOD, extra: 1 } });
    expect(verdict.pass).toBe(false);
    expect(verdict.note).toContain("'extra' that no figure declares");
  });
  it('judge: an answer that is no object is unreadable and exits 1 without --gate', async () => {
    for (const answer of [null, 3, 'ok', [], {}, { values: [] }, { notMeasured: 1 }]) {
      expect(judge(three, answer)).toMatchObject({ pass: false, isUnreadable: true });
    }
    give(5);
    expect((await run('one', ['--only', 'KIP1'])).code).toBe(1);
  });
  it('judge: notMeasured is a miss that exits 0 without --gate and 1 with it', async () => {
    give({ notMeasured: 'no browser', values: { accepted: 0 } });
    expect((await run('one', ['--only', 'KIP1'])).code).toBe(0);
    expect((await run('one', ['--only', 'KIP1', '--gate'])).code).toBe(1);
    expect(readKpi(root)['TIP1-KIP1']).toMatchObject({ value: null, pass: false });
  });
  it('judge: a throw and a rejected promise are misses that exit 1 without --gate', async () => {
    for (const kase of ['throws', 'rejects']) {
      const ran = await run(kase, ['--only', 'KIP1']);
      expect(ran.code).toBe(1);
      expect(ran.out).toContain('threw:');
      expect(readKpi(root)['TIP1-KIP1']).toMatchObject({ value: null, pass: false });
    }
  });
  it('judge: NaN from a file is a miss and never a pass', async () => {
    expect((await run('nan', ['--only', 'KIP1', '--gate'])).code).toBe(1);
    expect(readKpi(root)['TIP1-KIP1']).toMatchObject({ value: null, pass: false });
  });
  it('judge: a file that moves its target or track in measure is judged by the checked ones', async () => {
    const ran = await run('moves', ['--only', 'KIP1', '--gate']);
    expect(ran.code).toBe(1);
    expect(readKpi(root)).toEqual({
      'TIP1-KIP1': { value: 50, target: 'count at most 0', pass: false, detail: 'count 50' },
    });
  });
  it('judge: a plain miss exits 0 without --gate', async () => {
    give({ values: { accepted: 2 } });
    expect((await run('one', ['--only', 'KIP1'])).code).toBe(0);
  });
  it('judge: the target is made from the figures', () => {
    expect(targetOf(three)).toBe(
      'pictures read at least 95 %; read wrongly at most 0; uses exactly 50',
    );
  });
});

describe('what is written', () => {
  it('written: the reading stands under track and id with every figure', async () => {
    give({ values: { ...GOOD, read: 97.5 }, detail: '60 pictures, seed 48' });
    await run('three', ['--only', 'KIP3']);
    expect(readKpi(root)['TIP8-KIP3']).toEqual({
      value: 97.5,
      target: 'pictures read at least 95 %; read wrongly at most 0; uses of the link exactly 50',
      pass: true,
      detail: 'pictures read 97.5 %; read wrongly 0; uses of the link 50; 60 pictures, seed 48',
    });
  });
  it('written: a row of the log with day, step, id, figures and verdict', async () => {
    give({ values: GOOD, detail: 'seed 48' });
    await run('three', ['--only', 'KIP3']);
    expect(log()).toBe(
      `${HEADER}| 2026-12-25 | S1 | TIP8-KIP3 | pictures read 95 %; read wrongly 0; uses of the link 50 | target met; seed 48 |\n`,
    );
  });
  it('written: a miss says which figure missed', async () => {
    give({ values: { ...GOOD, wrong: 2 } });
    await run('three', ['--only', 'KIP3']);
    expect(log()).toContain('| target missed: read wrongly 2 (at most 0) |');
  });
  it('written: bars and line ends are taken out of the texts', async () => {
    await run('throws', ['--only', 'KIP1']);
    const row = log().slice(HEADER.length);
    expect(row).toContain('threw: no / database here');
    expect(row.trimEnd().split('\n')).toHaveLength(1);
    expect(row.split('|')).toHaveLength(7);
  });
  it('written: other entries of kpi.json are kept', async () => {
    writeFileSync(join(root, 'autobuild', 'kpi.json'), '{"K1":{"value":0,"pass":true}}');
    give({ values: { accepted: 0 } });
    await run('one', ['--only', 'KIP1']);
    expect(Object.keys(readKpi(root))).toEqual(['K1', 'TIP1-KIP1']);
    expect(readKpi(root).K1).toEqual({ value: 0, pass: true });
  });
  it('written: two ids in the given order, both though the first misses', async () => {
    const ran = await run('pair', ['--only', 'KIP1,KIP2', '--gate']);
    expect(ran.code).toBe(1);
    expect(readKpi(root)['TIP1-KIP1'].pass).toBe(false);
    expect(readKpi(root)['TIP1-KIP2'].pass).toBe(true);
    expect(log().indexOf('TIP1-KIP1')).toBeLessThan(log().indexOf('TIP1-KIP2'));
  });
  it('written: --quick writes nothing and tells the file', async () => {
    give({ values: GOOD });
    const ran = await run('three', ['--only', 'KIP3', '--quick']);
    expect(ran.code).toBe(0);
    expect(ran.out).toContain('a small run');
    expect(readKpi(root)).toEqual({});
    expect(() => log()).toThrow();
  });
  it('written: --no-write writes nothing, and with --gate a miss still exits 1', async () => {
    give({ values: { ...GOOD, wrong: 1 } });
    const ran = await run('three', ['--only', 'KIP3', '--no-write', '--gate']);
    expect(ran.code).toBe(1);
    expect(ran.out).toContain('a full run');
    expect(readKpi(root)).toEqual({});
    expect(() => log()).toThrow();
  });
  it('written: a reading that cannot be written exits 1', async () => {
    writeFileSync(join(root, 'autobuild', 'kpi.json'), 'no JSON');
    give({ values: { accepted: 0 } });
    const ran = await run('one', ['--only', 'KIP1']);
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('is not written');
  });
});

describe('the command', () => {
  it('command: a good figure exits 0 and is written with the step of INDUSTRY_STEP', () => {
    give({ values: { accepted: 0 } });
    const ran = command('one', ['--only', 'KIP1', '--gate']);
    expect(ran.status).toBe(0);
    expect(readKpi(root)['TIP1-KIP1'].pass).toBe(true);
    expect(log()).toContain('| S9 | TIP1-KIP1 |');
  });
  it('command: without a folder an id has no file, and --list says so', () => {
    const ran = command(null, ['--only', 'KIP1']);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('there are: none');
    expect(command(null, ['--list']).stdout).toContain('no figure yet');
  });
  it('command: --list prints id, track, title and targets', () => {
    const ran = command('one', ['--list']);
    expect(ran.status).toBe(0);
    expect(ran.stdout).toContain('KIP1  TIP1  Broken packs: broken packs accepted at most 0');
  });
  for (const [kase, says] of [
    ['exit', 'command: process.exit(0) inside measure replaces a stored pass and exits 1'],
    ['hang', 'command: a promise that never settles replaces a stored pass and exits 1'],
  ] as const) {
    it(says, () => {
      for (const argv of [
        ['--only', 'KIP1', '--gate'],
        ['--only', 'KIP1'],
      ]) {
        storePass();
        expect(command(kase, argv).status).toBe(1);
        expect(readKpi(root)['TIP1-KIP1']).toMatchObject({
          value: null,
          pass: false,
          detail: 'ended without an answer',
        });
        expect(log()).toContain('| S9 | TIP1-KIP1 | not measured |');
      }
    });
  }
  it('command: with --no-write an ended measurement exits 1 and the files stay', () => {
    for (const kase of ['exit', 'hang']) {
      const stored = storePass();
      rmSync(join(root, 'tools'), { recursive: true, force: true });
      expect(command(kase, ['--only', 'KIP1', '--gate', '--no-write']).status).toBe(1);
      expect(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8')).toBe(stored);
      expect(log()).toBe(HEADER);
    }
  });
  it('command: a file that ends the process or never ends while imported writes nothing', () => {
    for (const kase of ['exit-import', 'hang-import']) {
      const stored = storePass();
      rmSync(join(root, 'tools'), { recursive: true, force: true });
      const ran = command(kase, ['--only', 'KIP1']);
      expect(ran.status).toBe(1);
      expect(ran.stderr).toContain('while it was imported');
      expect(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8')).toBe(stored);
      expect(log()).toBe(HEADER);
    }
  });
  it('command: an error thrown by a timer after a good answer exits 1', () => {
    const ran = command('late', ['--only', 'KIP1', '--gate']);
    expect(ran.stdout).toContain('target met');
    expect(ran.stderr).toContain('late');
    expect(ran.status).toBe(1);
  });
});
