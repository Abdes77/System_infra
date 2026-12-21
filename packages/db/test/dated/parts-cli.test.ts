// T11AS02a: the command line of `pnpm db:parts` (tools/db/parts.mjs): `--target` and `--from`
// (a day YYYY-MM-DD in UTC, 1970 or later), one line per action and per database, and exit 1 with
// the reason on a bad command line. The run itself is `maintainDatedPartsOn` (./parts.test.ts and
// ../dated-parts.slow.test.ts).
import { describe, expect, it } from 'vitest';
import { formatActions, main, parsePartsArgs } from '../../../../tools/db/parts.mjs';

describe('pnpm db:parts', () => {
  it('reads --target and --from', () => {
    expect(parsePartsArgs([])).toEqual({ target: undefined, from: undefined });
    expect(parsePartsArgs(['--target', 'split', '--from', '2026-10-01'])).toEqual({
      target: 'split',
      from: new Date('2026-10-01T00:00:00Z'),
    });
  });

  it('refuses a day that does not exist, a day before 1970 and a stray argument', () => {
    expect(() => parsePartsArgs(['--from', '2026-02-30'])).toThrow('is not a day YYYY-MM-DD');
    expect(() => parsePartsArgs(['--from', '2026-1-1'])).toThrow('is not a day YYYY-MM-DD');
    expect(() => parsePartsArgs(['--from', '1969-12-31'])).toThrow('1970-01-01 or later');
    expect(() => parsePartsArgs(['now'])).toThrow('unexpected argument "now"');
  });

  it('prints one line per action, or that there was nothing to do', () => {
    expect(formatActions('main', [])).toEqual(['database main: nothing to do']);
    expect(
      formatActions('b', [
        { action: 'created', part: 'tenant_time.outbox_v2_d20261208', detail: 'x' },
        { action: 'skipped', part: null, detail: 'another run is going on' },
      ]),
    ).toEqual([
      'database b: created tenant_time.outbox_v2_d20261208 (x)',
      'database b: skipped (another run is going on)',
    ]);
  });

  it('ends with 1 and the reason on a bad command line, before any connection', async () => {
    const err: string[] = [];
    const out: string[] = [];
    const code = await main(['--from', '2026-02-30'], {
      out: (l: string) => out.push(l),
      err: (l: string) => err.push(l),
    });
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['db:parts: --from "2026-02-30" is not a day YYYY-MM-DD']);
  });
});
