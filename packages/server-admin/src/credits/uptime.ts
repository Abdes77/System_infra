// Where a month's availability comes from (track T11C, docs/design/part-11.md section 2.25):
//   - UPTIME_SOURCE=file:<path>: a JSON file { "YYYY-MM": <percent> } (path relative to the
//     working directory); it wins when set.
//   - BETTERSTACK_API_TOKEN and BETTERSTACK_MONITOR_IDS: Better Stack's SLA of each listed
//     monitor; the month reads the lowest availability and the largest downtime.
//   - neither: null, and staff type the figure.
// No error message holds the token or a response body.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { monthEnd, monthStart, parseMonth } from './calendar.ts';

export interface UptimeReading {
  availabilityPct: number;
  downtimeSeconds: number | null;
}

export interface UptimeSource {
  kind: 'betterstack' | 'file';
  /** The month's availability, or null when the source has no figure for it. */
  read(month: string): Promise<UptimeReading | null>;
}

export class UptimeError extends Error {
  readonly code: string;
  constructor(code: string, message: string = code) {
    super(message);
    this.name = 'UptimeError';
    this.code = code;
  }
}

/** Better Stack's Uptime API (the host `incidents.betterstack.com` serves the same API). */
export const BETTERSTACK_API = 'https://uptime.betterstack.com/api/v2';

const MONITOR_ID = /^[A-Za-z0-9_-]+$/;

/** Rounded to four decimals, the scale of the `numeric(7,4)` column. */
const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;

function checkMonth(month: string): void {
  if (!parseMonth(month)) throw new RangeError(`not a month: ${String(month)}`);
}

function fileSource(path: string): UptimeSource {
  return {
    kind: 'file',
    async read(month) {
      checkMonth(month);
      let data: unknown;
      try {
        data = JSON.parse(await readFile(resolve(process.cwd(), path), 'utf8'));
      } catch {
        throw new UptimeError('file_invalid', `the uptime file ${path} cannot be read as JSON`);
      }
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new UptimeError('file_invalid', `the uptime file ${path} is not a JSON object`);
      }
      const value = (data as Record<string, unknown>)[month];
      if (value === undefined || value === null) return null;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
        throw new UptimeError(
          'file_invalid',
          `the uptime file ${path} holds no percentage from 0 to 100 for ${month}`,
        );
      }
      return { availabilityPct: round4(value), downtimeSeconds: null };
    },
  };
}

function betterStackSource(token: string, ids: string[], fetchFn: typeof fetch): UptimeSource {
  return {
    kind: 'betterstack',
    async read(month) {
      checkMonth(month);
      // The API takes days, read in UTC; `to` is the last day of the range, inclusive.
      const from = monthStart(month).toISOString().slice(0, 10);
      const to = new Date(monthEnd(month).getTime() - 1).toISOString().slice(0, 10);
      let lowest: number | null = null;
      let downtime: number | null = null;
      for (const id of ids) {
        const url = `${BETTERSTACK_API}/monitors/${encodeURIComponent(id)}/sla?from=${from}&to=${to}`;
        let response: Response;
        try {
          response = await fetchFn(url, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          });
        } catch {
          throw new UptimeError('betterstack_failed', `Better Stack monitor ${id}: no answer`);
        }
        if (!response.ok) {
          throw new UptimeError(
            'betterstack_failed',
            `Better Stack monitor ${id}: HTTP ${response.status}`,
          );
        }
        let attributes: Record<string, unknown> | undefined;
        try {
          const body = (await response.json()) as {
            data?: { attributes?: Record<string, unknown> };
          };
          attributes = body?.data?.attributes;
        } catch {
          attributes = undefined;
        }
        const availability = attributes?.availability;
        const total = attributes?.total_downtime;
        if (
          typeof availability !== 'number' ||
          !Number.isFinite(availability) ||
          typeof total !== 'number' ||
          !Number.isFinite(total)
        ) {
          throw new UptimeError(
            'betterstack_failed',
            `Better Stack monitor ${id}: HTTP ${response.status}, no availability figure`,
          );
        }
        lowest = lowest === null ? availability : Math.min(lowest, availability);
        downtime = downtime === null ? total : Math.max(downtime, total);
      }
      if (lowest === null) return null;
      return {
        availabilityPct: round4(Math.min(100, Math.max(0, lowest))),
        downtimeSeconds: downtime === null ? null : Math.round(downtime),
      };
    },
  };
}

/** The configured uptime source, or null when none is configured (staff type the figure). */
export function uptimeSource(
  env: Record<string, string | undefined> = process.env,
  deps: { fetch?: typeof fetch } = {},
): UptimeSource | null {
  const source = env.UPTIME_SOURCE?.trim();
  if (source) {
    if (!source.startsWith('file:') || source.length === 'file:'.length) {
      throw new UptimeError('source_invalid', 'UPTIME_SOURCE must be file:<path>');
    }
    return fileSource(source.slice('file:'.length));
  }
  const token = env.BETTERSTACK_API_TOKEN?.trim();
  const idList = env.BETTERSTACK_MONITOR_IDS?.trim();
  if (!token && !idList) return null;
  if (!token || !idList) {
    throw new UptimeError(
      'betterstack_incomplete',
      'BETTERSTACK_API_TOKEN and BETTERSTACK_MONITOR_IDS must be set together',
    );
  }
  const ids = idList.split(',').map((id) => id.trim());
  for (const id of ids) {
    if (!MONITOR_ID.test(id)) {
      throw new UptimeError(
        'source_invalid',
        'BETTERSTACK_MONITOR_IDS holds an id that is not letters, digits, _ or -',
      );
    }
  }
  return betterStackSource(token, ids, deps.fetch ?? globalThis.fetch);
}
