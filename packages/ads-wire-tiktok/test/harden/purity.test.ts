// @vitest-environment node
// The wire is pure: no clock, no chance, no network, nothing kept from one call to the next. What
// one tenant's call leaves behind would show up in the next tenant's.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../../src/index.ts';
import { loadLeadHookFixtures } from '../support.ts';
import { CASES, freeze, type Member } from './common.ts';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const FILES = readdirSync(src)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => [name, codeOf(readFileSync(join(src, name), 'utf8'))] as const);

/** The code without its comments and without what stands in quotes. */
function codeOf(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''");
}

describe.each(FILES)('%s', (_name, code) => {
  it.each([
    ['the clock', /\bDate\.now\b|\bnew Date\(\s*\)|(?<!new )\bDate\(|\bperformance\b/],
    ['chance', /\bMath\.random\b|\bcrypto\b|\brandomBytes\b/],
    ['a connection', /\bfetch\b|\bXMLHttpRequest\b|\bWebSocket\b|\bsendBeacon\b/],
    ['the console or the machine', /\bconsole\b|\bprocess\b|\bglobalThis\b|\bwindow\b|\bBuffer\b/],
    [
      'a timer or a promise',
      /\bset(?:Timeout|Interval|Immediate)\b|\bawait\b|\basync\b|\bPromise\b/,
    ],
    ['state of the module', /^(?:export )?(?:let|var)\b/m],
    [
      'a pattern that remembers its place',
      /\.lastIndex\b|^(?:export )?const \w+ = \/.*\/\w*[gy]\w*;/m,
    ],
    [
      'the zone or language of the machine',
      /\.toLocale\w*\(|\.getTimezoneOffset|\.get(?:Hours|Date|Day|Month|FullYear)\(/,
    ],
  ])('knows nothing of %s', (_what, pattern) => {
    expect(code.match(pattern)?.[0]).toBeUndefined();
  });
});

/** Every call that the fixtures make, each as a function to be run again. */
function callsOf({ name, operation, builds, answers, errors }: Member): (() => unknown)[] {
  return [
    ...builds.map(
      ({ ctx, input }) =>
        () =>
          operation.build(ctx, input),
    ),
    ...[...answers, ...errors].map(({ ctx, input, response }) => () => {
      const before = response.body.slice();
      const answer = operation.parse(ctx, input, response);
      expect(response.body, `${name}: the bytes of the answer`).toEqual(before);
      return answer;
    }),
  ];
}

/** Empties everything that can be reached and changed, as a careless caller might. */
function spoil(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    spoil(entry);
    (value as Record<string, unknown>)[key] = 'spoilt';
  }
}

describe.each(CASES)('%s', (_name, one) => {
  it('gives the same twice, from inputs that nothing may write to', () => {
    // `common.ts` has frozen every context, input and response.
    for (const call of callsOf(one)) expect(call()).toStrictEqual(call());
  });

  it('gives the same after somebody spoilt what it gave before', () => {
    for (const call of callsOf(one)) {
      const whole = structuredClone(call());
      spoil(call());
      expect(call()).toStrictEqual(whole);
    }
  });
});

describe('the lead hook and the whole', () => {
  it('gives the same twice, and after somebody spoilt it', () => {
    const hook = wire.leadHook as NonNullable<typeof wire.leadHook>;
    for (const fixture of loadLeadHookFixtures()) {
      const { body } = freeze(fixture);
      const whole = structuredClone(hook.read(body));
      spoil(hook.read(body));
      expect(hook.read(body)).toStrictEqual(whole);
      if ('valid' in fixture) {
        const once = hook.verify(fixture.headers, body, fixture.secret);
        expect(hook.verify(fixture.headers, body, fixture.secret)).toBe(once);
      }
    }
  });

  it('gives the same in whatever order the operations are called', () => {
    const calls = CASES.flatMap(([, one]) => callsOf(one));
    const forward = calls.map((call) => call());
    const backward = [...calls].reverse().map((call) => call());
    expect(backward.reverse()).toStrictEqual(forward);
  });

  it('has notes and members of its own', () => {
    expect(Object.keys(WIRE_NOTES)).toHaveLength(28);
    expect(Object.keys({ ...wire.operations, ...wire.manager })).toHaveLength(27);
  });
});
