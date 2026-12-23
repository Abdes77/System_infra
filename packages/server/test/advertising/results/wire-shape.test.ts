import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ResultKind, ResultPlatform } from '../../../src/advertising/results/wire-shape.ts';

const root = join(import.meta.dirname, '../../../../..');
const spec = readFileSync(join(root, 'autobuild/specs/part-41/wire.ts.txt'), 'utf8');
const ours = readFileSync(
  join(root, 'packages/server/src/advertising/results/wire-shape.ts'),
  'utf8',
);

/** Every exported type of a file as text: the comment right above it, and all lines up to the next blank or export. */
function declarations(text: string): Map<string, string> {
  const lines = text.split('\n');
  const found = new Map<string, string>();
  lines.forEach((line, at) => {
    const name = /^export (?:type|interface) (\w+)/.exec(line)?.[1];
    if (name === undefined) return;
    let first = at;
    while (/^\s*(\/\*\*|\*|\/\/)/.test(lines[first - 1] ?? '')) first -= 1;
    let last = at;
    // The end stands in the first column: `}`, or the last line of a type, which ends with `;`.
    const isInterface = line.startsWith('export interface');
    while (isInterface ? lines[last] !== '}' : !/;(\s*\/\/.*)?$/.test(lines[last] ?? ';'))
      last += 1;
    found.set(name, lines.slice(first, last + 1).join('\n'));
  });
  return found;
}

const COPIED = [
  'AdsPlatform',
  'WireErrorClass',
  'WireError',
  'WireResult',
  'SendResultsInput',
  'SendResultsOutput',
];

describe('the words of the wire', () => {
  const theirs = declarations(spec);
  const mine = declarations(ours);

  it.each(COPIED)('%s is word for word that of the contract, with its comments', (name) => {
    expect(theirs.get(name)?.length).toBeGreaterThan(20);
    expect(mine.get(name)).toBe(theirs.get(name));
  });

  it('reads whole declarations', () => {
    expect(theirs.get('AdsPlatform')).toContain("'amazon';");
    expect(theirs.get('WireErrorClass')).toMatch(/\| 'auth' \/\/ .*[\s\S]*\| 'unknown';$/);
    expect(theirs.get('WireResult')).toMatch(/consent: 'granted' \| 'unknown';\n\}$/);
    expect(theirs.get('SendResultsOutput')).toMatch(/^\/\*\* One entry per input result/);
  });

  it('adds only the platform and the kind of a result', () => {
    expect([...mine.keys()].sort()).toEqual([...COPIED, 'ResultKind', 'ResultPlatform'].sort());
    expectTypeOf<ResultPlatform>().toEqualTypeOf<
      'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin'
    >();
    expectTypeOf<ResultKind>().toEqualTypeOf<'qualified' | 'won'>();
    expect(mine.get('ResultPlatform')).toContain("Exclude<AdsPlatform, 'amazon'>;");
    expect(mine.get('ResultKind')).toContain("= 'qualified' | 'won';");
  });
});
