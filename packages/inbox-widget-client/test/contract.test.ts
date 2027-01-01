// @vitest-environment node
// The contract cases against the fake, the samples against the client's own rules, and the proof
// that the cases bite: a server changed in one point fails the case that guards it.
import { describe, expect, it } from 'vitest';
import { checkProfile, checkText } from '../src/input.ts';
import {
  CONTRACT_CASES,
  type ContractTarget,
  createFakeWidgetServer,
  type FakeWidgetServer,
  type Handle,
  INPUT_SAMPLES,
} from '../src/testing/index.ts';
import { MESSAGES_PATH, SESSION_PATH } from '../src/wire.ts';

describe('the contract against the fake', () => {
  // One server for all cases, as TWEMS05 has one real server.
  const fake = createFakeWidgetServer();

  it('has the 24 cases in order', () => {
    expect(CONTRACT_CASES.map((c) => c.id)).toEqual(
      Array.from({ length: 24 }, (_, i) => `W${String(i + 1).padStart(2, '0')}`),
    );
  });

  for (const c of CONTRACT_CASES) {
    it(`fake ${c.id}: ${c.title}`, async () => {
      await c.run(fake);
    });
  }
});

describe('the samples', () => {
  const accepts = (run: () => unknown) => {
    try {
      run();
      return true;
    } catch {
      return false;
    }
  };
  const all = [
    ...INPUT_SAMPLES.text.map((s) => ({ field: 'text' as const, ...s })),
    ...(['name', 'email', 'phone'] as const).flatMap((field) =>
      INPUT_SAMPLES[field].map((s) => ({ field, ...s })),
    ),
  ];

  it.each(all.map((s) => ({ ...s, shown: JSON.stringify(s.value).slice(0, 40) })))(
    'samples: $field $shown is ok: $ok',
    ({ field, value, ok }) => {
      expect(
        accepts(() => (field === 'text' ? checkText(value) : checkProfile({ [field]: value }))),
      ).toBe(ok);
    },
  );
});

// ---- servers changed in one point, by wrapping the fake's handle ----

type Mutant = (inner: Handle, fake: FakeWidgetServer) => Handle;
type Body = Record<string, unknown>;

const pathOf = (request: Request) => new URL(request.url).pathname;

/** The same answer with a changed JSON body. */
async function rewritten(response: Response, change: (body: Body) => Body): Promise<Response> {
  const body = change((await response.json()) as Body);
  return new Response(JSON.stringify(body), {
    status: response.status,
    headers: response.headers,
  });
}

const onSuccess =
  (path: string, method: string, change: (body: Body) => Body): Mutant =>
  (inner) =>
  async (request) => {
    const response = await inner(request);
    const hit = pathOf(request) === path && request.method === method && response.status === 200;
    return hit ? rewritten(response, change) : response;
  };

const onRefusal =
  (change: (response: Response, request: Request) => Promise<Response>): Mutant =>
  (inner) =>
  async (request) => {
    const response = await inner(request);
    return response.status === 401 ? change(response, request) : response;
  };

const limiterOf =
  (max: number, perMethod = false): Mutant =>
  (inner) => {
    const counts = new Map<string, number>();
    let fresh = 0;
    return async (request) => {
      if (pathOf(request) !== SESSION_PATH) return inner(request);
      const address = request.headers.get('x-forwarded-for') ?? '';
      const resume =
        request.method === 'POST' && 'token' in ((await request.clone().json()) as Body);
      // A preflight or a resume is counted here and no longer by the fake's own limiter.
      if (request.method !== 'OPTIONS' && !resume) return inner(request);
      const counted = perMethod ? `${address} ${request.method}` : address;
      const count = (counts.get(counted) ?? 0) + 1;
      counts.set(counted, count);
      if (count > max) return new Response('{}', { status: 429 });
      const headers = new Headers(request.headers);
      headers.set('x-forwarded-for', `192.0.2.${fresh++}`);
      return inner(new Request(request, { headers }));
    };
  };

/** A server that refuses what `refuses` says of a request's path and JSON body. */
const refusing =
  (refuses: (path: string, body: Body, request: Request) => boolean): Mutant =>
  (inner) =>
  async (request) => {
    const body =
      request.method === 'POST'
        ? await request
            .clone()
            .json()
            .catch(() => ({}))
        : {};
    return refuses(pathOf(request), body as Body, request)
      ? new Response('{"json":{"code":"UNAUTHENTICATED"}}', { status: 401 })
      : inner(request);
  };

const unitsOver = (value: unknown, most: number) =>
  typeof value === 'string' && value.trim().length > most;

const isStart = async (request: Request): Promise<boolean> =>
  request.method === 'POST' && (await request.clone().text()).startsWith('{"uploadStart"');

/** The same answer to an upload start with a changed body. */
const onStart =
  (change: (body: Body) => Body): Mutant =>
  (inner) =>
  async (request) => {
    const start = await isStart(request);
    const response = await inner(request);
    return start && response.status === 200 ? rewritten(response, change) : response;
  };

const MUTANTS: [string, string, Mutant][] = [
  [
    'a member renamed',
    'W01',
    onSuccess(SESSION_PATH, 'POST', ({ greeting, ...rest }) => ({ ...rest, welcome: greeting })),
  ],
  ['a member added', 'W01', onSuccess(SESSION_PATH, 'POST', (body) => ({ ...body, extra: 1 }))],
  [
    '12-hour tokens',
    'W01',
    onSuccess(SESSION_PATH, 'POST', (body) => ({
      ...body,
      expiresAt: new Date(Date.parse(body.expiresAt as string) - 12 * 3_600_000).toISOString(),
    })),
  ],
  [
    'a text limit of 1,000',
    'W06',
    (inner) => async (request) => {
      if (pathOf(request) === MESSAGES_PATH && request.method === 'POST') {
        const { text } = (await request.clone().json()) as { text?: string };
        if (typeof text === 'string' && text.trim().length > 1000) {
          return new Response('{"json":{"code":"UNAUTHENTICATED"}}', { status: 401 });
        }
      }
      return inner(request);
    },
  ],
  // Each of these stood in the fake until TWEMS05 ran the cases on the real routes.
  ['a text measured in UTF-16 units', 'W06', refusing((_path, body) => unitsOver(body.text, 2000))],
  ['a name measured in UTF-16 units', 'W07', refusing((_path, body) => unitsOver(body.name, 80))],
  [
    'a cursor measured in UTF-16 units',
    'W09',
    refusing((_path, _body, request) =>
      unitsOver(new URL(request.url).searchParams.get('after'), 200),
    ),
  ],
  [
    'a name measured after its spaces are joined',
    'W07',
    (inner) => async (request) => {
      if (pathOf(request) !== SESSION_PATH || request.method !== 'POST') return inner(request);
      const body = (await request.clone().json()) as Body;
      if (typeof body.name === 'string') body.name = body.name.replace(/\s+/g, ' ');
      const { url, method, headers } = request;
      return inner(new Request(url, { method, headers, body: JSON.stringify(body) }));
    },
  ],
  [
    'only a body that is called JSON',
    'W01',
    refusing(
      (_path, _body, request) =>
        request.method === 'POST' && request.headers.get('content-type') !== 'application/json',
    ),
  ],
  [
    'a refusal of what does not look like a token',
    'W04',
    refusing((_path, { token }) => typeof token === 'string' && !/^[\w.-]+$/.test(token)),
  ],
  [
    'one count for all visitors without an address',
    'W14',
    (inner) => (request) => {
      if (request.headers.has('x-forwarded-for')) return inner(request);
      const headers = new Headers(request.headers);
      headers.set('x-forwarded-for', '192.0.2.1');
      return inner(new Request(request, { headers }));
    },
  ],
  [
    'no cursor while there is no conversation',
    'W09',
    onSuccess(MESSAGES_PATH, 'GET', (body) =>
      (body.items as unknown[]).length === 0 ? { ...body, cursor: '' } : body,
    ),
  ],
  [
    'a text stored with its spaces joined',
    'W08',
    onSuccess(MESSAGES_PATH, 'GET', (body) => ({
      ...body,
      items: (body.items as { body: string }[]).map((item) => ({
        ...item,
        body: item.body.replace(/\s+/g, ' '),
      })),
    })),
  ],
  [
    'another name for after',
    'W10',
    (inner) => async (request) => {
      const url = new URL(request.url);
      if (!url.searchParams.has('after')) return inner(request);
      // This server knows the parameter as `since`, so `after` is a foreign one to it.
      url.searchParams.set('unknown', '1');
      return inner(new Request(url, request));
    },
  ],
  [
    'CORS headers on the 401',
    'W05',
    onRefusal(async (response, request) => {
      const headers = new Headers(response.headers);
      headers.set('access-control-allow-origin', request.headers.get('origin') ?? '*');
      return new Response(await response.text(), { status: 401, headers });
    }),
  ],
  [
    '403 instead of 401',
    'W05',
    onRefusal(
      async (response) =>
        new Response(await response.text(), { status: 403, headers: response.headers }),
    ),
  ],
  [
    'no retry-after',
    'W14',
    (inner) => async (request) => {
      const response = await inner(request);
      const headers = new Headers(response.headers);
      headers.delete('retry-after');
      return new Response(response.body, { status: response.status, headers });
    },
  ],
  [
    '50 items per list',
    'W13',
    onSuccess(MESSAGES_PATH, 'GET', (body) => ({
      ...body,
      items: (body.items as unknown[]).slice(0, 50),
    })),
  ],
  ['a limiter of 5 calls', 'W18', limiterOf(5)],
  ['a limiter of 100 calls', 'W18', limiterOf(100)],
  ['a limiter of 30 calls', 'W18', limiterOf(30)],
  ['a limiter that counts each method on its own', 'W18', limiterOf(20, true)],
  [
    'a resumed token that ends with the first one',
    'W02',
    (inner) => {
      const firstOf = new Map<string, string>();
      return async (request) => {
        if (pathOf(request) === MESSAGES_PATH) {
          const token = (request.headers.get('authorization') ?? '').replace('Bearer ', '');
          const headers = new Headers(request.headers);
          headers.set('authorization', `Bearer ${firstOf.get(token) ?? token}`);
          return inner(new Request(request, { headers }));
        }
        const given = ((await request.clone().json()) as { token?: string }).token;
        const response = await inner(request);
        const body = (await response.clone().json()) as { token: string; resumed: boolean };
        if (body.resumed && given !== undefined) {
          firstOf.set(body.token, firstOf.get(given) ?? given);
        }
        return response;
      };
    },
  ],
  [
    'a refused parameter that says so',
    'W05',
    onRefusal(async (response, request) =>
      new URL(request.url).search === ''
        ? response
        : new Response('{"json":{"code":"UNAUTHENTICATED","message":"unknown parameter"}}', {
            status: 401,
          }),
    ),
  ],
  [
    'an expired token that is told apart from a forged one',
    'W05',
    (inner) => {
      const issued = new Set<string>();
      return async (request) => {
        const response = await inner(request);
        if (pathOf(request) === SESSION_PATH && response.status === 200) {
          const { token } = (await response.clone().json()) as { token: string };
          issued.add(`Bearer ${token} ${request.headers.get('origin')}`);
        }
        const from = `${request.headers.get('authorization')} ${request.headers.get('origin')}`;
        const expired =
          response.status === 401 &&
          request.method === 'GET' &&
          new URL(request.url).search === '' &&
          issued.has(from);
        return expired
          ? new Response('{"json":{"code":"UNAUTHENTICATED","message":"expired"}}', { status: 401 })
          : response;
      };
    },
  ],
  [
    'a 200 that is no JSON',
    'W01',
    (inner) => async (request) => {
      const { status, headers } = await inner(request);
      return new Response('<html>', { status, headers });
    },
  ],
  [
    'a list that joins closed and open conversations',
    'W19',
    (inner) => {
      const seen = new Map<string, Map<string, unknown>>();
      return async (request) => {
        const response = await inner(request);
        const isList = pathOf(request) === MESSAGES_PATH && request.method === 'GET';
        if (!isList || response.status !== 200) return response;
        const token = request.headers.get('authorization') ?? '';
        const known = seen.get(token) ?? new Map<string, unknown>();
        seen.set(token, known);
        return rewritten(response, (body) => {
          for (const item of body.items as { id: string }[]) known.set(item.id, item);
          const all = !new URL(request.url).searchParams.has('after');
          return all ? { ...body, items: [...known.values()] } : body;
        });
      };
    },
  ],
  [
    'a list that starts a session when it is asked after a cursor',
    'W20',
    (inner, fake) => async (request) => {
      if (request.method === 'GET' && new URL(request.url).searchParams.has('after')) {
        const headers = { origin: request.headers.get('origin') ?? '' };
        const body = JSON.stringify({ key: fake.key });
        await inner(new Request(`${fake.base}${SESSION_PATH}`, { method: 'POST', headers, body }));
      }
      return inner(request);
    },
  ],
  ['an upload that names its type', 'W21', onStart((body) => ({ ...body, type: 'text/plain' }))],
  [
    'a link of an hour',
    'W21',
    onStart((body) => ({
      ...body,
      expiresAt: new Date(Date.parse(body.expiresAt as string) + 3_000_000).toISOString(),
    })),
  ],
  [
    'a store that takes a second PUT',
    'W21',
    (inner) => {
      const done = new Set<string>();
      return async (request) => {
        const answer = await inner(request);
        if (request.method !== 'PUT') return answer;
        if (answer.status === 200) done.add(request.url);
        return done.has(request.url) ? new Response(null, { status: 200 }) : answer;
      };
    },
  ],
  [
    'an upload start that is refused readably',
    'W21',
    (inner) => async (request) => {
      const start = await isStart(request);
      const answer = await inner(request);
      if (!start || answer.status !== 401) return answer;
      return new Response('{"json":{"code":"BAD_REQUEST"}}', { status: 400 });
    },
  ],
  [
    'four unfinished uploads',
    'W22',
    (inner) => {
      let refusals = 0;
      return async (request) => {
        const start = await isStart(request);
        const answer = await inner(request);
        if (!start || answer.status !== 401 || refusals++ > 0) return answer;
        const upload = { url: '/x', method: 'PUT', headers: {} };
        const expiresAt = new Date().toISOString();
        return new Response(JSON.stringify({ fileId: crypto.randomUUID(), upload, expiresAt }));
      };
    },
  ],
  [
    'a place that is never free again',
    'W22',
    (inner) => {
      let starts = 0;
      return async (request) =>
        (await isStart(request)) && ++starts > 5
          ? new Response('{"json":{"code":"UNAUTHENTICATED"}}', { status: 401 })
          : inner(request);
    },
  ],
  [
    'a file that is sent twice',
    'W23',
    (inner) => {
      const answers = new Map<string, string>();
      return async (request) => {
        const token = request.headers.get('authorization') ?? '';
        const text = request.method === 'POST' ? await request.clone().text() : '';
        const answer = await inner(request);
        if (!text.includes('"fileId"')) return answer;
        const before = answers.get(token + text);
        if (before !== undefined) return new Response(before);
        if (answer.status === 200) answers.set(token + text, await answer.clone().text());
        return answer;
      };
    },
  ],
  [
    'a list that tells of files',
    'W23',
    onSuccess(MESSAGES_PATH, 'GET', (body) => ({
      ...body,
      items: (body.items as { body: string }[]).map((item) => ({
        ...item,
        body: item.body === '' ? '[file]' : item.body,
      })),
    })),
  ],
  [
    'a closed chat that answers like a refusal',
    'W24',
    (inner) => async (request) => {
      const answer = await inner(request);
      if (answer.status !== 403) return answer;
      return new Response('{"json":{"code":"UNAUTHENTICATED"}}', { status: 401 });
    },
  ],
  [
    'a closed chat a page on another site cannot read',
    'W24',
    (inner) => async (request) => {
      const answer = await inner(request);
      return answer.status === 403 ? new Response(answer.body, { status: 403 }) : answer;
    },
  ],
  [
    'a closed chat that still takes a message',
    'W24',
    (inner, fake) => async (request) => {
      const again = request.clone();
      const text = request.method === 'POST' ? await request.clone().text() : '';
      const answer = await inner(request);
      if (answer.status !== 403 || !text.includes('"text"')) return answer;
      await fake.setOpen(true);
      const taken = await inner(again);
      await fake.setOpen(false);
      return taken;
    },
  ],
];

describe('the cases bite', () => {
  const runAgainst = async (id: string, mutant: Mutant) => {
    const fake = createFakeWidgetServer();
    const target: ContractTarget = { ...fake, handle: mutant(fake.handle, fake) };
    const found = CONTRACT_CASES.find((c) => c.id === id);
    if (!found) throw new TypeError(`no case ${id}`);
    await found.run(target);
  };

  it.each(MUTANTS)('bite: %s fails %s', async (_name, id, mutant) => {
    // A plain Error is a broken expectation; a TypeError would be a broken test.
    await expect(runAgainst(id, mutant)).rejects.toThrow(/^expected /);
  });

  it.each([...new Set(MUTANTS.map(([, id]) => id))])(
    'bite: the unchanged fake passes %s through a wrapper',
    async (id) => {
      await runAgainst(id, (inner) => (request) => inner(request));
    },
  );
});

describe('the counters of a correct server', () => {
  it.each([
    ['W14', 5],
    ['W15', 2],
    ['W18', 12],
  ])('%s passes when the window turns over after %i calls', async (id, turn) => {
    let now = 0;
    let calls = 0;
    const fake = createFakeWidgetServer({ now: () => now });
    const handle: Handle = async (request) => {
      if (++calls === turn + 1) now += 3_600_000;
      return fake.handle(request);
    };
    await CONTRACT_CASES.find((c) => c.id === id)?.run({ ...fake, handle });
    expect(calls).toBeGreaterThan(turn);
  });
});

describe('the switches of the fake', () => {
  async function started() {
    const fake = createFakeWidgetServer();
    const call = (method: string, path: string, token?: string, body?: unknown) =>
      fake.handle(
        new Request(`${fake.base}${path}`, {
          method,
          headers: {
            origin: fake.site,
            'content-type': 'application/json',
            ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
    const response = await call('POST', SESSION_PATH, undefined, { key: fake.key });
    const { token } = (await response.json()) as { token: string };
    return { fake, call, token };
  }

  it('offline: calls fail and nothing happens', async () => {
    const { fake, call, token } = await started();
    fake.setOffline(true);
    await expect(call('POST', MESSAGES_PATH, token, { text: 'hi' })).rejects.toThrow(TypeError);
    expect(fake.messages()).toEqual([]);
    fake.setOffline(false);
    expect((await call('GET', MESSAGES_PATH, token)).status).toBe(200);
  });

  it('a lost answer: the message is stored and listed once', async () => {
    const { fake, call, token } = await started();
    fake.loseNextPostAnswer();
    await expect(call('POST', MESSAGES_PATH, token, { text: 'hi' })).rejects.toThrow(TypeError);
    const list = (await (await call('GET', MESSAGES_PATH, token)).json()) as { items: unknown[] };
    expect(list.items).toHaveLength(1);
    expect((await call('POST', MESSAGES_PATH, token, { text: 'two' })).status).toBe(200);
  });

  it('a fault: a 5xx without CORS headers, then well again', async () => {
    const { fake, call, token } = await started();
    fake.answerWith(503);
    const response = await call('GET', MESSAGES_PATH, token);
    expect(response.status).toBe(503);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    fake.answerWith(null);
    expect((await call('GET', MESSAGES_PATH, token)).status).toBe(200);
  });

  it('a revoked session: refused on messages and not resumed', async () => {
    const { fake, call, token } = await started();
    fake.revoke(token);
    expect((await call('GET', MESSAGES_PATH, token)).status).toBe(401);
    const next = await call('POST', SESSION_PATH, undefined, { key: fake.key, token });
    expect(await next.json()).toMatchObject({ resumed: false });
  });
});
