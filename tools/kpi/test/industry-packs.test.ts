// The two figures of the industry packs, KIP1 and KIP2: the set of broken packs, the judge of
// KIP1, which has to be able to miss, and the reading of the check behind KIP2.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PACK_ISSUE_CODES, PACKS } from '../../../packages/industry-packs/src/index.ts';
import { checks, judgePacks, measure as measureKip1 } from '../industry/KIP1.mjs';
import { measure as measureKip2, readOutput } from '../industry/KIP2.mjs';
import { brokenPacks } from '../industry/packs/broken.mjs';
import { repoRoot } from '../lib.mjs';

type Issue = { path: string; code: string; detail?: string };
type Check = (input: unknown, before?: unknown, refs?: unknown) => Issue[];

const entries = brokenPacks();
const run = (check: Check) =>
  judgePacks({ checkPack: check, checkPackWith: check }, entries, PACKS);
/** Both checks, each answer of them changed. */
const changedBy = (change: (issues: Issue[]) => Issue[]) => ({
  checkPack: ((...args) => change((checks.checkPack as Check)(...args))) as Check,
  checkPackWith: ((...args) => change((checks.checkPackWith as Check)(...args))) as Check,
});

/** What a value holds, as a text: a cycle, an accessor and a proxy that throws stand as words. */
function held(value: unknown, open = new Set<object>()): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'undefined';
  if (open.has(value)) return 'cycle';
  try {
    Object.getPrototypeOf(value);
  } catch {
    return 'throwing proxy';
  }
  open.add(value);
  const members = Object.entries(Object.getOwnPropertyDescriptors(value)).map(([key, member]) => {
    const inner = 'value' in member ? held(member.value, open) : 'accessor';
    return `${JSON.stringify(key)}:${inner}`;
  });
  open.delete(value);
  return `${Array.isArray(value) ? 'list' : 'object'}{${members.join(',')}}`;
}

describe('the set of broken packs', () => {
  it('set: has 200 entries with the least number of each real pack', () => {
    expect(entries).toHaveLength(200);
    const count = (from: string) => entries.filter((entry) => entry.from === from).length;
    expect(count('attempts')).toBe(40);
    expect(count('vehicles')).toBeGreaterThanOrEqual(60);
    expect(count('boats')).toBeGreaterThanOrEqual(50);
    expect(count('services')).toBeGreaterThanOrEqual(20);
  });

  it('set: all entries are different, in name and in what they hold', () => {
    expect(new Set(entries.map((entry) => entry.name)).size).toBe(entries.length);
    const contents = entries.map((entry) => held([entry.pack, entry.before, entry.refs]));
    expect(new Set(contents).size).toBe(entries.length);
    expect(brokenPacks().map((entry) => entry.name)).toEqual(entries.map((entry) => entry.name));
  });

  it('set: every code of the format stands in at least three entries', () => {
    const rare = PACK_ISSUE_CODES.filter(
      (code) =>
        entries.filter((entry) => entry.issues.some((issue: Issue) => issue.code === code)).length <
        3,
    );
    expect(rare).toEqual([]);
  });

  it('set: the check answers each entry as written and accepts every good pack', () => {
    expect(judgePacks(checks, entries, PACKS)).toEqual({
      values: { accepted: 0, refused: 0, wrongReason: 0 },
      misses: [],
    });
  });
});

describe('the judge of KIP1', () => {
  it('judge: a check that accepts everything lets 200 through', () => {
    expect(run(() => []).values).toEqual({ accepted: 200, refused: 0, wrongReason: 0 });
    const onlyOne = judgePacks({ ...checks, checkPack: () => [] }, entries, PACKS);
    expect(onlyOne.values).toEqual({ accepted: 160, refused: 0, wrongReason: 0 });
  });

  it('judge: a check that refuses everything with format refuses the good packs too', () => {
    const { values } = run(() => [{ path: '', code: 'format' }]);
    expect(values.accepted).toBe(0);
    expect(values.refused).toBe(PACKS.length);
    expect(values.wrongReason).toBe(200);
  });

  it('judge: a check that refuses a good pack only against itself is seen', () => {
    const againstItself = run((input, before, refs) =>
      input === before
        ? [{ path: 'key', code: 'key_changed' }]
        : (checks.checkPack as Check)(input, before, refs),
    );
    expect(againstItself.values.refused).toBe(PACKS.length);
  });

  it('judge: a check that throws accepts the broken and refuses the good', () => {
    const { values, misses } = run(() => {
      throw new Error('broken check');
    });
    expect(values).toEqual({ accepted: 200, refused: PACKS.length, wrongReason: 0 });
    expect(misses[0]).toContain('broken check');
  });

  it('judge: the right code at a wrong path is a wrong reason', () => {
    const moved = changedBy((issues) =>
      issues.map(({ path, code }) => ({ path: `${path}.x`, code })),
    );
    // The good packs have no issue, so nothing is moved there.
    expect(judgePacks(moved, entries, PACKS).values).toEqual({
      accepted: 0,
      refused: 0,
      wrongReason: 200,
    });
  });

  it('judge: one issue too many on each right answer is 200 wrong reasons', () => {
    const more = changedBy((issues) =>
      issues.length === 0 ? [] : [...issues, { path: 'zz', code: 'format' }],
    );
    expect(judgePacks(more, entries, PACKS).values.wrongReason).toBe(200);
  });

  it('judge: an added detail is not compared', () => {
    const detailed = changedBy((issues) => issues.map((issue) => ({ ...issue, detail: 'x' })));
    expect(judgePacks(detailed, entries, PACKS).values.wrongReason).toBe(0);
  });

  it('judge: a good pack the registry refuses counts once, and measure names the counts', async () => {
    // The same prefix and field ids under another key: only the registry sees it.
    const twice = [...PACKS, { ...(PACKS[0] as object), key: 'wagons' }];
    expect(judgePacks(checks, entries, twice).values.refused).toBe(1);
    const answer = await measureKip1();
    expect(answer.values).toEqual({ accepted: 0, refused: 0, wrongReason: 0 });
    expect(answer.detail).toContain('40 from attempts, 80 from vehicles');
  });
});

describe('the guards of KIP1', () => {
  afterEach(() => {
    vi.doUnmock('../industry/packs/broken.mjs');
    vi.doUnmock('../../../packages/industry-packs/src/index.ts');
    vi.resetModules();
  });

  /** `measure` of a fresh KIP1 that is handed these many entries and these packs. */
  async function measureWith(count: number, packs: readonly unknown[]) {
    vi.resetModules();
    vi.doMock('../industry/packs/broken.mjs', () => ({
      brokenPacks: () => entries.slice(0, count),
    }));
    vi.doMock('../../../packages/industry-packs/src/index.ts', async (original) => ({
      ...(await original<object>()),
      PACKS: packs,
    }));
    const fresh = await import('../industry/KIP1.mjs');
    return fresh.measure();
  }

  it('guard: 199 broken packs are no reading', async () => {
    await expect(measureWith(199, PACKS)).rejects.toThrow('199 broken packs instead of 200');
  });

  it('guard: a set without one of the three packs is no reading', async () => {
    for (const absent of ['vehicles', 'boats', 'services']) {
      const others = PACKS.filter((pack) => (pack as { key: string }).key !== absent);
      await expect(measureWith(200, others)).rejects.toThrow(`PACKS lacks ${absent}`);
    }
  });
});

describe('the reading of KIP2', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A root whose check prints and ends as said, for the fixture and for the repository. */
  function rootWith(forFixture: string, forRepository: string): string {
    const root = mkdtempSync(join(tmpdir(), 'kip2-'));
    roots.push(root);
    mkdirSync(join(root, 'tools', 'checks'), { recursive: true });
    writeFileSync(
      join(root, 'tools', 'checks', 'neutral-words.mjs'),
      `if (process.argv[2]) { ${forFixture} } else { ${forRepository} }`,
    );
    return root;
  }
  const place = '  packages/records/src/unit.ts:1: "truck" (identifier)';
  const bites = `console.error(${JSON.stringify(`neutral-words check failed:\n${place}`)}); process.exit(1)`;
  const ok = (files: number) => `console.log('neutral-words ok: ${files} files, 15 exceptions')`;

  it('words: a success is no place, with its files and exceptions', () => {
    expect(readOutput('neutral-words ok: 2672 files, 15 exceptions\n', 0)).toEqual({
      words: 0,
      files: 2672,
      exceptions: 15,
      places: [],
    });
  });

  it('words: every place counts, line 0 too, a line of an exception does not', () => {
    const text = [
      'neutral-words check failed:',
      place,
      '  packages/records/src/dealer-list.ts:0: "dealer" (path)',
      '  exception for a.ts: car: 2 places, 1 found',
      '  unused exception: b.ts: boat',
    ].join('\n');
    expect(readOutput(text, 1).words).toBe(2);
  });

  it('words: a crash, a signal and exit 1 without a place throw', () => {
    expect(() => readOutput('TypeError: x is not a function', 1)).toThrow();
    expect(() => readOutput('neutral-words check failed:\n  no files in templates', 1)).toThrow();
    expect(() => readOutput(place, null)).toThrow('signal');
    expect(() => readOutput(place, 2)).toThrow();
  });

  it('words: exit 0 without the line of success throws', () => {
    expect(() => readOutput('', 0)).toThrow();
    expect(() => readOutput(`neutral-words ok: 3000 files, 0 exceptions\n${place}`, 0)).toThrow();
  });

  it('words: a success over fewer than 2,000 files is no reading', async () => {
    await expect(measureKip2({ root: rootWith(bites, ok(1999)) })).rejects.toThrow('fewer than');
    await expect(measureKip2({ root: rootWith(bites, ok(2000)) })).resolves.toEqual({
      values: { words: 0 },
      detail: '2000 files, 15 exceptions',
    });
  });

  it('words: a check that no longer finds the word of its fixture throws', async () => {
    await expect(measureKip2({ root: rootWith(ok(5), ok(2600)) })).rejects.toThrow('fixture');
    await expect(measureKip2({ root: rootWith('process.exit(3)', ok(2600)) })).rejects.toThrow(
      'fixture',
    );
  });

  it('words: a miss gives the number of places and the first five', async () => {
    const seven = `for (let i = 1; i < 8; i += 1) console.error('  a.ts:' + i + ': "car" (string)'); process.exit(1)`;
    const answer = await measureKip2({ root: rootWith(bites, seven) });
    expect(answer.values).toEqual({ words: 7 });
    expect(answer.detail.split('; ')).toHaveLength(5);
  });

  it('words: the repository itself has no such place', async () => {
    const answer = await measureKip2({ root: repoRoot });
    expect(answer.values).toEqual({ words: 0 });
  });
});
