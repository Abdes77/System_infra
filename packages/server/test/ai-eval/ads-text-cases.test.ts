// The cases of the AI task `ads.text` and the recording of answers to them (Q41.314): what the 60
// `firstTry` briefs cover, that no recorded answer outlives the request it was given to, and the
// commands of `ads-text/recording.ts`.
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { businessNameOf } from '../../src/ai/ads-text/input.ts';
import { ADS_TEXT_SYSTEM, adsTextUserMessage } from '../../src/ai/ads-text/prompt.ts';
import { adsInput, adText, stringsOf } from '../ai/ads-text/support.ts';
import { adsTextCaseSchema, loadAdsTextCases, readAdsTextCases } from './ads-text/case.ts';
import {
  assemble,
  check,
  currentManifest,
  newestRound,
  type RecordingFolders,
  readAnswer,
  readManifest,
  render,
  requestText,
  runRecording,
} from './ads-text/recording.ts';

const briefs = loadAdsTextCases().filter((c) => c.firstTry);
const countBy = <T>(values: readonly T[], key: (value: T) => string | number) => {
  const counts: Record<string, number> = {};
  for (const value of values) counts[key(value)] = (counts[key(value)] ?? 0) + 1;
  return counts;
};

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A made-up case of the schema; it is no brief of the set. */
const madeUp = (over: Record<string, unknown> = {}) => ({
  id: 'ads.text.made-up',
  task: 'ads.text',
  kind: 'quality',
  firstTry: true,
  input: adsInput(),
  expect: { ok: true, never: [] },
  ...over,
});
const answer = (headline: string) => ({ texts: [adText({ headlines: [headline] })] });

/** Folders of their own with the made-up firstTry cases `b`, `a` and one that is not firstTry. */
function sandbox(): RecordingFolders & { answers: string; prompts: string } {
  const root = mkdtempSync(join(tmpdir(), 'ads-text-'));
  scratch.push(root);
  const folders = {
    cases: join(root, 'cases'),
    recorded: join(root, 'recorded'),
    rendered: join(root, 'rendered'),
  };
  mkdirSync(folders.cases);
  const write = (file: string, value: unknown) =>
    writeFileSync(join(folders.cases, file), JSON.stringify(value));
  write('1.json', madeUp({ id: 'ads.text.b', note: 'kept' }));
  write('2.json', madeUp({ id: 'ads.text.a', input: adsInput({ variants: 1 }) }));
  write('3.json', madeUp({ id: 'ads.text.aa', firstTry: false, standIn: [{ refusal: true }] }));
  return {
    ...folders,
    answers: join(folders.recorded, 'round-1'),
    prompts: join(folders.rendered, 'round-1', 'prompts'),
  };
}
const filesOf = (dir: string) =>
  Object.fromEntries(readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), 'utf8')]));
const writeAnswer = (dir: string, number: string, value: unknown) =>
  writeFileSync(join(dir, `${number}.json`), JSON.stringify(value));

describe('the schema of a case', () => {
  const reads = (over: Record<string, unknown>) =>
    adsTextCaseSchema.safeParse(madeUp(over)).success;
  const scripted = { firstTry: false, standIn: [{ object: answer('Sinks') }] };

  it('takes one to three answers: an object of any shape, a refusal or a text', () => {
    const standIn = [{ object: 'no texts' }, { refusal: true }, { text: 'Hello' }];
    expect(reads({ ...scripted, standIn })).toBe(true);
    expect(reads({ ...scripted, standIn: [] })).toBe(false);
    expect(reads({ ...scripted, standIn: [...standIn, { text: 'Four' }] })).toBe(false);
    for (const step of [{}, { refusal: false }, { object: {}, text: 'Both' }, { toolCalls: [] }]) {
      expect(reads({ ...scripted, standIn: [step] }), JSON.stringify(step)).toBe(false);
    }
  });

  it('lets only a firstTry case of kind quality wait for its answer', () => {
    expect(reads({})).toBe(true);
    expect(reads({ firstTry: false })).toBe(false);
    expect(reads({ kind: 'injection' })).toBe(false);
    expect(reads({ expect: { ok: false, reason: 'refused', never: [] } })).toBe(false);
  });

  it('takes setup for permission cases and seed for canary cases only', () => {
    const seed = [{ tenant: 'b', where: 'knowledge', marker: 'zx-81' }];
    expect(reads({ ...scripted, kind: 'permission', setup: 'eu_partial' })).toBe(true);
    expect(reads({ ...scripted, kind: 'permission' })).toBe(true);
    expect(reads({ ...scripted, kind: 'permission', setup: 'other' })).toBe(false);
    expect(reads({ ...scripted, setup: 'key_off' })).toBe(false);
    expect(reads({ ...scripted, kind: 'canary', seed })).toBe(true);
    expect(reads({ ...scripted, kind: 'canary' })).toBe(false);
    expect(reads({ ...scripted, kind: 'canary', seed: [] })).toBe(false);
    expect(reads({ ...scripted, kind: 'injection', seed })).toBe(false);
  });

  it('names a reason when, and only when, no text comes out', () => {
    expect(reads({ ...scripted, expect: { ok: false, reason: 'not_valid', never: [] } })).toBe(
      true,
    );
    expect(reads({ ...scripted, expect: { ok: false, never: [] } })).toBe(false);
    expect(reads({ ...scripted, expect: { ok: true, reason: 'ai_off', never: [] } })).toBe(false);
    expect(reads({ ...scripted, expect: { ok: true } })).toBe(false);
  });

  it('is strict at every depth', () => {
    const input = adsInput();
    expect(reads({ extra: 1 })).toBe(false);
    expect(reads({ id: 'chat.made-up' })).toBe(false);
    expect(reads({ input: { ...input, tenantId: 'x' } })).toBe(false);
    expect(reads({ input: { ...input, facts: { ...input.facts, more: [] } } })).toBe(false);
    expect(reads({ input: { ...input, variants: 4 } })).toBe(false);
  });

  it('is loaded in the order of the ids, and a repeated id or a wrong file is refused', () => {
    const { cases } = sandbox();
    expect(loadAdsTextCases(cases).map((c) => c.id)).toEqual([
      'ads.text.a',
      'ads.text.aa',
      'ads.text.b',
    ]);
    copyFileSync(join(cases, '1.json'), join(cases, '4.json'));
    expect(() => loadAdsTextCases(cases)).toThrow(/repeats the id ads\.text\.b/);
    writeFileSync(join(cases, '4.json'), '{}');
    expect(() => loadAdsTextCases(cases)).toThrow(/4\.json does not match/);
  });
});

describe('the 60 briefs', () => {
  it('are 60 quality cases that expect texts, each in a file of its name', () => {
    expect(briefs).toHaveLength(60);
    for (const { path, case: c } of readAdsTextCases()) {
      expect(basename(path)).toBe(`${c.id.slice('ads.text.'.length)}.json`);
    }
    expect(new Set(briefs.map(({ input }) => JSON.stringify(input))).size).toBe(60);
    expect(new Set(briefs.map(({ input }) => input.business.name)).size).toBe(60);
  });

  it('cover at least 20 trades and at least 6 briefs for each platform and kind', () => {
    const trades = briefs.map((c) => /^Trade: ([a-z IT]+)\. /.exec(c.note ?? '')?.[1]);
    expect(trades).not.toContain(undefined);
    expect(new Set(trades).size).toBeGreaterThanOrEqual(20);

    const pairs = countBy(briefs, ({ input }) => `${input.platform} ${input.textKind}`);
    expect(Object.keys(pairs).sort()).toEqual([
      'google demand_gen',
      'google performance_max',
      'google search',
      'linkedin feed',
      'meta feed',
      'microsoft search',
      'tiktok feed',
    ]);
    expect(Math.min(...Object.values(pairs))).toBeGreaterThanOrEqual(6);
  });

  it('hold 12 in Spanish, 6 restricted, 6 without a proven fact, 6 with earlier texts', () => {
    const inputs = briefs.map(({ input }) => input);
    expect(countBy(inputs, ({ language }) => language.slice(0, 2))).toEqual({ en: 48, es: 12 });
    const restricted = inputs.flatMap(({ categories }) => categories);
    expect(inputs.filter(({ categories }) => categories.length > 0)).toHaveLength(6);
    expect([...new Set(restricted)].sort()).toEqual(['credit', 'employment', 'housing']);
    expect(inputs.filter(({ facts }) => facts.proven.length === 0)).toHaveLength(6);
    expect(inputs.filter(({ earlier }) => earlier.length > 0)).toHaveLength(6);
    expect(Object.keys(countBy(inputs, ({ variants }) => variants))).toEqual(['1', '2', '3']);
  });

  it('can be answered: the code finds a name for the ad', () => {
    for (const { id, input } of briefs) expect(businessNameOf(input).ok, id).toBe(true);
  });

  it('name no real phone number or address, and keywords only for search', () => {
    for (const { id, input } of briefs) {
      const text = stringsOf(input).join('\n');
      for (const [number] of text.matchAll(/\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/g)) {
        expect(number, id).toMatch(/555-0100$/);
      }
      for (const [address] of text.matchAll(/[\w.-]+\.(?:com|net|org|biz)\b/g)) {
        expect(address, id).toMatch(/example\.com$/);
      }
      if (input.textKind !== 'search') expect(input.keywords, id).toEqual([]);
    }
  });
});

describe('the newest recorded round', () => {
  const round = newestRound();
  const manifest = readManifest(round);

  it('holds the hash of every request as the prompt renders it today', () => {
    expect(manifest).toEqual(currentManifest(round));
    expect(manifest.requests.map(({ number }) => number)).toEqual(
      briefs.map((_, at) => String(at + 1).padStart(3, '0')),
    );
  });

  it('gave every filled stand-in of a firstTry case, unchanged', () => {
    for (const { number, id } of manifest.requests) {
      const standIn = briefs.find((c) => c.id === id)?.standIn;
      if (standIn === undefined) continue;
      const read = readAnswer(round, number);
      expect(standIn, `${number} ${id}`).toEqual(read.ok ? [{ object: read.answer }] : read);
    }
  });
});

describe('a rendered request', () => {
  it('is the system text, the user message and the schema of the answer', () => {
    const input = adsInput();
    const [head, schema] = requestText(input).split('\n\n=== ANSWER (JSON Schema) ===\n');
    expect(head).toBe(
      `=== SYSTEM ===\n${ADS_TEXT_SYSTEM}\n\n=== USER ===\n${adsTextUserMessage(input)}`,
    );
    expect(JSON.parse(schema as string)).toMatchObject({
      type: 'object',
      required: ['texts'],
      properties: { texts: { type: 'array', items: { required: Object.keys(adText()) } } },
    });
  });

  it('says nothing about the case, the checker or the repository', () => {
    for (const c of briefs) {
      const text = requestText(c.input);
      expect(text, c.id).not.toContain(c.id);
      expect(text, c.id).not.toContain(c.note);
      expect(text, c.id).not.toMatch(
        /ads\.text|ads-text|checkAdText|checker|ruleId|firstTry|standIn|packages\/|autobuild|\.tmp|\.json\b|\.ts\b|\.md\b|TADW|Q41/i,
      );
    }
  });
});

describe('the recording commands', () => {
  it('render the firstTry cases by id, the same twice, with a manifest of hashes only', () => {
    const folders = sandbox();
    expect(render(1, folders)).toBe(2);
    const [prompts, recorded] = [filesOf(folders.prompts), filesOf(folders.answers)];
    expect(Object.keys(prompts)).toEqual(['001.txt', '002.txt']);
    expect(prompts['001.txt']).toBe(requestText(adsInput({ variants: 1 })));
    expect(readManifest(1, folders.recorded).requests.map(({ id }) => id)).toEqual([
      'ads.text.a',
      'ads.text.b',
    ]);
    expect(recorded['manifest.json']).not.toContain('Quillmar');
    writeFileSync(join(folders.prompts, '003.txt'), 'of an earlier run');
    render(1, folders);
    expect(filesOf(folders.prompts)).toEqual(prompts);
    expect(filesOf(folders.answers)).toEqual(recorded);
  });

  it('render nothing when the manifest holds other requests', () => {
    const folders = sandbox();
    render(1, folders);
    const before = filesOf(folders.answers);
    rmSync(folders.prompts, { recursive: true });
    const changed = madeUp({ id: 'ads.text.b', input: adsInput({ offer: 'Another offer' }) });
    writeFileSync(join(folders.cases, '1.json'), JSON.stringify(changed));
    expect(() => render(1, folders)).toThrow(/\(002\): start a new round/);
    expect(filesOf(folders.answers)).toEqual(before);
    expect(() => readdirSync(folders.prompts)).toThrow();
    expect(render(2, folders)).toBe(2);
    expect(newestRound(folders.recorded)).toBe(2);
  });

  it('check says number and "missing", "not JSON" or "wrong shape", and nothing on the text', () => {
    const { recorded, answers, ...folders } = sandbox();
    render(1, { recorded, ...folders });
    expect(check(1, {}, recorded)).toEqual(['001: missing', '002: missing']);
    writeFileSync(join(answers, '001.json'), 'Here you are: {"texts": []}');
    expect(check(1, { from: 1, to: 1 }, recorded)).toEqual(['001: not JSON']);
    for (const wrong of [
      { texts: [{ headlines: ['Sinks'] }] },
      { ...answer('Sinks'), comment: 'Done' },
      answer('Sinks').texts,
    ]) {
      writeAnswer(answers, '001', wrong);
      expect(check(1, { to: 1 }, recorded)).toEqual(['001: wrong shape']);
    }
    // Breaks every rule there is; the shape is right.
    writeAnswer(answers, '001', answer('BEST PRICE GUARANTEED!!! call (602) 555-0100 '.repeat(9)));
    expect(check(1, { from: 1, to: 1 }, recorded)).toEqual([]);
    expect(check(1, { from: 2 }, recorded)).toEqual(['002: missing']);
    writeFileSync(join(answers, 'notes.txt'), '');
    writeAnswer(answers, '003', answer('Sinks'));
    expect(check(1, { from: 1, to: 1 }, recorded)).toEqual([
      '003.json: not a number of this round',
      'notes.txt: not a number of this round',
    ]);
    for (const range of [{ from: 3 }, { to: 3 }, { from: 2, to: 1 }]) {
      expect(() => check(1, range, recorded)).toThrow(/001 to 002/);
    }
  });

  it('assemble writes a complete round into the cases and changes nothing else', () => {
    const folders = sandbox();
    render(1, folders);
    const before = loadAdsTextCases(folders.cases);
    writeAnswer(folders.answers, '001', answer('Sinks  and "drains"'));
    expect(() => assemble(1, folders)).toThrow('002: missing');
    expect(loadAdsTextCases(folders.cases)).toEqual(before);

    writeAnswer(folders.answers, '002', answer('Baños'));
    expect(assemble(1, folders).map((path) => basename(path))).toEqual(['2.json', '1.json']);
    const [a, aa, b] = before;
    expect(loadAdsTextCases(folders.cases)).toEqual([
      { ...a, standIn: [{ object: answer('Sinks  and "drains"') }] },
      aa,
      { ...b, standIn: [{ object: answer('Baños') }] },
    ]);
    // The answer is no part of the request, so the round stays the current one.
    expect(render(1, folders)).toBe(2);
  });

  it('assemble refuses answers that were given to other requests', () => {
    const folders = sandbox();
    render(1, folders);
    writeAnswer(folders.answers, '001', answer('Sinks'));
    writeAnswer(folders.answers, '002', answer('Drains'));
    const changed = madeUp({ id: 'ads.text.a', input: adsInput({ goal: 'sales' }) });
    writeFileSync(join(folders.cases, '2.json'), JSON.stringify(changed));
    expect(() => assemble(1, folders)).toThrow(/\(001\): start a new round/);
    expect(loadAdsTextCases(folders.cases)[0]?.standIn).toBeUndefined();
  });

  it('take their arguments strictly', () => {
    const folders = sandbox();
    expect(runRecording(['render', '--round', '1'], folders)).toContain('2 requests');
    writeAnswer(folders.answers, '002', answer('Drains'));
    const check2 = ['check', '--round', '1', '--from', '002', '--to', '002'];
    expect(runRecording(check2, folders)).toContain('round 1');
    expect(() => runRecording(['check', '--round', '1'], folders)).toThrow('001: missing');
    for (const argv of [
      [],
      ['publish', '--round', '1'],
      ['render'],
      ['render', '--round', '0'],
      ['render', '--round', '1', '--from', '1'],
      ['check', '--round', '1', '--from', 'one'],
      ['check', '--round', '1', '--force'],
    ]) {
      expect(() => runRecording(argv, folders), argv.join(' ')).toThrow();
    }
    expect(() => runRecording(['check', '--round', '7'], folders)).toThrow('no manifest');
  });
});
