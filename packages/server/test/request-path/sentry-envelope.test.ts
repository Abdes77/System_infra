// TOBS01: the Sentry envelope carries parsed stack frames and the release, no raw stack.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envelopeOf } from '../../src/middleware/report.ts';

const DSN = 'https://k@sentry.test/1';
const EVAL = `    at ${'eval'} (${'eval'} at f (/app/src/e.ts:1:1), <anonymous>:3:4)`;

function eventOf(error: unknown): Record<string, any> {
  return JSON.parse(envelopeOf(error, 'req-1', DSN).split('\n')[2] as string);
}
function withStack(message: string, lines: string[], name = 'Error'): Error {
  const e = new Error(message);
  e.stack = [`${name}: ${message}`, ...lines].join('\n');
  return e;
}

afterEach(() => vi.unstubAllEnvs());

describe('TOBS01: Sentry envelope', () => {
  it('sends the frames of an inner and an outer function, the one that threw last', () => {
    function inner(): Error {
      return new Error('boom');
    }
    function outer(): Error {
      return inner();
    }
    const frames = eventOf(outer()).exception.values[0].stacktrace.frames;
    const names = frames.map((f: { function: string }) => f.function);
    expect(names.at(-1)).toBe('inner');
    expect(names.at(-2)).toBe('outer');
    for (const f of frames) {
      expect(typeof f.filename).toBe('string');
      expect(Number.isInteger(f.lineno)).toBe(true);
      expect(Number.isInteger(f.colno)).toBe(true);
      expect(typeof f.in_app).toBe('boolean');
    }
  });

  it('parses a hand-written stack', () => {
    const e = withStack('x', [
      '    at async Foo.bar [as baz] (/app/node_modules/pkg/i.js:5:6)',
      '    at new Thing (node:internal/modules/run:7:8)',
      '    at file:///app/src/x.ts?v=1#h:9:10',
      '    at /app/src/y.ts:11:12',
      EVAL,
      '    at weird',
    ]);
    const frames = eventOf(e).exception.values[0].stacktrace.frames;
    expect(frames.map((f: { filename: string }) => f.filename)).toEqual([
      '<anonymous>',
      '/app/src/y.ts',
      '/app/src/x.ts',
      'node:internal/modules/run',
      '/app/node_modules/pkg/i.js',
    ]);
    const byFile = Object.fromEntries(frames.map((f: any) => [f.filename, f]));
    expect(byFile['/app/node_modules/pkg/i.js']).toMatchObject({
      function: 'Foo.bar [as baz]',
      in_app: false,
      lineno: 5,
      colno: 6,
    });
    expect(byFile['node:internal/modules/run']).toMatchObject({
      function: 'new Thing',
      in_app: false,
    });
    expect(byFile['/app/src/x.ts']).toMatchObject({
      function: '<anonymous>',
      in_app: true,
      lineno: 9,
    });
    expect(byFile['/app/src/y.ts'].in_app).toBe(true);
  });

  it('never sends a message line or an unparsed line', () => {
    const e = withStack("SELECT * FROM t WHERE e = 'a@b.co'\n    at Alice (x.ts:1:2)", [
      '    at real (/app/r.ts:3:4)',
      '    at weird',
    ]);
    const text = JSON.stringify(eventOf(e));
    expect(text).not.toContain('a@b.co');
    expect(text).not.toContain('Alice');
    expect(text).not.toContain('weird');
    expect(text).toContain('/app/r.ts');
  });

  it('never sends a message line when the header does not start with the name', () => {
    // The name was changed after the stack was taken: the header is found by the message's
    // last line, which an earlier header line ('Error: SELECT') also holds.
    const message = 'SELECT\n    at Alice (x.ts:1:2)\nS';
    const e = new Error(message);
    e.name = 'Other';
    e.stack = ['Error: SELECT', '    at Alice (x.ts:1:2)', 'S', '    at real (/app/r.ts:3:4)'].join(
      '\n',
    );
    const ex = eventOf(e).exception.values[0];
    expect(JSON.stringify(ex)).not.toContain('Alice');
    expect(ex.stacktrace.frames).toEqual([
      { filename: '/app/r.ts', function: 'real', lineno: 3, colno: 4, in_app: true },
    ]);
  });

  it('builds the envelope of a 2 MB message in linear time', () => {
    const size = 2 * 1024 * 1024;
    for (const unit of ['a', 'a://', 'ab://x/', 'a://x?', '1://']) {
      const message = `${unit.repeat(Math.ceil(size / unit.length))}!`;
      const started = performance.now();
      eventOf(new Error(message));
      expect([unit, performance.now() - started < 2000]).toEqual([unit, true]);
    }
    expect(eventOf(new Error('x1https://h.test/p?q=Alice y')).exception.values[0].value).toBe(
      'x1https://h.test/p y',
    );
    expect(eventOf(new Error('1://h?keep and a?b')).exception.values[0].value).toBe(
      '1://h?keep and a?b',
    );
  });

  it('scrubs secrets, names and query values', () => {
    const e = withStack('a@b.co ' + 'ab'.repeat(32) + ' https://u:pw@h.test/x sk_live_abc123', [
      '    at user@x.co (/app/a@b.co.ts:1:2)',
    ]);
    const text = JSON.stringify(eventOf(e));
    for (const s of ['a@b.co', 'ab'.repeat(32), 'u:pw@', 'sk_live_abc123', 'user@x.co']) {
      expect(text).not.toContain(s);
    }
    const q = JSON.stringify(eventOf(new Error('fetch https://x.test/a?token=abc&q=Alice failed')));
    expect(q).not.toContain('abc&');
    expect(q).not.toContain('Alice');
    // The random event id may hold `abc`; the message itself must not.
    const value = JSON.parse(q).exception.values[0].value;
    expect(value).not.toContain('abc');
    expect(q).toContain('fetch https://x.test/a failed');
  });

  it('sets release from VERCEL_GIT_COMMIT_SHA only when not blank', () => {
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', ' abc123 ');
    expect(eventOf(new Error('x')).release).toBe('abc123');
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '  ');
    expect('release' in eventOf(new Error('x'))).toBe(false);
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    expect('release' in eventOf(new Error('x'))).toBe(false);
  });

  it('sends no server_name and no extra.stack', () => {
    const ev = eventOf(new Error('x'));
    expect('server_name' in ev).toBe(false);
    expect(ev.extra?.stack).toBeUndefined();
  });

  it('sends no stacktrace without a stack or for a thrown string', () => {
    expect(
      eventOf(Object.assign(new Error('x'), { stack: undefined })).exception.values[0],
    ).not.toHaveProperty('stacktrace');
    expect(eventOf('plain string').exception.values[0]).not.toHaveProperty('stacktrace');
    expect(eventOf('plain string').exception.values[0].value).toBe('plain string');
  });
});
