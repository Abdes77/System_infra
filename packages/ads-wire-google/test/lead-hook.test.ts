// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leadHook } from '../src/lead-hook.ts';
import { leadHookFixtures } from './fixtures.ts';

type Json = Record<string, unknown>;

const KEY = 'example-form-key-0001';
const WRONG = 'example-wrong-key-0002';
const MOST_BYTES = 262_144;

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const verify = (body: string | Uint8Array, secret = KEY): boolean =>
  leadHook.verify({}, typeof body === 'string' ? bytes(body) : body, secret);
const read = (body: string | Uint8Array) =>
  leadHook.read(typeof body === 'string' ? bytes(body) : body);
const route = (routeId: string, leadId: string) => [
  { routeKind: 'form', routeId, leadIds: [leadId] },
];

const NOTIFICATION: Json = {
  lead_id: 'ExampleLeadId0001',
  user_column_data: [{ column_id: 'FULL_NAME', string_value: 'Jane Doe' }],
  form_id: 666,
  google_key: KEY,
  is_test: false,
};
const OURS = route('666', 'ExampleLeadId0001');
const notification = (more: Json = {}): string => JSON.stringify({ ...NOTIFICATION, ...more });
/** A notification with the member written as it stands here. */
const written = (members: string): string => `{"lead_id":"ExampleLeadId0001",${members}}`;

describe('the notification, the fixtures', () => {
  const fixtures = leadHookFixtures();

  it('are there', () => {
    expect(fixtures.length).toBeGreaterThan(8);
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    expect(leadHook.verify({}, f.body, f.key)).toBe(f.verify);
    expect(leadHook.read(f.body)).toEqual(f.leads);
  });
});

describe('verify', () => {
  it('takes the right key, whatever the headers say', () => {
    expect(verify(notification())).toBe(true);
    expect(leadHook.verify({ google_key: WRONG }, bytes(notification()), KEY)).toBe(true);
    expect(leadHook.verify({ google_key: KEY }, bytes(notification()), WRONG)).toBe(false);
  });

  it.each([
    ['one character more', `${KEY}x`],
    ['one less', KEY.slice(0, -1)],
    ['the first another', `f${KEY.slice(1)}`],
    ['the last another', `${KEY.slice(0, -1)}2`],
    ['upper case', KEY.toUpperCase()],
    ['a space before', ` ${KEY}`],
    ['a line end after', `${KEY}\n`],
    ['a zero byte after', `${KEY}\0`],
    ['nothing', ''],
  ])('refuses a key with %s', (_what, key) => {
    expect(verify(notification({ google_key: key }))).toBe(false);
    expect(verify(notification(), key)).toBe(false);
  });

  it.each([
    ['a number', 1, '1'],
    ['true', true, 'true'],
    ['null', null, 'null'],
    ['a list with the key', [KEY], KEY],
    ['an object with the key', { google_key: KEY }, KEY],
    ['an object', {}, '[object Object]'],
  ])('refuses %s as key', (_what, key, secret) => {
    expect(verify(notification({ google_key: key }), secret)).toBe(false);
  });

  it('refuses everything without a secret', () => {
    for (const secret of ['', undefined, null, {}] as string[]) {
      for (const key of [KEY, '', null, undefined, 'undefined', {}]) {
        expect(leadHook.verify({}, bytes(notification({ google_key: key })), secret)).toBe(false);
      }
    }
  });

  it('compares the characters, not how they are written', () => {
    expect(verify(written('"google_key":"\\u0065xample-form-key-0001"'))).toBe(true);
    expect(verify(written('"google\\u005fkey":"example-form-key-0001"'))).toBe(true);
    expect(verify(notification({ google_key: 'cl\u00e9' }), 'cl\u00e9')).toBe(true);
    // The same letter in two code points is another key.
    expect(verify(notification({ google_key: 'cle\u0301' }), 'cl\u00e9')).toBe(false);
  });

  it('does not take half a character pair for another one', () => {
    // In UTF-8 all of these would be the same three bytes.
    for (const secret of ['key\ufffd', 'key\ud800', 'key\udfff']) {
      expect(verify(written('"google_key":"key\\ud800"'), secret)).toBe(false);
    }
    expect(verify(notification({ google_key: 'key\ufffd' }), 'key\ufffd')).toBe(true);
    // The same the other way round: a whole key sent, half a pair in ours.
    expect(verify(notification({ google_key: 'key\ufffd' }), 'key\ud800')).toBe(false);
  });

  it('refuses bytes that are not UTF-8', () => {
    const broken = bytes(notification());
    broken[broken.indexOf(0x4a)] = 0xff;
    expect(verify(broken)).toBe(false);
    expect(read(broken)).toBeNull();
  });
});

describe('the comparison of the hashes', () => {
  afterEach(() => {
    vi.doUnmock('@noble/hashes/sha2.js');
    vi.resetModules();
  });

  it('reads all 32 bytes of both, wherever the first difference is', async () => {
    const hashed: { text: string; reads: number[] }[] = [];
    let differsAt = -1;
    // Two hashes that differ in one byte cannot be found, so the hash itself is stood in for.
    vi.resetModules();
    vi.doMock('@noble/hashes/sha2.js', () => ({
      sha256(input: Uint8Array) {
        const entry = { text: new TextDecoder().decode(input), reads: [] as number[] };
        hashed.push(entry);
        const hash = new Uint8Array(32).fill(7);
        if (entry.text === WRONG && differsAt >= 0) hash[differsAt] = 6;
        return new Proxy(hash, {
          get(target, name) {
            if (/^\d+$/.test(String(name))) entry.reads.push(Number(name));
            return Reflect.get(target, name, target);
          },
        });
      },
    }));
    const { leadHook: hook } = await import('../src/lead-hook.ts');
    const all = Array.from({ length: 32 }, (_, i) => i);
    for (differsAt of [-1, ...all]) {
      hashed.length = 0;
      expect(hook.verify({}, bytes(notification({ google_key: WRONG })), KEY)).toBe(differsAt < 0);
      expect(hashed.map(({ text }) => text).sort()).toEqual([KEY, WRONG].sort());
      for (const { reads } of hashed) expect(reads).toEqual(all);
    }
  });
});

describe('what a visitor typed', () => {
  it.each([
    '"form_id": 5',
    `"google_key": "${WRONG}"`,
    '","form_id":5,"x":"',
    `"},"google_key":"${WRONG}","form_id":5,"lead_id":"x`,
    '\\","form_id":5,"lead_id":"x',
    '\\',
    '{"form_id":5}',
    '9007199254740993',
    '\u2028"form_id":5',
  ])('changes nothing: %j', (typed) => {
    const member = { user_column_data: [{ column_id: typed, string_value: typed }] };
    for (const body of [
      notification(member),
      JSON.stringify({ ...member, ...NOTIFICATION, ...member }),
      JSON.stringify({ ...NOTIFICATION, user_column_data: undefined, z: typed }),
      JSON.stringify({ [typed]: typed, ...NOTIFICATION }),
    ]) {
      expect(verify(body)).toBe(true);
      expect(verify(body, WRONG)).toBe(false);
      expect(read(body)).toEqual(OURS);
    }
  });

  it('is no notification when only a nested object has the members', () => {
    const body = JSON.stringify({ data: NOTIFICATION, list: [NOTIFICATION] });
    expect(verify(body)).toBe(false);
    expect(read(body)).toBeNull();
    const proto = `{"__proto__":${notification()}}`;
    expect(verify(proto)).toBe(false);
    expect(read(proto)).toBeNull();
  });
});

describe('a member given twice', () => {
  it('counts as JSON.parse counts it: the last', () => {
    const twice = written(
      `"google_key":"${WRONG}","form_id":5,"google_key":"${KEY}","form_id":666`,
    );
    expect(verify(twice)).toBe(true);
    expect(verify(twice, WRONG)).toBe(false);
    expect(read(twice)).toEqual(OURS);
    const escaped = written(`"form_id":5,"form\\u005fid":666,"lead_id":"x"`);
    expect(read(escaped)).toEqual(route('666', 'x'));
  });

  it('also when the last is broken', () => {
    expect(verify(written(`"google_key":"${KEY}","google_key":null`))).toBe(false);
    expect(read(written('"form_id":666,"form_id":null'))).toBeNull();
    expect(read(written('"form_id":666,"lead_id":7'))).toBeNull();
  });
});

describe('form_id and lead_id', () => {
  it.each([
    ['1', '1'],
    ['9007199254740993', '9007199254740993'],
    ['9223372036854775807', '9223372036854775807'],
    ['"9223372036854775807"', '9223372036854775807'],
    [' 666 ', '666'],
  ])('reads %s as it is written', (raw, routeId) => {
    expect(read(written(`"form_id":${raw}`))).toEqual(route(routeId, 'ExampleLeadId0001'));
  });

  it.each([
    ...['0', '-666', '666.0', '6.66e2', '1e400', '"0666"', '""', '" 666"', '"666/../5"'],
    ...['12345678901234567890', 'null', 'true', '[666]', '{"form_id":666}'],
  ])('takes no %s for a form', (raw) => {
    expect(read(written(`"form_id":${raw}`))).toBeNull();
  });

  it.each([null, '', 7, ['x'], {}])('takes no %j for a lead', (leadId) => {
    expect(read(notification({ lead_id: leadId }))).toBeNull();
  });
});

describe('the size', () => {
  const sized = (length: number): Uint8Array => {
    const empty = bytes(notification({ pad: '' })).length;
    // Two bytes each, so that characters are not taken for bytes.
    const rest = length - empty;
    return bytes(notification({ pad: `${'\u00e9'.repeat(rest >> 1)}${'x'.repeat(rest % 2)}` }));
  };

  it('is at most 262,144 bytes', () => {
    expect(sized(MOST_BYTES)).toHaveLength(MOST_BYTES);
    expect(verify(sized(MOST_BYTES))).toBe(true);
    expect(read(sized(MOST_BYTES))).toEqual(OURS);
    expect(verify(sized(MOST_BYTES + 1))).toBe(false);
    expect(read(sized(MOST_BYTES + 1))).toBeNull();
  });

  it.each([
    ['lists in lists', '['.repeat(100_000) + ']'.repeat(100_000)],
    ['objects in objects', `${'{"a":'.repeat(40_000)}1${'}'.repeat(40_000)}`],
    ['escapes', `"${'\\"'.repeat(120_000)}"`],
    ['digits', '1'.repeat(200_000)],
    ['numbers', `[${'1,'.repeat(100_000)}1]`],
  ])('holds with a body full of %s, in under a second', (_what, value) => {
    const body = `${notification().slice(0, -1)},"x":${value}}`;
    const begin = performance.now();
    expect(verify(body, WRONG)).toBe(false);
    expect(() => read(body)).not.toThrow();
    expect(performance.now() - begin).toBeLessThan(1_000);
  });
});

describe('neither throws', () => {
  it.each(['', ' ', 'null', '7', '"x"', '[]', '{}', '{', '{"form_id":', '[{"google_key":"x"}]'])(
    'for %j',
    (body) => {
      expect(verify(body)).toBe(false);
      expect(read(body)).toBeNull();
    },
  );

  it('for what is no list of bytes', () => {
    for (const body of [undefined, null, {}, notification()] as unknown as Uint8Array[]) {
      expect(leadHook.verify({}, body, KEY)).toBe(false);
      expect(leadHook.read(body)).toBeNull();
    }
  });
});

describe('300 generated notifications', () => {
  // mulberry32, as in address.test.ts: the same notifications in every run.
  let state = 41_622;
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const below = (n: number): number => Math.floor(random() * n);
  const pick = <T>(list: readonly T[]): T => list[below(list.length)] as T;
  const TEXTS = [
    '',
    'Jane',
    KEY,
    `"google_key":"${KEY}"`,
    '"form_id":5',
    '\\',
    '"',
    '}',
    '\u{1f3e0}',
  ];
  const member = (): string =>
    pick([
      () => `"google_key":${pick([JSON.stringify(KEY), '""', 'null', '1', '[]'])}`,
      () => `"form_id":${pick(['666', '"667"', '9007199254740993', '-1', '1.5', 'null'])}`,
      () => `"lead_id":${pick(['"ExampleLeadId0001"', '"x"', '""', '7'])}`,
      () => `"user_column_data":[{"string_value":${JSON.stringify(pick(TEXTS))}}]`,
      () => `${JSON.stringify(pick(TEXTS))}:${JSON.stringify(pick(TEXTS))}`,
      () => `"nested":{"google_key":"${KEY}","form_id":5,"lead_id":"y"}`,
    ])();
  const whole = (): string =>
    `{${[`"lead_id":"L"`, '"form_id":668', `"google_key":"${KEY}"`, ...Array.from({ length: below(6) }, member)].join(',')}}`;
  const kinds: Record<string, () => Uint8Array> = {
    whole: () => bytes(whole()),
    cut: () => {
      const body = bytes(whole());
      return body.slice(0, below(body.length));
    },
    doubled: () => bytes(whole().repeat(2)),
    changed: () => {
      const body = bytes(whole());
      for (let i = below(4); i >= 0; i -= 1) body[below(body.length)] = below(256);
      return body;
    },
    binary: () => Uint8Array.from({ length: below(400) }, () => below(256)),
  };
  const names = Object.keys(kinds);
  const cases = Array.from({ length: 300 }, (_, i) => {
    const kind = names[i % names.length] as string;
    return { kind, body: (kinds[kind] as () => Uint8Array)() };
  });

  /** What the parser of the language sees; null: no JSON object. */
  const parsed = (body: Uint8Array): Json | null => {
    try {
      const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      return typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch {
      return null;
    }
  };

  it('are never taken with a wrong key, and never throw', () => {
    const wrong = [WRONG, '', KEY.slice(1), `${KEY} `, 'null', '1', '[]', 'undefined'];
    for (const { body } of cases) {
      for (const secret of wrong) expect(verify(body, secret)).toBe(false);
    }
  });

  it('are taken, and read, exactly as JSON.parse sees them', () => {
    const seen = { taken: 0, read: 0, refused: 0 };
    for (const { body } of cases) {
      const json = parsed(body);
      const taken = verify(body);
      expect(taken).toBe(json?.google_key === KEY);
      const leads = read(body);
      if (leads === null) seen.refused += 1;
      else {
        seen.read += 1;
        expect(leads[0]?.leadIds).toEqual([json?.lead_id]);
        // As a number, because that is all the parser of the language knows of it.
        expect(Number(leads[0]?.routeId)).toBe(Number(json?.form_id));
      }
      if (taken) seen.taken += 1;
    }
    // Each sort comes often enough to say something.
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(30);
  });

  it('hold a cut and a doubled one that is no JSON any more', () => {
    for (const { kind, body } of cases) {
      if (kind !== 'cut' && kind !== 'doubled') continue;
      expect(verify(body)).toBe(false);
      expect(read(body)).toBeNull();
    }
  });
});
