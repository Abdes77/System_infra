// The kit of the sources, tested on itself: the made-up source passes every case, each broken one
// is caught by the case it breaks, for the reason it was made for, and the kit's own parts (the
// faults, the judge of requests, the counting, the clock) do what they say.
import { readFileSync, rmSync } from 'node:fs';
import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { callConnector } from '../../../src/connectors/index.ts';
import { getIntakeSource, intakeSources } from '../../../src/intake/sources/index.ts';
import { startFakeVendor } from '../../connectors/oauth-fake.ts';
import { BREAKERS, type Breaker, EXTRA_BREAKERS } from './breakers.ts';
import { BREAKER_CASES, SOURCE_CASES } from './cases.ts';
import { type AnyCaseId, EXTRA_BREAKER_CASES, EXTRA_CASES } from './cases-extra.ts';
import { sample, sampleFake, sampleWith } from './fakes/sample.ts';
import {
  badRequest,
  type Fault,
  Figures,
  faults,
  figuresFile,
  kitClock,
  prepareKit,
  repeatedIn,
  runCase,
  SourceCaseError,
  type SourceFake,
  type StartedSource,
  sourceCases,
  startSource,
  writeFigures,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

sourceCases(sample, sampleFake);

describe('kit breakers', () => {
  beforeAll(prepareKit, 60_000);

  async function caught(id: string, breaks: AnyCaseId, breaker: Breaker): Promise<void> {
    const { source, fake, because, figure } = breaker;
    const figures = new Figures();
    try {
      await runCase(breaks, source, fake, figures);
    } catch (error) {
      if (!(error instanceof SourceCaseError) || error.caseId !== breaks) throw error;
      expect(error.message).toMatch(because);
      if (figure !== undefined) expect(figures.counts[figure]).toBeGreaterThan(0);
      return;
    }
    throw new Error(`${breaks} passes with ${id}`);
  }

  it.each(BREAKER_CASES)('[$id] is caught by $breaks', ({ id, breaks }) =>
    caught(id, breaks, BREAKERS[id]),
  );
  it.each(EXTRA_BREAKER_CASES)('[$id] is caught by the extra case $breaks', ({ id, breaks }) =>
    caught(id, breaks, EXTRA_BREAKERS[id]),
  );
});

describe('kit harness', () => {
  beforeAll(prepareKit, 60_000);

  /** Runs `work` on a started sample, for the entry with this number. */
  async function on<T>(work: (s: StartedSource) => Promise<T>, entry = 0): Promise<T> {
    const s = await startSource(sample, sampleFake, { entry: sampleFake.entries[entry] });
    try {
      return await work(s);
    } finally {
      await s.close();
    }
  }

  /** One operation of the sample through `callConnector`, without the runner. */
  const call = (s: StartedSource, operation: string, input = {}) =>
    callConnector(s.db, s.actor, {
      connectionId: s.connectionId,
      operation,
      input,
      source: 'test',
      features: s.features,
    });
  const people = { object: 'people', limit: 3, areas: 'north,south' };
  const [first] = sampleFake.objects;
  if (first === undefined) throw new Error('the sample has no object');

  it('has unique ids, a breaker for every case, and only known cases broken', () => {
    const cases = SOURCE_CASES.map((c) => c.id);
    expect(new Set(cases).size).toBe(cases.length);
    expect(new Set(BREAKER_CASES.map((b) => b.id)).size).toBe(BREAKER_CASES.length);
    expect(new Set(BREAKER_CASES.map((b) => b.breaks))).toEqual(new Set(cases));
    expect(Object.keys(BREAKERS).sort()).toEqual(BREAKER_CASES.map((b) => b.id).sort());
    for (const { id, breaks, needsRunner } of BREAKER_CASES) {
      expect([id, needsRunner]).toEqual([
        id,
        SOURCE_CASES.find((c) => c.id === breaks)?.needsRunner,
      ]);
    }
  });

  it('holds the same for the extra cases, whose ids are none of the first list', () => {
    const cases = EXTRA_CASES.map((c) => c.id);
    const both = [...SOURCE_CASES.map((c) => c.id), ...cases];
    expect(new Set(both).size).toBe(both.length);
    const ids = [...BREAKER_CASES, ...EXTRA_BREAKER_CASES].map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(EXTRA_BREAKER_CASES.map((b) => b.breaks))).toEqual(new Set(cases));
    expect(Object.keys(EXTRA_BREAKERS).sort()).toEqual(EXTRA_BREAKER_CASES.map((b) => b.id).sort());
  });

  it('registers the sample and none of the broken sources', () => {
    expect(getIntakeSource('sample')).toBe(sample);
    expect(intakeSources().filter((s) => s.key === 'sample')).toHaveLength(1);
    for (const { source } of [...Object.values(BREAKERS), ...Object.values(EXTRA_BREAKERS)]) {
      expect(intakeSources()).not.toContain(source);
    }
  });

  it('passes an error that is not about the source on as it is', async () => {
    const mine = new Error('of the test');
    const fake: SourceFake = {
      ...sampleFake,
      world: () => {
        throw mine;
      },
    };
    await expect(runCase('complete', sample, fake)).rejects.toBe(mine);
  });

  it('a wrong source is a SourceCaseError with its case', async () => {
    const source = { ...sample, pace: { ...sample.pace, timeoutMs: 1 } };
    await expect(runCase('policies', source, sampleFake)).rejects.toMatchObject({
      name: 'SourceCaseError',
      caseId: 'policies',
    });
  });

  it('reads the sample through the gate with a pasted token and with a signed-in one', async () => {
    for (const entry of [0, 1]) {
      await on(async (s) => {
        const answer = await call(s, 'import_page', people);
        expect(answer).toMatchObject({ ok: true, status: 200 });
        const { items } = (answer.ok ? answer.output : {}) as { items: { id: string }[] };
        expect(items.map((row) => row.id)).toEqual(['p1', 'p2', 'p3']);
        expect(s.requests.map((r) => r.path)).toEqual(['/v1/people']);
        expect(Object.keys(s.planted)).toEqual(
          entry === 0 ? ['token'] : ['oauthAccessToken', 'oauthRefreshToken'],
        );
        expect(s.requests[0]?.headers.authorization).toBe(
          `Bearer ${s.planted.token ?? s.planted.oauthAccessToken}`,
        );
        expect(s.badRequests()).toEqual([]);
      }, entry);
    }
  });

  it('makes every fault arrive as what it is named for', async () => {
    const tried: [string, Fault, object][] = [
      ['401', faults.status(401), { ok: false, code: 'http_401', status: 401 }],
      ['hang', faults.hang(), { ok: false, code: 'timeout', transient: true }],
      ['cut', faults.cutTransfer(), { ok: false, code: 'connect_failed', transient: true }],
      ['large', faults.tooLargeOver(sampleFake, 2), { ok: false, code: 'response_too_large' }],
      ['not large', faults.tooLargeOver(sampleFake, 3), { ok: true, output: { mark: null } }],
      ['half', faults.halfText(), { ok: true, output: { error: 'bad_answer' } }],
      ['html', faults.notJson(), { ok: true, output: { error: 'bad_answer' } }],
      ['deep', faults.deep(sampleFake, first), { ok: true, output: { error: 'bad_answer' } }],
      ['204', faults.empty(204), { ok: true, status: 204, output: { items: [], next: null } }],
      ['304', faults.empty(304), { ok: true, status: 304, output: { items: [], next: null } }],
      ['empty 200', faults.empty(200), { ok: true, output: { error: 'bad_answer' } }],
      [
        'no rows',
        faults.edit(sampleFake, { noRows: true, next: '1001' }),
        { ok: true, output: { items: [], next: '1001' } },
      ],
    ];
    await on(async (s) => {
      for (const [name, fault, want] of tried) {
        s.fault = fault;
        s.timeoutMs = name === 'hang' ? 300 : null;
        expect([name, await call(s, 'import_page', people)]).toMatchObject([name, want]);
      }
    });
  });

  it('writes 10,000 levels into a good answer', async () => {
    await on(async (s) => {
      let body = '';
      s.fault = async (req, real) => {
        const reply = await faults.deep(sampleFake, first)(req, real);
        body = 'hang' in reply ? '' : String(reply.body);
        return reply;
      };
      await call(s, 'import_page', people);
      expect(body).toContain(`"note":${'['.repeat(10_000)}${']'.repeat(10_000)}`);
      expect(body.match(/"note"/g)).toHaveLength(3);
      expect(body).toContain('"note":"about Bo"');
    });
  });

  it('echoes planted values in the forms the gate cleans, and the gate cleans them', async () => {
    for (const entry of [0, 1]) {
      await on(async (s) => {
        const values = Object.values(s.planted);
        const sent: string[] = [];
        const echo = faults.echo(sampleFake, values);
        s.fault = async (req, real) => {
          const reply = await echo(req, real);
          if (!('hang' in reply)) sent.push(JSON.stringify(reply.headers), String(reply.body));
          return reply;
        };
        const text = JSON.stringify(await call(s, 'import_page', people));
        for (const value of values) {
          const json = JSON.stringify(value).slice(1, -1);
          expect(sent[1]).toContain(encodeURIComponent(value));
          expect(sent[1]).toContain(json);
          expect(sent[1]).toContain(json.replaceAll('/', '\\/'));
          expect(sent[0]).toContain(json);
          expect(text).not.toContain(json);
          expect(text).not.toContain(encodeURIComponent(value));
        }
        expect(text).toContain('about Ada [secret]');
      }, entry);
    }
  });

  it('tells reading from everything else', () => {
    const fake: SourceFake = {
      ...sampleFake,
      posts: [{ path: '/v1/query', allows: (body) => body === '{"q":"all"}' }],
    };
    const base = 'https://api.sample.example.test/v1';
    const why = (method: string, url: string, body = '') => badRequest(fake, { method, url, body });
    expect(why('GET', `${base}/people?limit=3`)).toBeNull();
    expect(why('GET', `${base}/objects/people/fields`)).toBeNull();
    expect(why('POST', `${base}/query`, '{"q":"all"}')).toBeNull();
    expect(why('POST', `${base}/query`, '{"q":"delete"}')).toContain('POST that is not allowed');
    expect(why('POST', `${base}/people`)).toContain('POST that is not allowed');
    for (const method of ['PUT', 'PATCH', 'DELETE', 'HEAD']) {
      expect(why(method, `${base}/people`)).toBe(`is a ${method}`);
    }
    expect(why('GET', `${base}/people`, 'x')).toBe('is a GET with a body');
    expect(why('GET', `${base}/objects/../../admin/fields`)).toBe('asks for /admin/fields');
    expect(why('GET', `${base}/people/p1`)).toBe('asks for /v1/people/p1');
    expect(why('GET', 'https://foreign.example.test/v1/people')).toContain('foreign.example.test');
    expect(why('GET', 'http://api.sample.example.test/v1/people')).toBe('is not plain https');
    expect(why('GET', 'https://a:b@api.sample.example.test/v1/people')).toBe('is not plain https');
    expect(why('GET', `${base}/people#x`)).toContain('fragment');
    expect(why('GET', `${base}/people?a=x\r\ny`)).toContain('control character');
    expect(why('GET', 'people')).toBe('has no address');
    const headers = { 'x-filter': 'x\r\nx-sent-by: attacker' };
    const split = { method: 'GET', url: `${base}/people`, body: '', headers };
    expect(badRequest(fake, split)).toBe('has a line break in a header');
  });

  it('writes down a request the gate refuses, and counts it as bad', async () => {
    const { source, fake } = BREAKERS['follows-next'];
    const s = await startSource(source, fake);
    try {
      const cursor = 'https://foreign.example.test/v1/people';
      const answer = await call(s, 'import_page', { ...people, cursor });
      expect(answer).toMatchObject({ ok: false, code: 'host_not_allowed' });
      expect(s.requests).toEqual([]);
      expect(s.handed).toMatchObject([{ url: cursor, sent: false }]);
      expect(s.badRequests()).toEqual(['a request goes to the host foreign.example.test']);
    } finally {
      await s.close();
    }
  });

  it('judges an import_* operation the source does not name', async () => {
    const { source, fake } = sampleWith({
      connector: (def) => ({
        operations: def.operations.flatMap((op) =>
          op.key !== 'import_users'
            ? [op]
            : [
                op,
                {
                  ...op,
                  key: 'import_purge',
                  build: (connection, input) => ({
                    ...op.build(connection, input),
                    method: 'DELETE',
                  }),
                },
              ],
        ),
      }),
    });
    expect(source.operations).not.toContain('import_purge');
    await expect(runCase('only-reading-operations', source, fake)).rejects.toThrow(
      /the fake has no sample input for import_purge/,
    );
    const inputs = { ...fake.inputs, import_purge: [{}] };
    await expect(runCase('only-reading-operations', source, { ...fake, inputs })).rejects.toThrow(
      /import_purge of sample_\d+ builds a request that is a DELETE/,
    );
  });

  it('refuses a fake that leaves the cells of a column unwritten', async () => {
    const bare = { ...first, rows: first.rows.map(({ id, changedAt }) => ({ id, changedAt })) };
    const objects = [bare, ...sampleFake.objects.slice(1)];
    await expect(runCase('complete', sample, { ...sampleFake, objects })).rejects.toThrow(
      /the fake writes no cell of people in id,name,note/,
    );
  });

  const REASON = 'the vendor has no fields a customer can add';
  /** The sample's fake with `fixedFields` on `people`. */
  const declaring = (fixedFields: string): SourceFake => ({
    ...sampleFake,
    objects: [{ ...first, fixedFields }, ...sampleFake.objects.slice(1)],
  });
  /**
   * A copy of the fake in which `people` gets no new field. After the change, `edit` rewrites each
   * page of its list of fields.
   */
  const unmoved = (fake: SourceFake, edit?: (items: JsonObject[]) => JsonObject[]): SourceFake => ({
    ...fake,
    world: () => {
      const world = fake.world();
      let changed = false;
      return {
        ...world,
        addField(object) {
          if (object === 'people') changed = true;
          else world.addField(object);
        },
        async answer(req, tokens) {
          const reply = await world.answer(req, tokens);
          if (!changed || !edit || req.path !== '/v1/objects/people/fields') return reply;
          if (!('body' in reply)) return reply;
          const body = JSON.parse(String(reply.body)) as { items: JsonObject[] };
          return { ...reply, body: JSON.stringify({ ...body, items: edit(body.items) }) };
        },
      };
    },
  });

  it('passes an object that declares fixedFields, and notes the reason', async () => {
    const note = await runCase('same-columns', sample, unmoved(declaring(REASON)));
    expect(note).toBe(`fixed fields: people: ${REASON}`);
  });

  it('fails an object that declares fixedFields while its list grows', async () => {
    await expect(runCase('same-columns', sample, declaring(REASON))).rejects.toThrow(
      /the list of fields of people changes, though the fake says fixedFields/,
    );
  });

  it('fails a fixedFields list whose field changes its label, its type or its place only', async () => {
    const edits = [
      (items: JsonObject[]) =>
        items.map((f) => (f.key === 'name' ? { ...f, title: 'Full name' } : f)),
      (items: JsonObject[]) =>
        items.map((f) => (f.key === 'name' ? { ...f, type: 'longText' } : f)),
      (items: JsonObject[]) => [...items].reverse(),
    ];
    for (const edit of edits) {
      const fake = unmoved(declaring(REASON), edit);
      await expect(runCase('same-columns', sample, fake)).rejects.toThrow(
        /the list of fields of people changes, though the fake says fixedFields/,
      );
    }
  });

  it('fails a blank fixedFields reason', async () => {
    for (const blank of ['', ' \n ']) {
      await expect(runCase('same-columns', sample, unmoved(declaring(blank)))).rejects.toThrow(
        /fixedFields of people gives no reason/,
      );
    }
  });

  it('still fails an object without fixedFields whose list does not grow', async () => {
    await expect(runCase('same-columns', sample, unmoved(sampleFake))).rejects.toThrow(
      /the list of fields of people does not show the added field/,
    );
  });

  it('spoils one request only, also when it never reaches the vendor', async () => {
    await on(async (s) => {
      s.once = { fault: faults.hang(), timeoutMs: 1 };
      expect(await call(s, 'import_page', people)).toMatchObject({ ok: false, code: 'timeout' });
      expect(await call(s, 'import_page', people)).toMatchObject({ ok: true, status: 200 });
    });
  });

  it('counts ids committed more than once, each once', () => {
    const log = ['a', 'b', 'a', 'c', 'a', 'c'].map((id, i) => ({ page: i, id }));
    expect(repeatedIn(log)).toEqual(['a', 'c']);
    expect(repeatedIn(log.slice(0, 2))).toEqual([]);
  });

  it('writes figures that nobody counted as null, never as 0', () => {
    const figures = new Figures();
    figures.add('rows', 2);
    figures.add('rows', 3);
    figures.add('missing', 0);
    writeFigures('kit_harness', figures);
    const file = figuresFile('kit_harness');
    const read = JSON.parse(readFileSync(file, 'utf8'));
    rmSync(file);
    expect(read).toMatchObject({ rows: 5, missing: 0, repeated: null, found: null, notes: {} });
  });

  it('has a clock that only moves when it is told to, or by a request', async () => {
    const clock = kitClock(1_000);
    expect(clock.now().getTime()).toBe(1_000);
    await clock.sleep(500);
    clock.advance(86_400_000);
    expect(clock.now().getTime()).toBe(86_401_500);
    await on(async (s) => {
      const before = s.clock.now().getTime();
      await call(s, 'import_account');
      expect(s.clock.now().getTime() - before).toBe(200);
    });
  });

  it('the fake vendor answers its own list in pages, and moves rows as told', async () => {
    await on(async (s) => {
      const read = async (operation: string, input: object) => {
        const answer = await call(s, operation, input);
        if (!answer.ok) return { ids: [answer.code], next: null };
        const { items, next } = answer.output as { items: { id: string }[]; next: string | null };
        return { ids: items.map((row) => row.id), next };
      };
      const one = await read('import_page', people);
      expect(await read('import_page', { ...people, cursor: one.next })).toMatchObject({
        ids: ['p4', 'p5', 'p6'],
      });
      s.world.expireCursors();
      expect(await read('import_page', { ...people, cursor: one.next })).toMatchObject({
        ids: ['http_400'],
      });
      s.world.deleteRow('visits', 'v1');
      const start = { start: 2, limit: 4 };
      expect(await read('import_page_by_start', start)).toMatchObject({
        ids: ['v4', 'v5', 'v6', 'v7'],
      });
      s.world.deleteRow('files', 'f1');
      expect(await read('import_files', { start: 0, limit: 2 })).toMatchObject({
        ids: ['f2', 'f3'],
      });
      s.world.change('orders');
      const orders = { object: 'orders', limit: 3, mark: 'm0-0' };
      expect(await read('import_page', orders)).toMatchObject({ ids: ['o2', 'o5'] });
      s.world.expireMarks();
      expect(await read('import_page', orders)).toMatchObject({ ids: ['http_410'] });
      s.world.addField('people');
      const fields = await call(s, 'import_fields', { object: 'people' });
      expect(fields).toMatchObject({ ok: true, output: { items: [{ key: 'added' }, {}, {}] } });
    });
  });

  it('the OAuth fake answers a path it does not know with 404, or by the handler given', async () => {
    const asked = async (other?: Parameters<typeof startFakeVendor>[0]['other']) => {
      const vendor = await startFakeVendor({
        host: 'id.kit.example.test',
        ...(other && { other }),
      });
      try {
        const url = 'https://id.kit.example.test/v1/people';
        const policy = { hosts: ['id.kit.example.test'] };
        const res = await vendor.gate.request({ method: 'GET', url }, policy);
        const me = await vendor.gate.request(
          { method: 'GET', url: 'https://id.kit.example.test/api/me' },
          policy,
        );
        return [res.status, Buffer.from(res.body).toString('utf8'), me.status];
      } finally {
        await vendor.close();
      }
    };
    expect(await asked()).toEqual([404, '{"error":"not_found"}', 401]);
    expect(await asked((req) => ({ status: 200, body: req.path }))).toEqual([
      200,
      '/v1/people',
      401,
    ]);
  });
});

describe('cursor names', () => {
  beforeAll(prepareKit, 60_000);

  const REASON = 'the vendor names its token so';
  /**
   * The sample, but its people and orders go on by `offset`, whose value `write` makes of the
   * vendor's cursor; `more` is sent beside it. The vendor takes both back before it answers.
   */
  function byOffset(
    cursorNames: SourceFake['cursorNames'],
    write: (cursor: string) => string = (cursor) => cursor,
    more = '',
  ) {
    const given = new Map<string, string>();
    const made = sampleWith({
      operations: {
        import_page: (op) => ({
          build(connection, input) {
            const request = op.build(connection, input);
            const url = request.url.replace(/([?&])cursor=([^&]+)/, (_all, sign, cursor) => {
              const value = write(cursor);
              given.set(value, cursor);
              return `${sign}offset=${value}${more}`;
            });
            return { ...request, url };
          },
        }),
      },
    });
    const world = () => {
      const plain = made.fake.world();
      return {
        ...plain,
        answer(req: Parameters<typeof plain.answer>[0], tokens: ReadonlySet<string>) {
          const { offset, start: _start, ...query } = req.query;
          if (offset === undefined) return plain.answer(req, tokens);
          const cursor = given.get(offset) ?? '';
          return plain.answer({ ...req, query: { ...query, cursor } }, tokens);
        },
      };
    };
    return {
      source: made.source,
      fake: { ...made.fake, world, ...(cursorNames && { cursorNames }) },
    };
  }
  const judged = ({ source, fake }: ReturnType<typeof byOffset>) =>
    runCase('row-deleted', source, fake);

  it('passes a declared name that carries a token, and notes the reason', async () => {
    expect(await judged(byOffset({ offset: REASON }))).toBe(`offset is a cursor: ${REASON}`);
  });

  it('puts the reason beside the note of a vendor without any list by offset', async () => {
    const { source, fake } = byOffset({ offset: REASON });
    const { files: _files, ...rest } = source;
    const { files: _known, offsetLists: _lists, ...vendor } = fake;
    const objects = fake.objects.filter((o) => o.paging === 'cursor');
    expect(await judged({ source: rest, fake: { ...vendor, objects } })).toBe(
      'the vendor has no list read by offset, and no request asks for one; ' +
        `offset is a cursor: ${REASON}`,
    );
  });

  it('fails a declared name that carries a plain number, on any page', async () => {
    const why = /people is read by a number in offset, which the fake calls a cursor/;
    let n = 40;
    const count = () => {
      n += 1;
      return String(n);
    };
    await expect(judged(byOffset({ offset: REASON }, count))).rejects.toThrow(why);
    // The first cursor is a token, the second a number.
    const late = (cursor: string) => {
      n += 1;
      return n % 2 === 0 ? cursor : String(n);
    };
    n = 41;
    await expect(judged(byOffset({ offset: REASON }, late))).rejects.toThrow(
      /people is read by a number in offset/,
    );
    // The same number in percent signs.
    const coded = () => `%3${count().at(-1)}`;
    await expect(judged(byOffset({ offset: REASON }, coded))).rejects.toThrow(why);
  });

  it('fails a blank reason', async () => {
    for (const blank of ['', ' \n ']) {
      await expect(judged(byOffset({ offset: blank }))).rejects.toThrow(
        /cursorNames gives no reason for offset/,
      );
    }
  });

  it('fails a name that is not declared, with or without another that is', async () => {
    const why = /people is read by offset, the fake does not name it as read by offset/;
    await expect(judged(byOffset(undefined))).rejects.toThrow(why);
    await expect(judged(byOffset({ start: REASON }))).rejects.toThrow(why);
  });

  it('fails an undeclared start beside a declared offset', async () => {
    await expect(
      judged(byOffset({ offset: REASON }, (cursor) => cursor, '&start=x7')),
    ).rejects.toThrow(/people is read by start, the fake does not name it as read by offset/);
  });

  it('judges the lists as well as the objects', async () => {
    const { offsetLists: _lists, ...fake } = sampleFake;
    await expect(
      runCase('row-deleted', sample, { ...fake, cursorNames: { start: REASON } }),
    ).rejects.toThrow(/the list of files is read by a number in start, which the fake calls/);
  });
});
