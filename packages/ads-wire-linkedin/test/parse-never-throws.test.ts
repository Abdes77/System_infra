// @vitest-environment node
// Q41.1027: 5,000 broken answers over every operation and the hook, the same on every run. Nothing
// throws, no change is a success without LinkedIn's own status for it, every error keeps the limits
// of the contract, and nothing a person wrote stands in one. As many again for each operation of
// `linkedinAds`.
import { describe, expect, it } from 'vitest';
import { linkedinAds, wire } from '../src/index.ts';
import type { WireError, WireLeadHook, WireOperation, WireResponse } from '../src/wire.ts';
import { type AnswerFixture, answerFixture, fixtureFile, fixtureFiles } from './fixtures.ts';
import {
  EFFECTS,
  EXTRA_EFFECTS,
  EXTRAS,
  type ExtraName,
  MANAGER_OPERATIONS,
  OPERATIONS,
  type OperationName,
} from './operations.ts';
import { mulberry32 } from './random.ts';

const CASES = 5_000;
type Name = OperationName | ExtraName;
const CONTRACT = Object.keys(EFFECTS) as OperationName[];
const EACH = Math.floor(CASES / (CONTRACT.length + 1));
const OF_THE_HOOK = CASES - EACH * CONTRACT.length;
const NAMES: readonly Name[] = [...CONTRACT, ...EXTRAS];
const EVERY_EFFECT = { ...EFFECTS, ...EXTRA_EFFECTS };

type Json = Record<string, unknown>;
type Operation = WireOperation<unknown, unknown>;
const operations = Object.fromEntries([
  ...OPERATIONS.map((name) => [name, wire.operations[name]]),
  ...MANAGER_OPERATIONS.map((name) => [`manager.${name}`, wire.manager?.[name]]),
  ...Object.entries(linkedinAds),
]) as Record<Name, Operation>;

/** LinkedIn's own success of each change: 'The answers' of the research document. */
const SUCCESS: Partial<Record<Name, number>> = {
  createCampaign: 201,
  createAdGroup: 201,
  createAd: 201,
  setStatus: 204,
  setBudget: 204,
  setEndDay: 204,
  setBid: 204,
  startImageUpload: 200,
  uploadImage: 201,
  createLeadForm: 201,
  createConversion: 201,
  sendResults: 201,
  'manager.createAccount': 201,
  'manager.requestIdentity': 204,
  'manager.closeAccount': 204,
  setRun: 204,
  setGroupTotal: 204,
  deleteDraft: 204,
  tieConversion: 204,
};
/** Of several ad groups the batch answers, with 200 and a result for each. */
const successOf = (name: Name, input: unknown) =>
  name === 'setEndDay' && (input as { adGroupIds: string[] }).adGroupIds.length > 1
    ? 200
    : SUCCESS[name];

// ---------- broken answers ----------

const EMAIL = 'marker.person@example.com';
const PHONES = ['+16505550199', '+1 (650) 555-0199'];
/** What the marker must not leave behind: also no half of the address, no digits of the number. */
const PERSONAL = /marker\.person|650\D{0,3}555\D{0,3}0199/;

/** Texts that JSON cannot hold as values: written as a word first, then put in its place. */
const RAW: Record<string, string> = {
  $deep: `${'['.repeat(100_000)}${']'.repeat(100_000)}`,
  $deepObject: `${'{"a":'.repeat(100_000)}1${'}'.repeat(100_000)}`,
  $lessDeep: `${'['.repeat(1_500)}${']'.repeat(1_500)}`,
  $infinite: '1e400',
  $long: '9'.repeat(400),
  $small: '1E-400',
  $minus: '-1',
  $minusZero: '-0',
  $part: '204.5',
  $unsafe: '9223372036854775807',
};
const ODD: readonly unknown[] = [
  ...[
    null,
    true,
    false,
    0,
    1,
    204,
    '',
    '204',
    'A_NEW_WORD',
    'constructor',
    '__proto__',
    '%',
    '%zz',
  ],
  ...['\u0000\u0007\u0085', '\ud83d', '🏠'.repeat(600), 'x'.repeat(1_200), 'BILLING_HOLD', 'daily'],
  ...['urn:li:sponsoredCampaign:', 'urn:li:sponsoredAccount:1', [], {}, [[]], [null], [{}]],
  ...[{ status: 204 }, { elements: [{}] }, { length: 3 }, { toString: 1 }, ...Object.keys(RAW)],
];
const HEADERS: readonly Record<string, string>[] = [
  {},
  { 'x-restli-id': '' },
  { 'x-restli-id': '%zz' },
  { 'x-restli-id': 'urn:li:person:x' },
  { 'x-restli-id': '1'.repeat(31) },
  { 'retry-after': 'soon' },
  { 'retry-after': '9'.repeat(400) },
  { 'retry-after': 'Mon, 21 Dec 2026 99:99:99 GMT' },
];

function maker(seed: number) {
  const random = mulberry32(seed);
  const below = (n: number) => Math.floor(random() * n);
  const pick = <T>(from: readonly T[]): T => from[below(from.length)] as T;

  /** A new one each time: the next change may fall into it. */
  const odd = () => structuredClone(pick(ODD));

  /** Every place of the value that can be changed: its holder and the key there. */
  function places(value: unknown, found: [Json, string][] = []): [Json, string][] {
    if (typeof value !== 'object' || value === null) return found;
    for (const key of Object.keys(value)) {
      found.push([value as Json, key]);
      places((value as Json)[key], found);
    }
    return found;
  }

  function change(root: Json, marker: string | null): void {
    const all = places(root);
    const [holder, key] = pick(all);
    const old = holder[key];
    switch (below(marker === null ? 4 : 6)) {
      case 0:
        delete holder[key];
        return;
      case 1:
        // Its JSON becomes `"__proto__": …`, a member as any other.
        holder.$proto = pick([{ elements: [], results: {} }, { status: 204 }, odd()]);
        return;
      case 2:
      case 3:
        holder[key] = odd();
        return;
      default: {
        // The person's words inside of LinkedIn's own, or in place of them.
        const text = typeof old === 'string' ? old : '';
        const at = below(text.length + 1);
        holder[key] = `${text.slice(0, at)}${marker}${text.slice(at)}`;
      }
    }
  }

  /** The bytes of an answer made from `text`; `marker` stands in it somewhere when there is one. */
  function body(text: string, marker: string | null): Uint8Array {
    const parsed: unknown = /^\s*[[{]/.test(text) ? JSON.parse(text) : { said: text };
    const root: Json = { root: parsed };
    if (marker !== null && typeof parsed === 'object') {
      // Half of them name an element, as a refusal of results does.
      const words = `Not valid: "${marker}", for (${marker})`;
      const entry = `{field=${marker}, batchIndex=0, type=${marker}, message=${words}}`;
      const said = pick([words, `Validation failed because [${entry}]`]);
      if (random() < 0.5) Object.assign(parsed as Json, { message: said, code: marker });
    }
    for (let n = below(4); n > 0; n -= 1) if (places(root).length > 0) change(root, marker);
    let written = JSON.stringify(root.root) ?? '';
    for (const [word, raw] of Object.entries(RAW)) {
      written = written.replaceAll(`"${word}"`, () => raw);
    }
    written = written.replaceAll('"$proto":', '"__proto__":');
    if (marker !== null && !written.includes(marker)) written += `, "${marker}"`;
    const kind = random();
    if (kind < 0.05) return new Uint8Array();
    if (kind < 0.1) written = `<html>${marker ?? 'Bad Gateway'}</html>`;
    else if (kind < 0.3) written = written.slice(0, below(written.length));
    const bytes = new TextEncoder().encode(written);
    if (kind > 0.85) {
      // Not UTF-8 any more, or by chance another text.
      for (let n = 0; n <= below(4); n += 1) bytes[below(bytes.length)] = below(256);
    }
    return bytes;
  }

  return { random, below, pick, body };
}

// ---------- what an answer may be ----------

function errorProblems(error: WireError, marked: boolean): string[] {
  const { code, message, field, outcome, retryAfterMs } = error;
  const texts = [code, message, field ?? ''];
  const bad: string[] = [];
  if (code === '' || code.length > 100) bad.push(`a code of ${code.length} characters`);
  if (message === '' || message.length > 1_000) bad.push(`a message of ${message.length}`);
  if (field !== null && (field === '' || field.length > 1_000))
    bad.push('a field that is too long');
  if (texts.some((text) => /[\p{Cc}\p{Cs}]/u.test(text))) bad.push('a control character');
  if (outcome !== 'not_applied' && outcome !== 'unknown') bad.push('no outcome');
  if (retryAfterMs !== null && !(retryAfterMs >= 0 && retryAfterMs < 1e15)) bad.push('the wait');
  if (marked && texts.some((text) => PERSONAL.test(text))) bad.push('personal data');
  return bad;
}

/** Whatever is wrong with what `parse` made of one answer. */
function problemsOf(name: Name, operation: Operation, given: AnswerFixture<unknown, never>) {
  const { ctx, input, response } = given;
  const marked = name === 'listLeads' || name === 'sendResults';
  const read = operation.parse(ctx, input, response);
  if (!read.ok) return errorProblems(read.error, marked);
  if (EVERY_EFFECT[name] === 'read') {
    const one = name === 'getObject' || name === 'readState';
    const nothing = one && response.status === 404 && read.value === null;
    return response.status === 200 || nothing ? [] : [`ok at ${response.status}`];
  }
  if (name === 'sendResults') {
    const entries = read.value as { key: string; error: WireError | null }[];
    const keys = (input as { results: { key: string }[] }).results.map(({ key }) => key);
    const bad = entries.flatMap(({ error }) => (error ? errorProblems(error, true) : []));
    if (entries.map(({ key }) => key).join() !== keys.join()) bad.push('other results');
    const accepted = entries.some(({ error }) => error === null);
    return accepted && response.status !== 201 ? [...bad, `accepted at ${response.status}`] : bad;
  }
  return response.status === successOf(name, input) ? [] : [`ok at ${response.status}`];
}

// ---------- the cases ----------

let cases = 0;
let exceptions = 0;
const statuses = new Set<number>();

/** Runs one case; an exception is counted and said, never its text alone. */
function run(what: string, problems: () => string[]): string[] {
  cases += 1;
  try {
    return problems().map((problem) => `${what}: ${problem}`);
  } catch (error) {
    exceptions += 1;
    return [`${what}: threw ${error}`];
  }
}

describe('a broken answer', () => {
  it.each(NAMES)('of %s', (name) => {
    const files = fixtureFiles(name).filter((file) => !file.name.startsWith('build'));
    const answers = files.map((file) => answerFixture<unknown, never>(file));
    const at = NAMES.indexOf(name);
    const { random, pick, body } = maker(41_1027 + at);
    const marked = name === 'listLeads' || name === 'sendResults';
    const bad: string[] = [];
    let good = 0;
    for (let i = 0; i < EACH; i += 1) {
      const answer = pick(answers);
      const text = new TextDecoder().decode(answer.response.body);
      const response: WireResponse = {
        // Every status there is, one after the other; and as often the one that fits the body.
        status: i % 2 === 0 ? 100 + (((at * EACH + i) / 2) % 500) : answer.response.status,
        headers: random() < 0.3 ? pick(HEADERS) : answer.response.headers,
        body: body(text, marked ? pick([EMAIL, ...PHONES]) : null),
      };
      statuses.add(response.status);
      const given = { ...answer, response };
      bad.push(
        ...run(`${name} ${i}, ${response.status}`, () => {
          const problems = problemsOf(name, operations[name], given);
          if (operations[name].parse(answer.ctx, answer.input, response).ok) good += 1;
          return problems;
        }),
      );
    }
    expect(bad).toEqual([]);
    // Not only refusals: some of the broken answers are still answers.
    expect(good).toBeGreaterThan(0);
  });

  it('of leadHook', () => {
    const hook = wire.leadHook as WireLeadHook;
    const { below, pick, random, body } = maker(41_1099);
    const told = JSON.stringify({
      type: 'LEAD_ACTION',
      leadGenFormResponse: 'urn:li:leadGenFormResponse:aaaabbbb-0000-cccc-1111-dddd2222eeee-5',
      leadGenForm: 'urn:li:versionedLeadGenForm:(urn:li:leadGenForm:6755260984438374400, 1)',
      owner: { sponsoredAccount: 'urn:li:sponsoredAccount:510000001' },
      leadAction: 'CREATED',
      occurredAt: 1797760800000,
    });
    const bad: string[] = [];
    let good = 0;
    for (let i = 0; i < OF_THE_HOOK; i += 1) {
      const bytes = body(told, pick([EMAIL, ...PHONES]));
      const signature = pick<unknown>([null, 7, '', 'x', '0'.repeat(64), Array(64).fill('0')]);
      const headers = { [pick(['x-li-signature', 'X-LI-Signature', 'other'])]: signature };
      bad.push(
        ...run(`leadHook ${i}`, () => {
          const secret = random() < 0.1 ? '' : `secret ${below(9)}`;
          const verified = hook.verify(headers as Record<string, string>, bytes, secret);
          const read = hook.read(bytes);
          if (read !== null) good += 1;
          const whole = (read ?? []).every(
            ({ routeKind, routeId, leadIds }) =>
              routeKind === 'account' &&
              /^[0-9]{1,30}$/.test(routeId) &&
              leadIds.every((id) => /^[A-Za-z0-9-]{1,100}$/.test(id)),
          );
          return [
            ...(verified === false ? [] : ['a wrong signature was accepted']),
            ...(whole ? [] : ['an entry of another form']),
            ...(PERSONAL.test(JSON.stringify(read)) ? ['personal data'] : []),
          ];
        }),
      );
    }
    expect(bad).toEqual([]);
    expect(good).toBeGreaterThan(0);
  });

  it('never makes parse throw, over all cases and every status', () => {
    console.log(`Exceptions of parse: ${exceptions} of ${cases}`);
    expect([exceptions, cases]).toEqual([0, CASES + EACH * EXTRAS.length]);
    for (let status = 100; status < 600; status += 1) expect(statuses).toContain(status);
  });
});

describe('the check', () => {
  const given = answerFixture<unknown, never>(fixtureFile('createAd', 'answer'));
  const lead = answerFixture<unknown, never>(fixtureFile('listLeads', 'error'));
  const error: WireError = {
    ...{ class: 'invalid', code: '1', message: 'No', field: null },
    ...{ retryAfterMs: null, outcome: 'not_applied' },
  };
  const toy = (answer: unknown): Operation => ({
    effect: 'change',
    build: () => {
      throw new Error('not asked');
    },
    parse: () => answer as never,
  });

  it('finds an exception, a success at a wrong status, and an error over the limits', () => {
    const at = (status: number) => ({ ...given, response: { ...given.response, status } });
    const ok = toy({ ok: true, value: { id: '1' } });
    expect(problemsOf('createAd', ok, at(201))).toEqual([]);
    for (const status of [200, 204, 302, 400, 500]) {
      expect(problemsOf('createAd', ok, at(status))).toEqual([`ok at ${status}`]);
    }
    const broken = { ...ok, parse: () => JSON.parse('{') };
    expect(() => problemsOf('createAd', broken, given)).toThrow();
    for (const wrong of [
      ...[{ code: '' }, { code: 'x'.repeat(101) }, { message: '' }, { message: 'x'.repeat(1_001) }],
      ...[{ message: 'a\nb' }, { code: 'a\u0085' }, { field: '' }, { outcome: 'maybe' }],
      ...[{ retryAfterMs: Number.NaN }, { retryAfterMs: -1 }],
    ]) {
      const failed = toy({ ok: false, error: { ...error, ...wrong } });
      expect(problemsOf('createAd', failed, given), JSON.stringify(wrong)).toHaveLength(1);
    }
    for (const marker of [EMAIL, ...PHONES]) {
      for (const member of ['code', 'message', 'field']) {
        const failed = toy({ ok: false, error: { ...error, [member]: `a ${marker}` } });
        expect(problemsOf('listLeads', failed, lead)).toEqual(['personal data']);
      }
    }
  });
});
