// @vitest-environment node
// The contract file is the repository's copy, byte for byte (autobuild/CHAIN_E.md difference 9).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const wire = readFileSync(join(pkgRoot, 'src/wire.ts'));
const SHA256 = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';

describe('src/wire.ts', () => {
  it('equals autobuild/specs/part-41/wire.ts.txt byte for byte', () => {
    const copy = readFileSync(join(pkgRoot, '../../autobuild/specs/part-41/wire.ts.txt'));
    expect(wire.equals(copy)).toBe(true);
  });

  it('has the SHA-256 of the contract', () => {
    expect(createHash('sha256').update(wire).digest('hex')).toBe(SHA256);
  });
});
