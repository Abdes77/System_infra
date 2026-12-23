// `hostFor` (TS6BS06, docs/design/part-30.md 2.10 stage 2): which hosts have an adapter in this
// build, and how the one without is refused. What each adapter does is in its own files.
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { HOST_NOT_BUILT, HostError, hostFor } from '../../src/hosts/index.ts';

describe('hostFor', () => {
  it('answers the adapter of "local" and of "postgres"', () => {
    for (const kind of ['local', 'postgres'] as const) {
      const adapter = hostFor(kind);
      expect(adapter.host).toBe(kind);
      expect(typeof adapter.create).toBe('function');
      expect(typeof adapter.remove).toBe('function');
    }
  });

  it('refuses "neon" with the fixed sentence, without a word of the options', () => {
    const password = 'never-print-this';
    let error: unknown;
    try {
      hostFor('neon', {
        env: { NEON_API_KEY: password },
        ownerUrl: `postgres://owner:${password}@db.example.com/x`,
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(HostError);
    const refused = error as HostError;
    expect(refused.code).toBe('config');
    expect(HOST_NOT_BUILT).toBe(
      'the host "neon" is not part of this build yet; make the database at Neon by hand and use the host "postgres"',
    );
    expect(refused.message).toBe(HOST_NOT_BUILT);
    expect(refused.cause).toBeUndefined();
    expect(inspect(refused)).not.toContain(password);
  });
});
