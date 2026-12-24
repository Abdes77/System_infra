import { describe, expect, it } from 'vitest';
import { wire } from '../../../../../ads-wire-tiktok/src/index.ts';
import type {
  SendResultsInput,
  SendResultsOutput,
  WireContext,
  WireLead,
  WireRequest,
  WireResponse,
  WireResult,
} from '../../../../../ads-wire-tiktok/src/wire.ts';
import { checkPart, load, type MakeSpeaker } from './fixture-check.ts';
import { createTiktokSpeaker, PARTS, type SpeakerWorld } from './speaker.ts';
import { type LeadOptions, leadParts, type Region } from './speaker-leads.ts';
import type { Heard, Json } from './speaker-types.ts';

const FORM = '7400000000000000001';
const FROM = '2026-12-01T00:00:00.000Z';
const ACCOUNT = '7000000000000000001';
const OUR_AD = '1790000000000000001';
const HOUR = 3_600_000;
const CTX: WireContext = load('listLeads/build-task-us.json').ctx;
const REGIONS: readonly Region[] = ['us', 'eu', 'other'];

/** 30 leads with a comma, a quote and a line break in their answers, at times of New York's night. */
const LEADS: WireLead[] = Array.from({ length: 30 }, (_, i) => ({
  id: `75800000000000000${String(i).padStart(2, '0')}`,
  formId: FORM,
  at: `2026-12-${String(2 + (i % 20)).padStart(2, '0')}T02:${String(i).padStart(2, '0')}:05.000Z`,
  campaignId: '1790000000000000003',
  adGroupId: i % 2 ? '1790000000000000002' : null,
  adId: OUR_AD,
  fields: [
    { name: 'Name', value: i === 1 ? 'Eva "Kite" Berg' : `Lead ${i}` },
    {
      name: 'Which day suits you, and why?',
      value: i % 3 ? 'Monday, or\nTuesday' : '',
    },
  ],
  clickId: null,
  test: false,
}));
const thirds = (lead: WireLead): Region => REGIONS[LEADS.findIndex((l) => l.id === lead.id) % 3]!;

function world(clock = { now: Date.parse(CTX.now) }): SpeakerWorld {
  return {
    account: () => ({ currency: 'USD', digits: 2, timeZone: CTX.timeZone }),
    now: () => new Date(clock.now).toISOString(),
  };
}

const standard = (
  options: LeadOptions = {},
  make: MakeSpeaker = createTiktokSpeaker,
  at = world(),
) => make(at, leadParts(options)) as ReturnType<typeof createTiktokSpeaker>;

type Speaking = Pick<ReturnType<typeof createTiktokSpeaker>, 'hear' | 'say'>;

/** One whole read of the form with the wire, as TADI does it: from null until there is no next. */
function read(speaker: Speaking, wait = () => {}, leads: readonly WireLead[] = LEADS) {
  const items: WireLead[] = [];
  const heard: Heard[] = [];
  let cursor: string | null = null;
  for (let step = 0; step < 60; step += 1) {
    const input = { formId: FORM, from: FROM, cursor };
    const one = speaker.hear(wire.operations.listLeads!.build(CTX, input), {
      asPage: null,
    });
    heard.push(one);
    const value = { items: leads, nextCursor: null } as unknown as Json;
    const response = speaker.say(one, { ok: true, value });
    const parsed = wire.operations.listLeads!.parse(CTX, input, response);
    if (!parsed.ok) return { items, error: parsed.error, heard };
    items.push(...parsed.value.items);
    cursor = parsed.value.nextCursor;
    if (cursor === null) return { items, error: null, heard };
    wait();
  }
  throw new Error('the list does not end');
}

const ids = (leads: readonly WireLead[]) => leads.map((lead) => lead.id).sort();

describe('the parts for leads and results against the fixtures', () => {
  it.each(leadParts().map((part) => [part.operations.join(' '), part] as const))(
    '%s',
    (_, part) => {
      expect(checkPart(part).problems).toEqual([]);
    },
  );

  // Later parts add extras of the binding; no operation of the wire is heard by two parts.
  it('hears all 23 operations of the wire', () => {
    const operations = Object.keys(wire.operations);
    expect(operations).toHaveLength(23);
    const heard = PARTS.flatMap((part) => part.operations);
    expect(heard.filter((name) => operations.includes(name)).sort()).toEqual(operations.sort());
  });
});

describe('leads through the real wire', () => {
  it.each<[string, LeadOptions]>([
    ['all in the first region asked', {}],
    ['spread over three regions', { regionOf: thirds }],
    ['with tasks that run three times', { regionOf: thirds, running: 3 }],
    ['with an empty region', { regionOf: thirds, emptyRegion: 'eu' }],
    ['with the first region empty', { emptyRegion: 'us' }],
  ])('gives 30 leads once each, %s', (_, options) => {
    const speaker = standard(options);
    const { items, error } = read(speaker);
    expect(error).toBeNull();
    expect(ids(items)).toEqual(ids(LEADS));
    expect(speaker.seen()).toMatchObject({ tasks: 3, files: 3 });
  });

  it('keeps answers, the instant and empty ids, and writes a creative as the ad', () => {
    const { items } = read(standard({ regionOf: thirds }));
    for (const lead of LEADS) {
      const got = items.find((item) => item.id === lead.id)!;
      expect(got).toMatchObject({
        at: lead.at,
        fields: lead.fields,
        adGroupId: lead.adGroupId,
      });
      expect(got.adId).toMatch(/^\d{19}$/);
      expect(got.adId).not.toBe(lead.adId);
    }
  });

  it('lists a form without a lead', () => {
    expect(read(standard(), undefined, [])).toMatchObject({
      items: [],
      error: null,
    });
  });

  it('asks the platform for the whole form', () => {
    const { heard } = read(standard());
    for (const one of heard) {
      expect(one).toMatchObject({
        operation: 'listLeads',
        accountId: ACCOUNT,
        objectIds: [FORM],
      });
      expect(one.input).toEqual({
        formId: FORM,
        from: new Date(0).toISOString(),
        cursor: null,
      });
    }
  });

  it('ends with an error for an expired file, and a new start brings all', () => {
    const clock = { now: Date.parse(CTX.now) };
    const speaker = standard({ regionOf: thirds }, createTiktokSpeaker, world(clock));
    let steps = 0;
    const late = read(speaker, () => {
      // Before the file of the second region.
      steps += 1;
      if (steps === 5) clock.now += 10 * 60_000 + 1;
    });
    expect(late.error).toMatchObject({ code: '40000', outcome: 'not_applied' });
    expect(late.items.length).toBeLessThan(30);
    expect(ids(read(speaker).items)).toEqual(ids(LEADS));
  });

  it('keeps a file for the time of the trait', () => {
    const clock = { now: Date.parse(CTX.now) };
    const speaker = standard({ keepsMinutes: 60 }, createTiktokSpeaker, world(clock));
    expect(read(speaker, () => (clock.now += 9 * 60_000)).error).toBeNull();
  });

  it('counts that time from when the file was written, not from when the task was made', () => {
    const clock = { now: Date.parse(CTX.now) };
    const long = standard({ running: 3 }, createTiktokSpeaker, world(clock));
    // Each task runs for 16 minutes, and its file is brought 4 minutes after it was done.
    expect(read(long, () => (clock.now += 4 * 60_000)).error).toBeNull();
    // It may have been written right after the task last said that it runs.
    const late = standard({ running: 1 }, createTiktokSpeaker, world(clock));
    expect(read(late, () => (clock.now += 6 * 60_000)).error).toMatchObject({ code: '40000' });
  });

  it('keeps both answers of a form that asks two questions with one name', () => {
    const fields = [
      { name: 'Comment', value: 'first' },
      { name: 'Comment', value: 'second' },
    ];
    const lead = { ...LEADS[0]!, fields };
    expect(read(standard(), undefined, [lead]).items).toMatchObject([{ id: lead.id, fields }]);
  });

  it('writes no lead of another form', () => {
    const lead = { ...LEADS[0]!, formId: '7400000000000000002' };
    expect(() => read(standard(), undefined, [lead])).toThrow('another form');
  });

  it.each(REGIONS)('ends with an error when the region %s fails', (failedRegion) => {
    const { error } = read(standard({ regionOf: thirds, failedRegion }));
    expect(error).toMatchObject({ code: 'task_failed' });
  });

  it('refuses another task, account, region or form, and the file of a task not done', () => {
    const speaker = standard();
    const build = (cursor: string | null) =>
      wire.operations.listLeads!.build(CTX, {
        formId: FORM,
        from: FROM,
        cursor,
      });
    const hear = (request: WireRequest) => () => speaker.hear(request, { asPage: null });
    const make = build(null);
    expect(hear(build('ask:us:7700000000000000001'))).toThrow('does not exist');
    speaker.say(speaker.hear(make, { asPage: null }), {
      ok: true,
      value: null,
    });
    const ask = build('ask:us:7700000000000000001');
    const change = (from: string, to: string): WireRequest => {
      const body = (ask.body as string).replace(from, to);
      expect(body).not.toBe(ask.body);
      return { ...ask, body };
    };
    expect(hear(build('file:us:7700000000000000001'))).toThrow('not done');
    expect(hear(change(ACCOUNT, '7000000000000000002'))).toThrow('another account');
    expect(hear(change(FORM, '7400000000000000002'))).toThrow('another form');
    expect(hear(build('ask:us-eu:7700000000000000001'))).toThrow('another region');
    expect(hear({ ...make, headers: { ...make.headers, 'x-lead-region': 'ap' } })).toThrow('ap');
    const page = wire.operations.listLeadForms!.build(CTX, { cursor: null });
    expect(hear({ ...page, headers: { ...page.headers, 'x-lead-region': 'us' } })).toThrow(
      'header',
    );
    expect(speaker.seen()).toMatchObject({ tasks: 1, files: 0 });
  });

  it('counts the pages of forms', () => {
    const speaker = standard();
    const request = wire.operations.listLeadForms!.build(CTX, { cursor: null });
    const value = {
      items: [{ id: FORM, name: 'Free quote', active: true }],
      nextCursor: null,
    };
    speaker.say(speaker.hear(request, { asPage: null }), { ok: true, value });
    expect(speaker.seen()).toEqual({ forms: 1, tasks: 0, files: 0, events: 0 });
  });

  it('gives forms in pages of the size that was asked for', () => {
    const speaker = standard();
    const request = wire.operations.listLeadForms!.build(CTX, { cursor: null });
    const url = request.url.replace('page_size=100', 'page_size=1');
    const heard = speaker.hear({ ...request, url }, { asPage: null });
    const form = { id: FORM, name: 'Free quote', active: true };
    const say = (items: Json[]) =>
      speaker.say(heard, { ok: true, value: { items, nextCursor: '2' } });
    expect(() => say([form, form])).toThrow('at most 1 rows');
    const { data } = JSON.parse(new TextDecoder().decode(say([form]).body as Uint8Array));
    expect(data.page_info).toMatchObject({ page: 1, page_size: 1, total_page: 2 });
  });

  it('keeps the tasks and counts of two simulated platforms apart', () => {
    const [one, other] = [createTiktokSpeaker(world()), createTiktokSpeaker(world())];
    expect(read(one).error).toBeNull();
    send(one, batch([result(1)]));
    expect(other.seen()).toEqual({ forms: 0, tasks: 0, files: 0, events: 0 });
    send(other, batch([result(1)]));
    expect(other.seen().events).toBe(1);
  });
});

// ---------- results ----------

const RESULTS_CTX: WireContext = load('sendResults/build-crm.json').ctx;
const key = (i: number) => `evt${String(i).padStart(29, '0')}`;
const result = (i: number, change: Partial<WireResult> = {}): WireResult => ({
  key: key(i),
  kind: i % 2 ? 'won' : 'qualified',
  at: '2026-12-21T10:15:30.500Z',
  valueMinor: 1_250_050,
  currency: 'USD',
  clickIds: {},
  platformLeadId: String(7_300_000_000_000_000_000n + BigInt(i)),
  email: ' ALICE_abc@gmail.com ',
  phone: '(+1)2133734253',
  consent: 'granted',
  ...change,
});
const batch = (results: WireResult[]): SendResultsInput => ({
  conversionId: 'crm:7500000000000000001',
  results,
});

/** One send through the real wire; the platform takes what it hears. */
function send(speaker: Speaking, input: SendResultsInput, ctx = RESULTS_CTX) {
  const request = wire.operations.sendResults!.build(ctx, input);
  const heard = speaker.hear(request, { asPage: null });
  const { results } = heard.input as unknown as { results: { key: string }[] };
  const value = results.map((r) => ({ key: r.key, error: null }));
  const response: WireResponse = speaker.say(heard, { ok: true, value });
  const parsed = wire.operations.sendResults!.parse(ctx, input, response);
  const out: SendResultsOutput | null = parsed.ok ? parsed.value : null;
  return {
    request,
    heard,
    sent: results,
    out,
    error: parsed.ok ? null : parsed.error,
  };
}
const bad = (out: SendResultsOutput) => out.filter((one) => one.error).map((one) => one.key);

describe('results through the real wire', () => {
  const many = Array.from({ length: 650 }, (_, i) => result(i));

  it('takes 650 events in one request', () => {
    const speaker = standard();
    const { out, request } = send(speaker, batch(many));
    expect(new TextEncoder().encode(request.body as string).length).toBeLessThanOrEqual(262_144);
    expect(bad(out!)).toEqual([]);
    expect(speaker.seen().events).toBe(650);
  });

  it('refuses more than 650 events or 262,144 bytes', () => {
    const { request } = send(standard(), batch(many));
    const body = JSON.parse(request.body as string) as { data: object[] };
    const hear = (text: string) => () =>
      standard().hear({ ...request, body: text }, { asPage: null });
    const more = { ...body, data: [...body.data, body.data[0]] };
    expect(hear(JSON.stringify(more))).toThrow('more than 650');
    expect(hear(JSON.stringify(body) + ' '.repeat(262_144))).toThrow('bytes');
  });

  it('hears the event: key, kind, whole seconds, value and the hashes as they are', () => {
    const { sent, heard } = send(standard(), batch([result(1)]));
    expect(heard.input).toMatchObject({
      conversionId: 'crm:7500000000000000001',
    });
    expect(sent[0]).toMatchObject({
      key: key(1),
      kind: 'won',
      at: '2026-12-21T10:15:30.000Z',
      valueMinor: 1_250_050,
      currency: 'USD',
      email: expect.stringMatching(/^[0-9a-f]{64}$/),
      phone: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('names one bad event alone', () => {
    const speaker = standard();
    const old = result(2, { at: '2026-01-01T00:00:00Z' });
    const { out } = send(speaker, batch([result(1), old, result(3)]));
    expect(bad(out!)).toEqual([key(2)]);
    expect(speaker.seen().events).toBe(2);
  });

  it('takes nothing of a request with a key TikTok rejects', () => {
    const speaker = standard({ rejectsEvent: [key(2)] });
    const { error } = send(speaker, batch([result(1), result(2)]));
    expect(error).toMatchObject({ code: '40002', outcome: 'not_applied' });
    expect(speaker.seen().events).toBe(0);
  });

  it.each<[string, LeadOptions, number]>([
    ['all taken', { partlyRejected: true }, 2],
    ['one not taken', { partlyRejected: true, rejectsEvent: [key(2)] }, 1],
  ])('leaves each in doubt with 20001, %s', (_, options, events) => {
    const speaker = standard(options);
    const { out } = send(speaker, batch([result(1), result(2)]));
    expect(out!.map((one) => one.error)).toEqual([
      expect.objectContaining({ code: '20001', outcome: 'unknown' }),
      expect.objectContaining({ code: '20001', outcome: 'unknown' }),
    ]);
    expect(speaker.seen().events).toBe(events);
  });

  it('never takes an event that the platform did not take', () => {
    const input = batch([result(1), result(2)]);
    const answered = (first: string | null, second: string | null | undefined) => {
      const speaker = standard();
      const request = wire.operations.sendResults!.build(RESULTS_CTX, input);
      const said = [first, second].flatMap((code, i) =>
        code === undefined ? [] : [{ key: key(i + 1), error: code === null ? null : { code } }],
      );
      const response = speaker.say(speaker.hear(request, { asPage: null }), {
        ok: true,
        value: said,
      });
      const parsed = wire.operations.sendResults!.parse(RESULTS_CTX, input, response);
      return { parsed, events: speaker.seen().events };
    };
    const some = answered(null, '40002');
    expect(some.events).toBe(1);
    const doubt = { error: { code: '20001', outcome: 'unknown' } };
    expect(some.parsed).toMatchObject({ ok: true, value: [doubt, doubt] });
    const none = answered('40002', '40002');
    expect(none.events).toBe(0);
    expect(none.parsed).toMatchObject({ ok: false, error: { code: '40002' } });
    expect(() => answered(null, 'too_old')).toThrow('TikTok has no error too_old');
    expect(() => answered(null, undefined)).toThrow('says nothing of the event');
  });

  it.each<[string, string, string, string]>([
    ['a currency TikTok does not take', '"currency":"USD"', '"currency":"BGN"', 'currency'],
    ['an event with the name of a member of every object', '"won"', '"constructor"', 'from crm'],
  ])('refuses %s', (_, from, to, why) => {
    const { request } = send(standard(), batch([result(1)]));
    const body = (request.body as string).replace(from, to);
    expect(body).not.toBe(request.body);
    expect(() => standard().hear({ ...request, body }, { asPage: null })).toThrow(why);
  });

  it('refuses an event set whose name is longer than 40 characters or empty', () => {
    const request = wire.operations.createConversion!.build(CTX, { name: 'Shop', kind: 'won' });
    const hear = (name: string) => () => {
      const body = (request.body as string).replace('"Shop"', JSON.stringify(name));
      return standard().hear({ ...request, body }, { asPage: null });
    };
    expect(hear('a'.repeat(40))().operation).toBe('createConversion');
    expect(hear('a'.repeat(41))).toThrow('41 characters');
    expect(hear('  ')).toThrow('0 characters');
  });

  it.each<[number | undefined, number]>([
    [undefined, 48],
    [2, 2],
  ])('counts a key once inside the time (%s) and again after it', (forgetsAfterHours, hours) => {
    const clock = { now: Date.parse(RESULTS_CTX.now) };
    const speaker = standard({ forgetsAfterHours }, createTiktokSpeaker, world(clock));
    const twice = batch([result(1), result(1)]);
    send(speaker, twice);
    expect(speaker.seen().events).toBe(1);
    clock.now += hours * HOUR - 1;
    send(speaker, twice);
    expect(speaker.seen().events).toBe(1);
    clock.now += 1;
    send(speaker, twice);
    expect(speaker.seen().events).toBe(2);
  });

  it.each([
    ['a plain e-mail as the hash', /"email":"[0-9a-f]{64}"/, '"email":"a@example.com"'],
    ['a plain phone as the hash', /"phone":"[0-9a-f]{64}"/, '"phone":"+46701234567"'],
    ['an e-mail as the key', /"event_id":"evt\d+"/, '"event_id":"a@example.com"'],
    ['an e-mail in a link', /"event_id":"evt\d+"/, '"event_id":"to=a%40example.com"'],
    ['a spaced phone in the key', /"event_id":"evt\d+"/, '"event_id":"won +46 70 123 45 67"'],
    ['a phone as the lead id', /"lead_id":"\d+"/, '"lead_id":"46701234567"'],
  ])('refuses %s', (_, from, to) => {
    const { request } = send(standard(), batch([result(1)]));
    const body = (request.body as string).replace(from, to);
    expect(body).not.toBe(request.body);
    expect(() => standard().hear({ ...request, body }, { asPage: null })).toThrow(
      'a plain e-mail address or phone number',
    );
  });

  it('writes the event sets of each list in its own form', () => {
    const speaker = standard();
    const items = [
      { id: 'crm:7500000000000000001', name: 'CRM' },
      { id: 'offline:7500000000000000101', name: 'Shop' },
    ];
    for (const cursor of [null, 'offline']) {
      const request = wire.operations.listConversions!.build(CTX, { cursor });
      const value = { items, nextCursor: null };
      const response = speaker.say(speaker.hear(request, { asPage: null }), {
        ok: true,
        value,
      });
      const parsed = wire.operations.listConversions!.parse(CTX, { cursor }, response);
      expect(parsed.ok && parsed.value.items).toEqual([items[cursor ? 1 : 0]]);
    }
  });
});

// ---------- broken speakers ----------

/** What a run through both sides finds wrong with a speaker; empty for a good one. */
function problems(make: MakeSpeaker, options: LeadOptions = {}): string[] {
  const out: string[] = [];
  const speaker = standard({ regionOf: thirds, ...options }, make);
  const { items, error } = read(speaker);
  if (error) out.push(`leads: ${error.code}`);
  if (ids(items).join() !== ids(LEADS).join()) out.push('not each lead once');
  for (const lead of LEADS) {
    const got = items.find((item) => item.id === lead.id);
    if (!got) continue;
    if (got.at !== lead.at) out.push('another time');
    if (got.adId === OUR_AD) out.push("our ad's id");
    if (JSON.stringify(got.fields) !== JSON.stringify(lead.fields)) out.push('other answers');
  }
  const results = [result(1), result(2), result(3)];
  const { request, sent } = send(speaker, batch(results));
  if (sent.length !== 3 || speaker.seen().events !== 3) out.push('an event is missing');
  const plain = (request.body as string).replace(/"[0-9a-f]{64}"/, '"a@example.com"');
  try {
    speaker.hear({ ...request, body: plain }, { asPage: null });
    out.push('a plain e-mail let through');
  } catch {
    // Refused, as it should be.
  }
  return [...new Set(out)];
}

describe('broken speakers are found', () => {
  /** The speaker with the text of each file changed. */
  const files =
    (change: (csv: string, heard: Heard) => string): MakeSpeaker =>
    (at, parts) => {
      const real = createTiktokSpeaker(at, parts);
      return {
        ...real,
        say: (heard, said) => {
          const response = real.say(heard, said);
          if (response.headers['content-type'] !== 'text/csv') return response;
          const csv = change(new TextDecoder().decode(response.body), heard);
          return { ...response, body: new TextEncoder().encode(csv) };
        },
      };
    };

  it('finds nothing wrong with the speaker', () => {
    expect(problems(createTiktokSpeaker)).toEqual([]);
  });

  let file = 0;
  it.each<[string, string, MakeSpeaker, LeadOptions?]>([
    [
      'a region left out',
      'not each lead once',
      files((csv) => (++file === 2 ? `${csv.split('\n')[0]}\n` : csv)),
    ],
    [
      'an answer without quotes',
      'leads: answer_unreadable',
      files((csv) => csv.replaceAll('"', '')),
    ],
    [
      'the time in the zone of the account',
      'another time',
      files((csv) => csv.replace(/ 02:(\d\d:\d\d)\(/g, ' 21:$1(')),
    ],
    ["our ad's id in ad_id", "our ad's id", createTiktokSpeaker, { creativeOf: (adId) => adId }],
    [
      'an event left out without a word',
      'an event is missing',
      (at, parts) => {
        const real = createTiktokSpeaker(at, parts);
        return {
          ...real,
          hear: (request, where) => {
            const heard = real.hear(request, where);
            const input = heard.input as { results?: Json[] };
            if (input.results) heard.input = { ...input, results: input.results.slice(1) };
            return heard;
          },
        };
      },
    ],
    [
      'a plain e-mail let through',
      'a plain e-mail let through',
      (at, parts) => {
        const real = createTiktokSpeaker(at, parts);
        return {
          ...real,
          hear: (request, where) => {
            const body = request.body as string | undefined;
            const hashed = body?.replace('a@example.com', 'a'.repeat(64));
            return real.hear(body === undefined ? request : { ...request, body: hashed! }, where);
          },
        };
      },
    ],
  ])('%s', (_, found, make, options) => {
    expect(problems(make, options)).toContain(found);
  });
});
