// Tests of KPO3 (tools/kpi/posts.mjs): the arguments, every condition of the gate missed by one, a run of
// 200 documents and that it is the same again, a planted fault, what a disagreement looks like, and
// `--record` into a temporary folder. The full measurement is not run here.
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countText } from '../../../packages/posts/src/index.ts';
import { mulberry32 } from '../automations-kernel/random.mjs';
import { readKpi } from '../lib.mjs';
import {
  escaped,
  gateProblems,
  LEAST,
  measure,
  plantProblems,
  run,
  writeRecord,
} from '../posts/kpo3.mjs';
import { documentAt } from '../posts/kpo3-documents.mjs';
import { ALL_NUMBERS, numbersOf } from '../posts/kpo3-limits.mjs';
import { formsOf, NETWORKS, rulesOf } from '../posts/kpo3-parts.mjs';
import { findPlant, plantsOf } from '../posts/kpo3-plants.mjs';
import { judgeCase } from '../posts/kpo3-send.mjs';
import { exactText, SCRIPT_NAMES } from '../posts/kpo3-texts.mjs';
import { parseArgs } from '../posts.mjs';

type Result = ReturnType<typeof measure>;
interface Plant {
  name: string;
  network: string | null;
  path: string | null;
  rules: unknown;
}
const pathOf = ({ network, path }: { network: string; path: string }) => `${network}:${path}`;
const FORMS: [string, string][] = NETWORKS.flatMap((network: string) =>
  formsOf(rulesOf(network)).map((form: string) => [network, form]),
);

/** A result that passes the gate with nothing to spare. */
function justEnough(): Result {
  const cells: Record<string, unknown> = {};
  for (const network of NETWORKS) {
    const own = FORMS.filter(([one]) => one === network);
    own.forEach(([, form], i) => {
      const n = i === 0 ? LEAST.perNetwork - LEAST.perForm * (own.length - 1) : LEAST.perForm;
      cells[`${network} ${form}`] = { accepted: { good: n }, refused: 0, codes: {} };
    });
  }
  return {
    seed: 1,
    documents: 5_000,
    groups: {
      good: { of: 2_000, some: 1_500, whole: 1_900 },
      limit: { of: 1_250, some: 0, whole: 0 },
      files: { of: 750, some: 0, whole: 0 },
      hostile: { of: 1_000, some: 0, whole: 0 },
    },
    cells,
    reached: ALL_NUMBERS.map(pathOf),
    disagreements: [],
    exceptions: [],
    seconds: 59.9,
  } as unknown as Result;
}

describe('arguments', () => {
  it('measures all without a gate by default', () => {
    expect(parseArgs([])).toEqual({
      kpis: ['KPO3'],
      isGate: false,
      isRecord: false,
      step: null,
      seed: null,
      documents: null,
      plant: null,
    });
  });

  it('takes each of them', () => {
    expect(parseArgs(['--only', 'KPO3', '--gate', '--seed', '7'])).toMatchObject({
      kpis: ['KPO3'],
      isGate: true,
      seed: 7,
    });
    expect(parseArgs(['--documents', '200']).documents).toBe(200);
    expect(parseArgs(['--plant', 'all']).plant).toBe('all');
    expect(parseArgs(['--plant', 'x:text.max']).plant).toBe('x:text.max');
    expect(parseArgs(['--record', '--step', 'X01'])).toMatchObject({ isRecord: true, step: 'X01' });
  });

  it.each([
    [['--only', 'KPO1'], /KPO1/],
    [['--only'], /--only/],
    [['--gated'], /--gated/],
    [['KPO3'], /KPO3/],
    [['--seed', 'x'], /--seed/],
    [['--documents', '0'], /--documents/],
    [['--plant', 'x:text.least'], /x:text\.max/],
    [['--step', 'X01'], /--step/],
    [['--record', '--seed', '7'], /--record/],
    [['--record', '--documents', '9'], /--record/],
    [['--record', '--plant', 'all'], /--record/],
  ])('refuses %j', (argv, says) => {
    expect(() => parseArgs(argv)).toThrow(says);
  });
});

describe('the gate', () => {
  it('is passed with just enough of everything', () => {
    expect(gateProblems(justEnough())).toEqual([]);
  });

  const less: [string, (r: Result) => void, RegExp][] = [
    [
      'one accepted and refused',
      (r) => r.disagreements.push({} as never),
      /accepted and refused: 1/,
    ],
    ['one exception', (r) => r.exceptions.push({} as never), /exceptions: 1/],
    ['one document fewer', (r) => Object.assign(r, { documents: 4_999 }), /documents: 4,999/],
    ['60 s', (r) => Object.assign(r, { seconds: 60 }), /60\.0 s/],
    ['one accepted document fewer', (r) => Object.assign(r.groups.good, { some: 1_499 }), /1,499/],
    [
      'one good document fewer',
      (r) => Object.assign(r.groups.good, { whole: 1_899 }),
      /1899 of 2000/,
    ],
  ];
  it.each(less)('refuses %s', (_what, change, says) => {
    const result = justEnough();
    change(result);
    expect(gateProblems(result)).toEqual([expect.stringMatching(says)]);
  });

  it.each(FORMS)('refuses one pair fewer of %s %s', (network, form) => {
    const result = justEnough();
    const cell = (result.cells as Record<string, { accepted: { good: number } }>)[
      `${network} ${form}`
    ];
    if (cell === undefined) throw new Error('no such cell');
    cell.accepted.good -= 1;
    const problems = gateProblems(result);
    expect(problems).toContain(`accepted pairs of ${network}: 149, at least 150 expected`);
    // The first form of each has pairs to spare; every other has just enough.
    const isFull = cell.accepted.good >= LEAST.perForm;
    expect(problems).toHaveLength(isFull ? 1 : 2);
  });

  it.each(ALL_NUMBERS.map(pathOf))('refuses when no document stands at %s', (path: string) => {
    const result = justEnough();
    result.reached = result.reached.filter((one: string) => one !== path);
    expect(gateProblems(result)).toEqual([`no accepted document stands exactly at ${path}`]);
  });

  it('of the planted faults: one not found, fewer than the numbers, 120 s', () => {
    const all = ALL_NUMBERS.map((one) => ({ name: pathOf(one), found: true }));
    expect(plantProblems(all, 119.9)).toEqual([]);
    expect(plantProblems([{ name: 'x:choices', found: false }, ...all], 1)).toEqual([
      'not found: x:choices',
    ]);
    expect(plantProblems(all.slice(1), 1)).toHaveLength(1);
    expect(plantProblems(all, 120)).toHaveLength(1);
  });
});

describe('the numbers of the rule files', () => {
  it('are all known; a new one ends the measurement', () => {
    const rules = structuredClone(rulesOf('linkedin'));
    expect(numbersOf(rules).map(([path]: [string]) => path)).toContain('pictures.maxPixels');
    rules.linkTitle.min = 1;
    expect(() => numbersOf(rules)).toThrow(/linkTitle\.min/);
  });

  it('have a planted fault each, one stricter than the limit that counts', () => {
    const plants: Plant[] = plantsOf();
    const names = plants.map(({ name }) => name);
    for (const one of ALL_NUMBERS) expect(names).toContain(pathOf(one));
    expect(new Set(names).size).toBe(names.length);
    const bytes = plants.find(({ name }) => name === 'instagram:pictures.bytes');
    expect(bytes?.rules).toMatchObject({ pictures: { bytes: 4_999_999 } });
    // The rules themselves stay as they are.
    expect(rulesOf('instagram').pictures.bytes).toBe(8_000_000);
  });
});

describe('the documents', () => {
  it('have texts of exactly the length asked for, as the package counts it', () => {
    const next = mulberry32(1);
    for (const script of SCRIPT_NAMES) {
      for (const way of ['utf16', 'codepoint', 'x_weighted'] as const) {
        for (const target of [1, 2, 30, 280, 1_001]) {
          const text = exactText(next, target, way, { script, hashtags: 2, addresses: true });
          expect([script, way, countText(text, way)]).toEqual([script, way, target]);
        }
      }
    }
  });

  it('have finished pictures of the least bytes, the most and any between, whatever the document', () => {
    // The first file of the first channel: the bytes of each document are drawn anew.
    const bytes = Array.from({ length: 400 }, (_, i) => documentAt(5, i))
      .filter(({ group }) => group === 'good')
      .flatMap((kase) => {
        const { network, form, sent } = judgeCase(kase).pairs[0] ?? {};
        return network !== 'google_business' && form === 'picture' && sent?.plan
          ? [sent.plan.media[0]?.bytes]
          : [];
      });
    expect(bytes).toContain(1);
    expect(bytes).toContain(5_000_000);
    expect(new Set(bytes).size).toBeGreaterThan(5);
  });

  it('are of the four groups in their shares', () => {
    const groups = Array.from({ length: 200 }, (_, i) => documentAt(5, i).group);
    const of = (group: string) => groups.filter((one) => one === group).length;
    expect(['good', 'limit', 'files', 'hostile'].map(of)).toEqual([80, 50, 30, 40]);
  });
});

describe('a run', () => {
  const { seconds: _seconds, ...first } = measure({ seed: 7, documents: 200 });

  it('of 200 documents finds nothing accepted and refused, and is too short for the gate', () => {
    expect(first.disagreements).toEqual([]);
    expect(first.exceptions).toEqual([]);
    expect(first.groups.good.whole).toBeGreaterThanOrEqual(76);
    expect(gateProblems({ ...first, seconds: 1 })).toContain(
      'documents: 200, at least 5,000 expected',
    );
  });

  it('gives the same numbers for the same seed, others for another', () => {
    const { seconds: _again, ...second } = measure({ seed: 7, documents: 200 });
    expect(second).toEqual(first);
    const { seconds: _other, ...other } = measure({ seed: 8, documents: 200 });
    expect(other.cells).not.toEqual(first.cells);
  });

  it('finds a planted fault, and none where nothing is planted', () => {
    const plant = plantsOf().find(({ name }: Plant) => name === 'youtube:video.parts.step');
    expect(findPlant(plant, 7)).toMatchObject({ found: true, code: 'part' });
    const none = { ...plant, rules: rulesOf('youtube') };
    expect(findPlant(none, 7)).toMatchObject({ found: false, documents: 500 });
  });

  it('finds a network that wants a link with every button, and one that takes none', () => {
    const found = ['needs', 'bars'].map((way) =>
      findPlant(
        plantsOf().find(({ name }: Plant) => name === `google_business:choices.link.${way}`),
        7,
      ),
    );
    expect(found).toMatchObject([
      { found: true, code: 'link_missing' },
      { found: true, code: 'link_not_taken' },
    ]);
  });

  it('has posts at Google with each button, with and without a link, and offers without either', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      for (const { network, sent } of judgeCase(documentAt(7, i)).pairs) {
        if (network !== 'google_business' || sent?.refused !== null) continue;
        const { link, options } = sent.plan;
        const kind = options.topic === 'offer' ? 'offer' : 'post';
        seen.add(
          `${kind}, ${options.button ?? 'no button'}, ${link === null ? 'no link' : 'link'}`,
        );
      }
    }
    expect([...seen].sort()).toEqual([
      'offer, no button, no link',
      'post, book, link',
      'post, call, no link',
      'post, learn_more, link',
      'post, no button, link',
      'post, no button, no link',
    ]);
  });

  it('has posts at Google that the check refuses for the link or the button alone', () => {
    const wanted = ['link_missing', 'link_not_allowed', 'not_supported'];
    const seen = new Set<string>();
    // Until all three are found: the documents after that say nothing new, and take the time limit.
    for (let i = 0; i < 3_000 && !wanted.every((code) => seen.has(code)); i += 1) {
      const kase = documentAt(7, i);
      if (!kase.how?.includes('answer')) continue;
      for (const { network, codes } of judgeCase(kase).pairs) {
        if (network === 'google_business' && codes.length === 1) seen.add(codes[0]);
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(wanted));
  });

  it('counts a post that the network refuses, with its code', () => {
    const plant = plantsOf().find(({ name }: Plant) => name === 'x:choices');
    const kase = Array.from({ length: 50 }, (_, i) => documentAt(7, i)).find(
      (one) => one.group === 'good' && Object.hasOwn(one.doc.channels, 'channel-x'),
    );
    const { pairs } = judgeCase(kase, { rules: { x: plant?.rules } });
    const codes = pairs.map((one) => [one.network, one.sent?.refused]);
    expect(codes).toContainEqual(['x', 'choice_missing']);
    expect(codes.filter(([, code]) => code !== null)).toHaveLength(1);
  });

  it('prints a hostile text escaped only', () => {
    const loop: Record<string, unknown> = { text: 'a\u202eb\ud800\n\u0007', big: 1n };
    loop.self = loop;
    const said = escaped(loop);
    expect(said).toMatch(/^[\x20-\x7e]+$/);
    expect(said).toContain('\\u202e');
  });
});

describe('--record', () => {
  it('writes the reading and a row, met and missed; without it no file changes', () => {
    const root = mkdtempSync(join(tmpdir(), 'posts-'));
    mkdirSync(join(root, 'docs'));
    expect(writeRecord(justEnough(), 'X01', root)).toMatchObject({ value: 0, pass: true });
    expect(readKpi(root).KPO3).toMatchObject({ value: 0, pass: true });
    const args = { seed: 7, documents: 20, plant: null, step: 'X02' };
    const log = () =>
      readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
        .trim()
        .split('\n');
    run({ ...args, isRecord: false }, () => {}, root);
    expect(log()).toHaveLength(3);
    expect(log().at(-1)).toMatch(/\| X01 \| KPO3 \| 0 accepted and refused \| target met; /);
    run({ ...args, isRecord: true }, () => {}, root);
    expect(log()).toHaveLength(4);
    expect(log().at(-1)).toMatch(/\| X02 \| KPO3 \| 0 accepted and refused \| target missed; /);
    expect(readKpi(root).KPO3.pass).toBe(false);
  });
});
