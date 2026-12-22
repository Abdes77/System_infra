// Broken answers of Meta, the same ones for the same seed. Every step uses them to prove that its
// `parse` never throws: `brokenAnswers(seed, 5_000, [a good body, ...])`.
import type { WireResponse } from '../src/wire.ts';

/** No real credential; long enough to look like one. */
export const FAKE_TOKEN = `EAA${'Bx7Qz'.repeat(12)}`;

/** A small seeded generator (mulberry32): whole numbers from 0 up to `below`. */
export function seeded(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** Each stands for itself in the JSON text, so also what no JavaScript value can say. */
const ODD_JSON = [
  ...['null', 'true', 'false', '0', '-1', '-0', '1.5', '1e400', '1e20', '12345678901234567'],
  ...['""', '"0"', '"true"', '"\\u0000\\u001b[31m"', '"\\ud800"', '[]', '{}', '[null]', '[[[]]]'],
  ...['{"__proto__":{"id":"1"}}', '{"data":"x"}', '{"data":{"data":[]}}', '"{\\"broken\\":"'],
  ...['"2026-02-30T99:99:99+0000"', '"NaN"', '"12,34"', `"${'9'.repeat(400)}"`],
  JSON.stringify(`Bad token ${FAKE_TOKEN}`),
  JSON.stringify(`${'long text '.repeat(150)}${FAKE_TOKEN}`),
];
const STATUSES = [200, 200, 200, 200, 201, 204, 302, 400, 400, 403, 404, 429, 500, 503, 0, NaN];
const CODES = ['1', '2', '4', '17', '100', '190', '368', '803', '-1', '99999', '"190"', '1487901'];
const USAGE = 'x-business-use-case-usage';
const USAGES = [
  ...['', '{', 'null', '[]', '{"1":null}', '{"1":[null]}', '{"1":{"a":1}}'],
  ...['{"1":[{"estimated_time_to_regain_access":"soon"}]}'],
  ...['{"1":[{"estimated_time_to_regain_access":-5}]}'],
  ...['{"1":[{"estimated_time_to_regain_access":1e300}]}'],
  ...['{"1":[{"estimated_time_to_regain_access":9007199254740991}]}'],
  ...['{"1":[{"estimated_time_to_regain_access":3}]}'],
];

type Pick = (below: number) => number;
const one = <T>(pick: Pick, list: readonly T[]): T => list[pick(list.length)] as T;

/** Writes `value` with one of its parts, chosen by chance, left out or put wrong. */
function withFault(pick: Pick, value: unknown): string {
  let parts = 0;
  const count = (v: unknown): void => {
    parts += 1;
    if (typeof v === 'object' && v !== null) for (const inner of Object.values(v)) count(inner);
  };
  count(value);
  let left = pick(parts);
  const gone = pick(4) === 0;
  const write = (v: unknown): string | null => {
    if (left-- === 0) return gone ? null : one(pick, ODD_JSON);
    if (typeof v !== 'object' || v === null) return JSON.stringify(v) ?? 'null';
    if (Array.isArray(v)) return `[${v.map(write).filter((t) => t !== null)}]`;
    const members = Object.entries(v).flatMap(([name, inner]) => {
      const text = write(inner);
      return text === null ? [] : [`${JSON.stringify(name)}:${text}`];
    });
    return `{${members}}`;
  };
  return write(value) ?? '';
}

function errorText(pick: Pick): string {
  const members = [
    `"code":${pick(3) === 0 ? one(pick, ODD_JSON) : one(pick, CODES)}`,
    `"message":${one(pick, ODD_JSON)}`,
    `"error_subcode":${pick(2) === 0 ? one(pick, ODD_JSON) : one(pick, CODES)}`,
    `"error_data":${pick(2) === 0 ? one(pick, ODD_JSON) : `{"blame_field_specs":${one(pick, ODD_JSON)}}`}`,
    `"is_transient":${one(pick, ODD_JSON)}`,
  ].filter(() => pick(4) > 0);
  return `{"error":${pick(6) === 0 ? one(pick, ODD_JSON) : `{${members}}`}}`;
}

/** @param samples good bodies of the operation; faults are made in them. */
export function brokenAnswers(
  seed: number,
  count: number,
  samples: readonly unknown[] = [{ id: '1', success: true, data: [{ id: '2' }] }],
): WireResponse[] {
  const pick = seeded(seed);
  const encoder = new TextEncoder();
  return Array.from({ length: count }, () => {
    const sample = one(pick, samples);
    const whole = encoder.encode(JSON.stringify(sample));
    const makers: (() => Uint8Array)[] = [
      () => new Uint8Array(),
      () => whole.slice(0, pick(whole.length)),
      () => Uint8Array.from({ length: pick(200) }, () => pick(256)),
      () => {
        const bytes = whole.slice();
        for (let n = 1 + pick(3); n > 0; n -= 1) bytes[pick(bytes.length)] = pick(256);
        return bytes;
      },
      () => encoder.encode(one(pick, ODD_JSON)),
      () => encoder.encode(`<html><body>${FAKE_TOKEN}</body></html>`),
      () => encoder.encode('['.repeat(1 + pick(3_000))),
      () => encoder.encode(withFault(pick, sample)),
      () => encoder.encode(withFault(pick, sample)),
      () => encoder.encode(withFault(pick, sample)),
      () => encoder.encode(errorText(pick)),
      () => encoder.encode(errorText(pick)),
      () => encoder.encode(errorText(pick)),
    ];
    const headers: Record<string, string> = pick(3) === 0 ? { [USAGE]: one(pick, USAGES) } : {};
    return { status: one(pick, STATUSES), headers, body: one(pick, makers)() };
  });
}
