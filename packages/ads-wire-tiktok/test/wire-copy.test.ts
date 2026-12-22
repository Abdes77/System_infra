// @vitest-environment node
// `src/wire.ts` is the contract copy of the track: byte for byte the file every wire package
// copies (autobuild/CHAIN_E.md difference 9).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT = join(pkgRoot, '..', '..', 'autobuild', 'specs', 'part-41', 'wire.ts.txt');
const SHA256 = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';

describe('src/wire.ts', () => {
  const copy = readFileSync(join(pkgRoot, 'src', 'wire.ts'));

  it('equals the contract file byte for byte', () => {
    expect(copy.equals(readFileSync(CONTRACT))).toBe(true);
  });

  it('has the hash of the contract', () => {
    expect(createHash('sha256').update(copy).digest('hex')).toBe(SHA256);
  });
});
