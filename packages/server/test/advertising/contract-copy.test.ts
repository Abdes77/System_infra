// @vitest-environment node
// Q41.1101: `advertising/wire.ts` is the shared contract of part 41, byte for byte, like the copy of
// every wire package. `transport/wire-types.ts` holds no copy: it hands that one on.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const root = new URL('../../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const contract = read('autobuild/specs/part-41/wire.ts.txt');

/** The server's copy and the copy of every wire package there is. */
const copies = [
  'packages/server/src/advertising/wire.ts',
  ...readdirSync(new URL('packages/', root))
    .filter((name) => name.startsWith('ads-wire-'))
    .map((name) => `packages/${name}/src/wire.ts`)
    .filter((path) => existsSync(new URL(path, root))),
];

const isContract = (bytes: Buffer): boolean =>
  createHash('sha256').update(bytes).digest('hex') === SUM && bytes.equals(contract);

describe('the contract copy', () => {
  it('has the contract file under the known sum', () => {
    expect(isContract(contract)).toBe(true);
  });

  it('is byte for byte the contract in the server and in every wire package', () => {
    expect(copies.length).toBeGreaterThan(2);
    expect(copies.filter((path) => !isContract(read(path)))).toEqual([]);
  });

  it('is what the door has too: `wire-types.ts` declares nothing of its own', () => {
    const text = read('packages/server/src/advertising/transport/wire-types.ts').toString('utf8');
    const code = text.split('\n').filter((line) => line !== '' && !line.startsWith('//'));
    expect(code).toEqual(["export type * from '../wire.ts';"]);
  });

  it('fails for a copy with one other byte', () => {
    const planted = Buffer.from(contract);
    planted[planted.length - 2] = (planted[planted.length - 2] as number) ^ 1;
    expect(planted.length).toBe(contract.length);
    expect(isContract(planted)).toBe(false);
  });
});
