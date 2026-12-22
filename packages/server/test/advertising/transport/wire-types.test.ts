// `wire-types.ts` is the common types of the wire contract (autobuild/CHAIN_E.md, difference 9):
// lines 1 to 86 of the contract file, up to the end of `Paged<T>`, byte for byte.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CONTRACT = 'autobuild/specs/part-41/wire.ts.txt';
const COPY = 'packages/server/src/advertising/transport/wire-types.ts';

describe('wire-types.ts', () => {
  it('is lines 1 to 86 of the contract file, byte for byte, with one final newline', () => {
    const lines = readFileSync(CONTRACT).toString('latin1').split('\n');
    const head = Buffer.from(`${lines.slice(0, 86).join('\n')}\n`, 'latin1');
    expect(lines[82]).toBe('export interface Paged<T> {');
    expect(lines[85]).toBe('}');
    expect(readFileSync(COPY).equals(head)).toBe(true);
  });
});
