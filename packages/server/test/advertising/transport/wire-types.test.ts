// `wire-types.ts` is the wire contract itself (Q41.1101): one re-export of the server's copy, and that copy
// is the contract file, byte for byte. Nothing can be declared, left out or changed on the way.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CONTRACT = 'autobuild/specs/part-41/wire.ts.txt';
const COPY = 'packages/server/src/advertising/wire.ts';
const DOOR = 'packages/server/src/advertising/transport/wire-types.ts';

describe('wire-types.ts', () => {
  it('is one comment and the re-export of wire.ts, with one final newline', () => {
    expect(readFileSync(DOOR, 'utf8')).toBe(
      [
        '// The common types of the wire contract: `../wire.ts`, the one copy the door and the core share (Q41.1101).',
        "export type * from '../wire.ts';",
        '',
      ].join('\n'),
    );
  });

  it('so it is the contract file, all of it', () => {
    expect(readFileSync(COPY).equals(readFileSync(CONTRACT))).toBe(true);
  });
});
