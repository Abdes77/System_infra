// Months and the uptime source of the service credits (T11CS01): no database. The Better Stack
// source runs against an injected `fetch`.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isMonthOver,
  monthDate,
  monthEnd,
  monthOf,
  monthStart,
  parseMonth,
  previousMonth,
  UptimeError,
  uptimeSource,
} from '../../src/credits/index.ts';

const TOKEN = 'bs-secret-token-123';

async function errorOf(fn: () => unknown): Promise<UptimeError> {
  try {
    await fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UptimeError);
    return error as UptimeError;
  }
  throw new Error('expected an UptimeError');
}

describe('calendar', () => {
  it('parses months', () => {
    expect(parseMonth('2024-02')).toBe('2024-02');
    expect(parseMonth('2024-12')).toBe('2024-12');
    for (const bad of ['2024-13', '2024-00', '2024-2', '24-02', '2024-02-01', ' 2024-02', 202402]) {
      expect(parseMonth(bad)).toBeNull();
    }
  });

  it('bounds a leap February in UTC', () => {
    expect(monthStart('2024-02').toISOString()).toBe('2024-02-01T00:00:00.000Z');
    expect(monthEnd('2024-02').toISOString()).toBe('2024-03-01T00:00:00.000Z');
    expect(monthEnd('2024-02').getTime() - monthStart('2024-02').getTime()).toBe(29 * 86_400_000);
    expect(monthDate('2024-02')).toBe('2024-02-01');
    expect(monthOf(new Date('2024-02-29T23:59:59.999Z'))).toBe('2024-02');
  });

  it('goes from December to January and back', () => {
    expect(monthEnd('2024-12').toISOString()).toBe('2025-01-01T00:00:00.000Z');
    expect(monthOf(monthEnd('2024-12'))).toBe('2025-01');
    expect(previousMonth('2025-01')).toBe('2024-12');
    expect(previousMonth('2024-03')).toBe('2024-02');
  });

  it('says a month is over from its end on', () => {
    const end = monthEnd('2024-02').getTime();
    expect(isMonthOver('2024-02', new Date(end - 1))).toBe(false);
    expect(isMonthOver('2024-02', new Date(end))).toBe(true);
  });
});

describe('file source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'uptime-'));
  const file = (name: string, text: string): string => {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  };

  it('reads a month that is present, and null for a missing one', async () => {
    const path = file('good.json', JSON.stringify({ '2024-02': 99.123456, '2024-03': 100 }));
    const source = uptimeSource({ UPTIME_SOURCE: `file:${path}`, BETTERSTACK_API_TOKEN: TOKEN });
    expect(source?.kind).toBe('file');
    expect(await source?.read('2024-02')).toEqual({
      availabilityPct: 99.1235,
      downtimeSeconds: null,
    });
    expect(await source?.read('2024-03')).toEqual({ availabilityPct: 100, downtimeSeconds: null });
    expect(await source?.read('2024-04')).toBeNull();
  });

  it('throws file_invalid for a bad file or a value of 101', async () => {
    for (const path of [
      join(dir, 'missing.json'),
      file('broken.json', '{ not json'),
      file('array.json', '[99.9]'),
      file('high.json', JSON.stringify({ '2024-02': 101 })),
      file('text.json', JSON.stringify({ '2024-02': '99.9' })),
    ]) {
      const source = uptimeSource({ UPTIME_SOURCE: `file:${path}` });
      expect((await errorOf(() => source?.read('2024-02'))).code).toBe('file_invalid');
    }
  });

  it('refuses a source that is not a file', async () => {
    expect((await errorOf(() => uptimeSource({ UPTIME_SOURCE: 'http://x' }))).code).toBe(
      'source_invalid',
    );
  });
});

describe('uptimeSource with Better Stack variables', () => {
  it('is null with neither, refuses one alone, and is Better Stack with both', async () => {
    expect(uptimeSource({})).toBeNull();
    expect(uptimeSource({ BETTERSTACK_API_TOKEN: '', BETTERSTACK_MONITOR_IDS: '' })).toBeNull();
    const one = await errorOf(() => uptimeSource({ BETTERSTACK_API_TOKEN: TOKEN }));
    expect(one.code).toBe('betterstack_incomplete');
    expect(one.message).not.toContain(TOKEN);
    expect((await errorOf(() => uptimeSource({ BETTERSTACK_MONITOR_IDS: '1' }))).code).toBe(
      'betterstack_incomplete',
    );
    expect(
      uptimeSource({ BETTERSTACK_API_TOKEN: TOKEN, BETTERSTACK_MONITOR_IDS: '1, 2' })?.kind,
    ).toBe('betterstack');
    expect(
      (
        await errorOf(() =>
          uptimeSource({ BETTERSTACK_API_TOKEN: TOKEN, BETTERSTACK_MONITOR_IDS: '1,../x' }),
        )
      ).code,
    ).toBe('source_invalid');
  });
});

describe('Better Stack source', () => {
  interface Call {
    url: string;
    headers: Record<string, string>;
  }
  function fakeFetch(answers: Record<string, { status: number; body: unknown }>) {
    const calls: Call[] = [];
    const fn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
      const id = /monitors\/([^/]+)\/sla/.exec(url)?.[1] ?? '';
      const answer = answers[id] ?? { status: 404, body: {} };
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    }) as typeof fetch;
    return { fn, calls };
  }
  const sla = (availability: unknown, total_downtime: unknown) => ({
    status: 200,
    body: { data: { id: 'x', type: 'monitor_sla', attributes: { availability, total_downtime } } },
  });

  it('asks each monitor for the month in UTC days and reads the lowest', async () => {
    const { fn, calls } = fakeFetch({ m1: sla(99.98, 520), m2: sla(99.81234567, 4800) });
    const source = uptimeSource(
      { BETTERSTACK_API_TOKEN: TOKEN, BETTERSTACK_MONITOR_IDS: ' m1 , m2 ' },
      { fetch: fn },
    );
    expect(await source?.read('2024-02')).toEqual({
      availabilityPct: 99.8123,
      downtimeSeconds: 4800,
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://uptime.betterstack.com/api/v2/monitors/m1/sla?from=2024-02-01&to=2024-02-29',
      'https://uptime.betterstack.com/api/v2/monitors/m2/sla?from=2024-02-01&to=2024-02-29',
    ]);
    for (const call of calls) expect(call.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('throws betterstack_failed on a 500 or a missing number, naming the monitor and status only', async () => {
    const leaky = { status: 500, body: { error: `boom ${TOKEN}`, token: TOKEN } };
    const { fn } = fakeFetch({ m1: sla(99.9, 0), m2: leaky });
    const source = uptimeSource(
      { BETTERSTACK_API_TOKEN: TOKEN, BETTERSTACK_MONITOR_IDS: 'm1,m2' },
      { fetch: fn },
    );
    const failed = await errorOf(() => source?.read('2024-12'));
    expect(failed.code).toBe('betterstack_failed');
    expect(failed.message).toContain('m2');
    expect(failed.message).toContain('500');
    expect(failed.message).not.toContain(TOKEN);
    expect(failed.message).not.toContain('boom');

    const missing = fakeFetch({ m1: sla(null, 0) });
    const noNumber = uptimeSource(
      { BETTERSTACK_API_TOKEN: TOKEN, BETTERSTACK_MONITOR_IDS: 'm1' },
      { fetch: missing.fn },
    );
    const error = await errorOf(() => noNumber?.read('2024-12'));
    expect(error.code).toBe('betterstack_failed');
    expect(error.message).not.toContain(TOKEN);
    expect(missing.calls[0]?.url).toContain('from=2024-12-01&to=2024-12-31');
  });

  it('keeps the token out of a network failure', async () => {
    const fn = (async () => {
      throw new Error(`connect failed with ${TOKEN}`);
    }) as typeof fetch;
    const source = uptimeSource(
      { BETTERSTACK_API_TOKEN: TOKEN, BETTERSTACK_MONITOR_IDS: 'm1' },
      { fetch: fn },
    );
    const error = await errorOf(() => source?.read('2024-12'));
    expect(error.code).toBe('betterstack_failed');
    expect(error.message).not.toContain(TOKEN);
  });
});
