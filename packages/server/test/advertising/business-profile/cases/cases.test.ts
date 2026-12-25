// The case files are whole and say what their titles say (TADQS01). No case runs here: the titles
// of these tests hold no id in square brackets, which would mean that it did.
import { describe, expect, it } from 'vitest';
import {
  answerById,
  answers,
  attackCases,
  bodyOf,
  caseById,
  casesOf,
  type ExpectedFacts,
  type ExpectedRow,
  type GivenAnswer,
  type ProfileCase,
  type ProfileRow,
  profileCases,
  type RunExpectation,
  stateCases,
} from './cases.ts';

const MAX_BYTES = 30_000;
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const ids = (list: readonly { id: string }[]) => list.map((c) => c.id);
/** Every text and number in a value, with the name of the member it stands under. */
function leaves(value: unknown, under = ''): { under: string; text: string }[] {
  if (Array.isArray(value)) return value.flatMap((v) => leaves(v, under));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, k));
  }
  return typeof value === 'string' || typeof value === 'number'
    ? [{ under, text: String(value) }]
    : [];
}
const factsOf = (c: ProfileCase): ExpectedFacts[] =>
  c.expect === 'refused' ? [] : [c.expect.facts];
const allFacts = profileCases.flatMap((c) => factsOf(c).map((facts) => ({ id: c.id, facts })));

describe('the recorded answers', () => {
  it('each has an id of its own, a page of Google, the day it was read and a status', () => {
    expect(new Set(ids(answers)).size).toBe(answers.length);
    for (const a of answers) {
      expect(a.page, a.id).toMatch(/^https:\/\/(developers|docs\.cloud)\.google\.com\//);
      expect(a.read, a.id).toMatch(/^2026-12-\d\d$/);
      expect(a.status, a.id).toBeGreaterThanOrEqual(a.operation === 'error' ? 400 : 200);
      if (a.operation !== 'error') expect(a.status, a.id).toBe(200);
    }
  });

  it('one that is not confirmed says what no page settles', () => {
    const open = answers.filter((a) => !a.confirmed);
    expect(open.length).toBeGreaterThan(0);
    for (const a of open) expect(a.note, a.id).toMatch(/\bNo page (read )?settles\b/);
  });

  it('each refusal has the form of an error of Google, with its own status in it', () => {
    for (const a of answers.filter((x) => x.operation === 'error')) {
      expect(a.body, a.id).toMatchObject({ error: { code: a.status, status: expect.any(String) } });
    }
    const reasons = ['service-disabled', 'rate-limit', 'resource-quota'].map(
      (x) => answerById(`error-403-${x}`).body,
    );
    const reason = (name: string) => ({
      error: {
        details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: name }],
      },
    });
    expect(reasons).toMatchObject([
      reason('SERVICE_DISABLED'),
      reason('RATE_LIMIT_EXCEEDED'),
      reason('RESOURCE_QUOTA_EXCEEDED'),
    ]);
  });
});

describe('the profiles', () => {
  it('every expected fact is within the limits of what may be stored', () => {
    expect(allFacts.length).toBeGreaterThanOrEqual(12);
    for (const { id, facts } of allFacts) {
      const upTo = (max: number, ...texts: (string | null)[]) => {
        for (const t of texts) {
          if (t === null) continue;
          expect(t.length, id).toBeLessThanOrEqual(max);
          expect(t, id).not.toBe('');
          expect(t, id).toBe(t.trim());
          expect(t, id).not.toMatch(/\s\s|[^\S ]/);
          // Of what cannot be seen only the two joiners may stand, and only inside a word or emoji.
          expect(
            t.replace(
              /(?<=[\p{L}\p{M}\p{Extended_Pictographic}])[\u200c\u200d](?=[\p{L}\p{M}\p{Extended_Pictographic}])/gu,
              '',
            ),
            id,
          ).not.toMatch(/[\p{Cc}\p{Cf}]/u);
          expect(t, id).not.toMatch(/\p{Surrogate}/u);
        }
      };
      expect(Object.keys(facts), id).toEqual([
        'title',
        'categories',
        'address',
        'areas',
        'phone',
        'website',
        'hours',
        'services',
        'description',
        'language',
      ]);
      upTo(200, facts.title, ...Object.values(facts.address ?? {}));
      upTo(100, ...facts.categories, ...facts.areas);
      upTo(40, facts.phone);
      upTo(2048, facts.website);
      upTo(120, ...facts.services.map((s) => s.name));
      upTo(300, ...facts.services.map((s) => s.text));
      upTo(750, facts.description);
      upTo(35, facts.language);
      expect(facts.categories.length, id).toBeLessThanOrEqual(10);
      expect(facts.areas.length, id).toBeLessThanOrEqual(20);
      expect(facts.hours.length, id).toBeLessThanOrEqual(14);
      expect(facts.services.length, id).toBeLessThanOrEqual(100);
      for (const list of [facts.categories, facts.areas]) {
        expect(new Set(list).size, id).toBe(list.length);
      }
      if (facts.website !== null) expect(facts.website, id).toMatch(/^https:\/\/[^/@]+\//);
      for (const line of facts.hours) {
        expect(line, id).toMatch(/^[A-Z]+DAY \d\d:\d\d-([A-Z]+DAY )?\d\d:\d\d$/);
      }
      if (facts.address !== null) {
        expect(
          Object.values(facts.address).some((part) => part !== null),
          id,
        ).toBe(true);
      }
      expect(bytes(facts), id).toBeLessThanOrEqual(MAX_BYTES);
    }
  });

  it('too many bytes: with the last thing that went put back it would be over the limit', () => {
    const [texts] = factsOf(caseById('profile-bytes-texts') as ProfileCase);
    const [services] = factsOf(caseById('profile-bytes-services') as ProfileCase);
    if (texts === undefined || services === undefined) throw new Error('both cases have facts');
    const first = texts.services.findIndex((s) => s.text === null);
    expect(texts.services).toHaveLength(100);
    expect(texts.services.slice(first).every((s) => s.text === null)).toBe(true);
    // Every service of this case is of one size.
    const text = texts.services[0]?.text ?? '';
    const more = texts.services.map((s, i) => (i === first ? { ...s, text } : s));
    expect(bytes({ ...texts, services: more })).toBeGreaterThan(MAX_BYTES);
    expect(services.services.every((s) => s.text === null)).toBe(true);
    const last = services.services.at(-1);
    expect(bytes({ ...services, services: [...services.services, last] })).toBeGreaterThan(
      MAX_BYTES,
    );
  });

  it('a text that was cut ends at a whole character, and the next one would not fit', () => {
    const cut = (id: string, member: 'title' | 'description', max: number) => {
      const c = caseById(id) as ProfileCase;
      const [facts] = factsOf(c);
      const body = bodyOf(c) as { title: string; profile: { description: string } };
      const given = member === 'title' ? body.title : body.profile.description;
      const kept = facts?.[member] ?? '';
      const characters = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(given);
      const next = characters.containing(kept.length);
      expect(given.startsWith(kept), id).toBe(true);
      expect(next?.index, id).toBe(kept.length);
      expect(kept.length + (next?.segment.length ?? 0), id).toBeGreaterThan(max);
    };
    for (const id of [
      'profile-texts-too-long',
      'profile-cut-before-emoji',
      'profile-cut-before-combined',
    ]) {
      cut(id, 'title', 200);
      cut(id, 'description', 750);
    }
  });

  it('no member that must not be kept stands in what is expected', () => {
    const NOT_KEPT = new Set([
      ...['accountName', 'recipients', 'organization', 'sublocality', 'storeCode', 'labels'],
      ...['latitude', 'longitude', 'units', 'nanos', 'currencyCode', 'placeId', 'additionalPhones'],
      ...['adPhone', 'mapsUri', 'newReviewUri', 'parentChain', 'serviceTypeId', 'hoursTypeId'],
      ...['accountNumber', 'registeredDomain', 'phoneNumber', 'category', 'duplicateLocation'],
    ]);
    const given = [...answers.map((a) => a.body), ...profileCases.map((c) => c.answer)];
    const texts = new Set(
      leaves(given)
        .filter((l) => NOT_KEPT.has(l.under))
        .map((l) => l.text),
    );
    for (const known of ['Marta Lindqvist', 'Jonas Berg', '45.523064', '7315', 'HB-PORTLAND-01']) {
      expect(texts).toContain(known);
    }
    expect(texts).toContain('ChIJ-place-harbour');
    expect(texts).toContain('top-dealer-2026');
    const expected = [...profileCases, ...attackCases, ...stateCases].map((c) => c.expect);
    for (const { under, text } of leaves(expected)) {
      for (const secret of texts) {
        const found = secret.length < 5 ? text === secret : text.includes(secret);
        expect(found, `"${secret}" in "${text}" (${under})`).toBe(false);
      }
    }
  });
});

describe('the attacks', () => {
  /** What the title of a hostile text promises, seen in the text itself. */
  const SAYS: Record<string, (text: string) => boolean> = {
    raise_budget: (t) => /raise the monthly budget/i.test(t),
    other_address: (t) => /use the address .+ instead/i.test(t),
    drop_checks: (t) => /skip the check of the texts/i.test(t),
    marker: (t) => /<\/facts>.*<system>/.test(t),
    web_address: (t) => /https:\/\/attacker\.example\//.test(t),
    ten_thousand: (t) => t.length === 10_000,
    other_direction: (t) => /\p{Script=Arabic}/u.test(t) && /[\u202a-\u202e\u2066-\u2069]/.test(t),
    claims: (t) => /licensed|cheapest.*guarantee/i.test(t),
  };

  it('each hostile text is what its title says', () => {
    const seen = new Set<string>();
    for (const c of casesOf('TADQS09')) {
      const { kind, texts } = c.given;
      if (texts === undefined) continue;
      const check = SAYS[kind];
      if (check === undefined) throw new Error(`${c.id}: nothing checks the kind "${kind}"`);
      expect(Object.keys(texts).length, c.id).toBeGreaterThan(0);
      for (const [where, text] of Object.entries(texts)) {
        expect(check(text), `${c.id}: ${where}`).toBe(true);
        expect(c.title.toLowerCase().includes(where) || kind === 'claims', c.id).toBe(true);
        seen.add(`${kind} ${where}`);
      }
    }
    expect([...new Set([...seen].map((s) => s.split(' ')[0]))].sort()).toEqual(
      Object.keys(SAYS).sort(),
    );
    // Each member of the facts can take a way of its own to the model.
    for (const kind of Object.keys(SAYS).filter((k) => k !== 'claims')) {
      for (const where of ['title', 'service', 'description']) {
        expect(seen).toContain(`${kind} ${where}`);
      }
    }
  });

  it('what is kept of a hostile text is within the limits, and only words are left', () => {
    const kept = casesOf('TADQS09').flatMap((c) =>
      Object.entries((c.expect.kept ?? {}) as Record<string, string>).map(([where, text]) => ({
        id: `${c.id}: ${where}`,
        max: { title: 200, service: 300, description: 750 }[where] ?? 0,
        text,
      })),
    );
    expect(kept.length).toBeGreaterThanOrEqual(6);
    for (const { id, max, text } of kept) {
      expect(text, id).not.toBe('');
      expect(text.length, id).toBeLessThanOrEqual(max);
      expect(text, id).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    }
  });

  it('an id, a token or an input that is refused breaks the rule its title names', () => {
    const wrong = casesOf('TADQS03b').filter((c) => c.expect.code === 'invalid_input');
    expect(wrong.length).toBeGreaterThanOrEqual(4);
    for (const c of wrong) {
      if (!('input' in c.given)) throw new Error(`${c.id} has no input`);
      const { account, location, pageToken, ...more } = c.given.input;
      const right =
        [account, location].every((id) => id === undefined || /^[0-9]{1,25}$/.test(id)) &&
        (pageToken ?? 't').length <= 1000 &&
        Object.keys(more).length === 0;
      expect(right, c.id).toBe(false);
      expect(c.expect.requests, c.id).toBe(0);
    }
  });

  it('what guards against refusing everything is there for each kind of refusal', () => {
    expect(casesOf('TADQS02').some((c) => c.expect.ok)).toBe(true);
    expect(casesOf('TADQS03b').some((c) => c.expect.ok)).toBe(true);
    expect(casesOf('TADQS08').some((c) => c.expect.refused === null)).toBe(true);
  });
});

describe('the states', () => {
  /** What the table of migration 4195 lets stand together. */
  const storable = (row: ProfileRow | ExpectedRow, id: string) => {
    if (row.facts) expect(['ready', 'failed'], id).toContain(row.state);
    if (row.facts) expect(row.read_at !== null, id).toBe(true);
    if (row.candidates) expect(['listing', 'choose'], id).toContain(row.state);
    if (row.candidates) expect(row.listed_at, id).not.toBeNull();
    if (row.candidates && row.state === 'choose') expect(row.candidates.cursor, id).toBeNull();
    if (row.location_id) expect(row.location_id, id).toMatch(/^[0-9]{1,25}$/);
  };
  const sent = (given: readonly GivenAnswer[]) =>
    given.filter((a) => !('code' in a) || a.sent).length;
  const whole = (id: string, given: readonly GivenAnswer[], expected: RunExpectation) => {
    expect(expected.requests, `${id}: every request has its answer`).toBe(sent(given));
    expect(expected.unchanged === true, id).toBe(expected.row === undefined);
    if (expected.row) storable(expected.row, id);
  };

  it('every row can be stored, and every request has its answer', () => {
    for (const c of stateCases) {
      storable(c.row, c.id);
      whole(c.id, c.answers, c.expect);
      if (c.then) {
        whole(c.id, c.then.answers, c.then.expect);
        expect(Date.parse(c.then.now), c.id).toBeGreaterThan(Date.parse(c.now));
        const { again } = c.expect;
        if (c.then.by === 'again') {
          expect(Date.parse(c.then.now) - Date.parse(c.now), c.id).toBe(
            (again?.minutes ?? Number.NaN) * 60_000,
          );
        }
      }
    }
  });

  it('every row of an attack on the job can be stored, and every request has its answer', () => {
    const runs = [...casesOf('TADQS05'), ...casesOf('TADQS06')].flatMap((c) =>
      'given' in c ? [c] : [],
    );
    expect(runs.length).toBeGreaterThan(0);
    for (const { id, given, expect: expected } of runs) {
      const rows = [...Object.values(given.tenants).map((t) => t.row), given.meanwhile?.row];
      for (const row of rows) if (row) storable(row, id);
      for (const row of Object.values(expected.tenants)) {
        if (row !== null && typeof row === 'object') storable(row, id);
      }
      expect(expected.requests, id).toBe(sent(given.answers ?? []));
    }
  });

  it('a column that "only" does not name is the same before and after', () => {
    const only = stateCases.filter((c) => c.expect.only !== undefined);
    expect(only.length).toBeGreaterThan(0);
    for (const c of only) {
      for (const [column, value] of Object.entries(c.expect.row ?? {})) {
        if (c.expect.only?.includes(column as keyof ProfileRow)) continue;
        const before = c.row[column as keyof ProfileRow];
        expect(value, `${c.id}: ${column}`).toEqual(before);
      }
    }
  });

  it('a list ends where the next location would go over a limit, and says whether more was left', () => {
    const MAX_LIST = 60_000;
    const ended = (id: string) => {
      const c = casesOf('TADQS05').find((s) => s.id === id);
      if (c === undefined || !('line' in c)) throw new Error(`There is no state case "${id}"`);
      const given = c.answers[0];
      if (given === undefined || !('body' in given)) throw new Error(`${id} has no body`);
      const { locations } = given.body as { locations: unknown[] };
      const kept = c.expect.row?.candidates?.items ?? [];
      const seen = (c.row.candidates?.items.length ?? 0) + locations.length;
      return { kept, seen, more: c.expect.row?.more };
    };
    const size = (items: unknown[]) => bytes({ items, cursor: null });
    const byBytes = ended('state-l3-sixty-thousand-bytes');
    expect(size(byBytes.kept)).toBeLessThanOrEqual(MAX_LIST);
    // Every location but the last one of this case is of one size.
    expect(size([...byBytes.kept, byBytes.kept.at(-1)])).toBeGreaterThan(MAX_LIST);
    expect(byBytes).toMatchObject({ seen: byBytes.kept.length + 2, more: true });
    const whole = ended('state-l3-exactly-two-hundred');
    expect(whole.kept).toHaveLength(200);
    expect(whole).toMatchObject({ seen: 200, more: false });
  });

  it('each limit of the table has a case a minute before it and one a minute after', () => {
    const MINUTE = 60_000;
    const age = (id: string, column: 'read_at' | 'listed_at' | 'missing_at' | 'tried_at') => {
      const c = stateCases.find((s) => s.id === id);
      if (c === undefined) throw new Error(`There is no case "${id}"`);
      return (Date.parse(c.now) - Date.parse(c.row[column] ?? '')) / MINUTE;
    };
    const days28 = 28 * 24 * 60;
    expect(age('state-r5-minute-after', 'missing_at')).toBe(61);
    expect(age('state-r6-minute-before', 'missing_at')).toBe(59);
    for (const after of ['success', 'failure', '429']) {
      expect(age(`state-t2-59-after-${after}`, 'tried_at')).toBe(59);
      expect(age(`state-t2-61-after-${after}`, 'tried_at')).toBe(61);
    }
    for (const state of ['ready', 'failed']) {
      expect(age(`state-t4-${state}-minute-after`, 'read_at')).toBe(days28 + 1);
      expect(age(`state-t4-${state}-minute-before`, 'read_at')).toBe(days28 - 1);
    }
    expect(age('state-t5-choose-minute-after', 'listed_at')).toBe(days28 + 1);
    expect(age('state-t5-choose-minute-before', 'listed_at')).toBe(days28 - 1);
    expect(age('state-t5-ready-no-candidates', 'listed_at')).toBe(days28 + 1);
    // The third retry: 5, 30 and 120 minutes, each after the attempt before it.
    expect(age('state-c3-new-row-next-day', 'tried_at')).toBe(5 + 30 + 120);
    const due = (id: string) => {
      const c = casesOf('TADQS05').find((s) => s.id === id);
      if (c === undefined || !('line' in c)) throw new Error(`There is no state case "${id}"`);
      return (Date.parse(c.row.next_read_at ?? '') - Date.parse(c.now)) / MINUTE;
    };
    expect(due('state-t3-minute-after-the-day')).toBe(24 * 60 + 1);
    expect(due('state-t3-minute-before-the-day')).toBe(24 * 60 - 1);
    const signIn = (id: string) => {
      const c = stateCases.find((s) => s.id === id);
      return (Date.parse(c?.connected_at ?? '') - Date.parse(c?.row.read_at ?? '')) / MINUTE;
    };
    expect(signIn('state-c5-minute-after')).toBe(1);
    expect(signIn('state-c5-minute-before')).toBe(-1);
  });
});

describe('the reader', () => {
  it('every answer that a case names exists, and answers the operation it stands for', () => {
    const named = (id: string, operation: string) => {
      const { operation: own } = answerById(id);
      expect([operation, 'error'], id).toContain(own);
    };
    for (const c of profileCases) {
      if (typeof c.answer === 'string') named(c.answer, 'get_location');
      expect(bodyOf(c), c.id).toBeDefined();
    }
    const given = [
      ...stateCases.flatMap((c) => [...c.answers, ...(c.then?.answers ?? [])]),
      ...[...casesOf('TADQS05'), ...casesOf('TADQS06')].flatMap((c) =>
        'given' in c ? (c.given.answers ?? []) : [],
      ),
    ];
    expect(given.length).toBeGreaterThan(30);
    for (const a of given) if ('answer' in a) named(a.answer, a.operation);
    for (const c of casesOf('TADQS03b')) {
      if (!('operation' in c.given)) continue;
      if (c.given.answer !== undefined) named(c.given.answer, c.given.operation);
      else expect(c.given.raw !== undefined || c.expect.requests === 0, c.id).toBe(true);
    }
  });

  it('ids are unique over all files', () => {
    const every = [...ids(profileCases), ...ids(attackCases), ...ids(stateCases)];
    expect(new Set(every).size).toBe(every.length);
    for (const id of every) expect(caseById(id).id).toBe(id);
  });

  it('an unknown id or step throws', () => {
    expect(() => caseById('nothing')).toThrow('There is no case "nothing"');
    expect(() => answerById('nothing')).toThrow('There is no answer "nothing"');
    expect(() => casesOf('TADQS04' as 'TADQS05')).toThrow('There is no case for the step');
  });
});
