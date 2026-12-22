// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  classOf,
  ERROR_CLASSES,
  errorOf,
  missing,
  statusError,
  unreadable,
} from '../src/errors.ts';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const research = readFileSync(join(repo, 'docs/research/advertising-wire-tiktok.md'), 'utf8');
const section = research.split('\n## Error codes\n')[1]?.split('\n## ')[0] ?? '';
/** Code and class of every row of the research document's table, without 0 (successful). */
const ROWS = [...section.matchAll(/^\| (\d+) \|.*?\| `(\w+)` \|/gm)].map((m) => [
  m[1] as string,
  m[2] as string,
]);

describe('the error table', () => {
  it('has the codes of the research table and no other', () => {
    expect(section.match(/^\| \d+ \|/gm)).toHaveLength(ROWS.length + 1);
    expect(ROWS).toHaveLength(70);
    expect(Object.keys(ERROR_CLASSES).sort()).toEqual(ROWS.map(([code]) => code).sort());
  });

  it.each(ROWS)('%s is %s', (code, cls) => {
    const maybe = cls === 'transient' || cls === 'unknown' || code === '40050';
    expect(errorOf(code, 'A message')).toEqual({
      class: cls,
      code,
      message: 'A message',
      retryAfterMs: cls === 'rate' ? 300_000 : null,
      field: null,
      outcome: maybe ? 'unknown' : 'not_applied',
    });
  });

  it('has the three corrections of the design and the repeated request', () => {
    expect(classOf('40016')).toBe('rate');
    expect(errorOf('40016', '').retryAfterMs).toBe(300_000);
    expect(classOf('40042')).toBe('unknown');
    expect(classOf('40044')).toBe('unknown');
    expect(errorOf('40050', '')).toMatchObject({ class: 'conflict', outcome: 'unknown' });
    expect(errorOf('40202', '')).toMatchObject({ class: 'conflict', outcome: 'not_applied' });
    expect(errorOf('20001', '')).toMatchObject({ class: 'unknown', outcome: 'unknown' });
  });

  it('takes every other 5xxxx for TikTok\u2019s fault and every other code for unknown', () => {
    for (const code of ['51003', '50001', '59999']) expect(classOf(code)).toBe('transient');
    const others = ['5', '500', '500000', '40999', '60002', '-1', '1', '', 'constructor'];
    for (const code of others) {
      expect(errorOf(code, '')).toMatchObject({ class: 'unknown', outcome: 'unknown' });
    }
  });
});

describe('the texts of an error', () => {
  it('cuts the message at 1,000 characters and the code at 100', () => {
    const error = errorOf('9'.repeat(200), 'x'.repeat(2_000));
    expect(error.message).toBe('x'.repeat(1_000));
    expect(error.code).toBe('9'.repeat(100));
    expect(errorOf('1', 'x'.repeat(1_000)).message).toHaveLength(1_000);
  });

  it('drops control characters before it cuts', () => {
    expect(errorOf('4\n0', 'a\u0000b\r\nc\td\u007fe\u0085f\u001bg')).toMatchObject({
      code: '40',
      message: 'abcdefg',
    });
    expect(errorOf('1', '\n'.repeat(500) + 'x'.repeat(1_000)).message).toBe('x'.repeat(1_000));
  });

  it('never cuts inside a character', () => {
    expect(errorOf('1', `${'x'.repeat(999)}\u{1F600}`).message).toBe('x'.repeat(999));
    expect(errorOf('1', `${'x'.repeat(998)}\u{1F600}`).message).toBe(`${'x'.repeat(998)}\u{1F600}`);
  });

  it('names the field only when the operation does', () => {
    expect(errorOf('40002', 'budget: too low').field).toBeNull();
    expect(errorOf('40002', 'too low', 'budget').field).toBe('budget');
  });
});

describe('errors without a code', () => {
  it('go by the HTTP status', () => {
    expect(statusError(401)).toMatchObject({
      class: 'auth',
      code: 'http_401',
      outcome: 'not_applied',
    });
    for (const status of [500, 502, 503, 504, 599]) {
      expect(statusError(status)).toMatchObject({
        class: 'transient',
        code: `http_${status}`,
        retryAfterMs: null,
        outcome: 'unknown',
      });
    }
    for (const status of [0, 200, 302, 400, 403, 404, 429, 600]) {
      expect(statusError(status)).toMatchObject({ class: 'unknown', outcome: 'unknown' });
    }
  });

  it('of an answer that lacks a field or cannot be read are unknown', () => {
    expect(missing('campaign_id')).toEqual({
      class: 'unknown',
      code: 'answer_incomplete',
      message: 'The answer of TikTok lacks campaign_id',
      retryAfterMs: null,
      field: 'campaign_id',
      outcome: 'unknown',
    });
    expect(unreadable()).toMatchObject({
      class: 'unknown',
      code: 'answer_unreadable',
      field: null,
      outcome: 'unknown',
    });
  });
});
