// The code every adapter shares (docs/design/part-37.md M2): how each failure of `callConnector`
// maps to an `IntegrationError`, `upsertByEmailOrPhone` against a scripted connection (every call
// it makes, in order), `splitPrefixed` and `stringify`. The same code through the real gate and the
// fake vendors is in `registry.test.ts`.
import type { Json, JsonObject } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { normalizeEmailKey, normalizePhoneKey } from '../../src/address-keys.ts';
import type { ConnectorCallResult } from '../../src/connectors/index.ts';
import * as inbox from '../../src/inbox/leads-resolve.ts';
import {
  type AdapterConnection,
  IntegrationError,
  type PushPayload,
} from '../../src/integrations/adapter.ts';
import {
  type EmailOrPhoneOps,
  failureOf,
  outputOf,
  splitPrefixed,
  stringify,
  upsertByEmailOrPhone,
} from '../../src/integrations/common.ts';

type Failure = Extract<ConnectorCallResult, { ok: false }>;

const failed = (code: string, extra: Partial<Failure> = {}): Failure => ({
  ok: false,
  code,
  ms: 3,
  transient: false,
  ...extra,
});

describe('failureOf', () => {
  it('makes every refusal of callConnector lasting, with its code', () => {
    for (const code of [
      'connection_missing',
      'connection_disabled',
      'connector_off',
      'secrets_unavailable',
      'invalid_input',
      'self_host',
      'host_not_allowed',
      'address_not_public',
      'ip_literal',
    ]) {
      const error = failureOf(failed(code));
      expect(error).toBeInstanceOf(IntegrationError);
      expect(error).toMatchObject({ code, lasting: true, retryAfterSeconds: null });
    }
  });

  it('makes a transient failure of the gate passing', () => {
    for (const code of ['timeout', 'connect_failed', 'dns_failed']) {
      expect(failureOf(failed(code, { transient: true }))).toMatchObject({
        code,
        lasting: false,
        retryAfterSeconds: null,
      });
    }
  });

  it('makes 408, 429 and 5xx passing, with the retry-after callConnector read', () => {
    expect(failureOf(failed('http_408', { status: 408 }))).toMatchObject({
      code: 'http_408',
      lasting: false,
      retryAfterSeconds: null,
    });
    expect(
      failureOf(failed('http_429', { status: 429, transient: true, retryAfterSeconds: 120 })),
    ).toMatchObject({ code: 'http_429', lasting: false, retryAfterSeconds: 120 });
    expect(failureOf(failed('http_429', { status: 429, transient: true }))).toMatchObject({
      lasting: false,
      retryAfterSeconds: null,
    });
    for (const status of [500, 502, 503, 504]) {
      expect(
        failureOf(failed(`http_${status}`, { status, transient: true, retryAfterSeconds: 7 })),
      ).toMatchObject({ code: `http_${status}`, lasting: false, retryAfterSeconds: 7 });
    }
  });

  it('makes 401, 403, 404, 409 and 422 lasting with that code and no wait', () => {
    for (const status of [400, 401, 403, 404, 409, 410, 422]) {
      expect(failureOf(failed(`http_${status}`, { status, retryAfterSeconds: 30 }))).toMatchObject({
        code: `http_${status}`,
        lasting: true,
        retryAfterSeconds: null,
      });
    }
  });

  it("carries only the code in the error's message", () => {
    const error = failureOf(failed('http_422', { status: 422 }));
    expect(error.message).toBe('integration push failed: http_422');
    expect(error.name).toBe('IntegrationError');
  });

  it('outputOf gives the output of a success and throws the failure of a failed call', () => {
    expect(outputOf({ ok: true, status: 200, output: { id: 'x' }, ms: 1 })).toEqual({ id: 'x' });
    expect(() => outputOf(failed('http_401', { status: 401 }))).toThrow(IntegrationError);
  });
});

describe('stringify and splitPrefixed', () => {
  it('stringify keeps text and writes numbers and booleans as text', () => {
    expect(stringify('a b')).toBe('a b');
    expect(stringify(12.5)).toBe('12.5');
    expect(stringify(false)).toBe('false');
  });

  it("splitPrefixed gives the parent's fields without the prefix and keeps the rest", () => {
    const payload: PushPayload = {
      dealname: 'Roof',
      amount: 1200,
      'contact.email': 'pat@example.com',
      'contact.phone': '+15125550100',
      'contacts.other': 'kept',
      'contact.': 'kept too',
    };
    expect(splitPrefixed(payload, 'contact')).toEqual({
      own: { dealname: 'Roof', amount: 1200, 'contacts.other': 'kept', 'contact.': 'kept too' },
      parent: { email: 'pat@example.com', phone: '+15125550100' },
    });
    expect(splitPrefixed({ a: 1 }, 'contact')).toEqual({ own: { a: 1 }, parent: {} });
  });
});

describe('address keys', () => {
  it('moved, not copied: the inbox re-exports the same functions', () => {
    expect(inbox.normalizeEmailKey).toBe(normalizeEmailKey);
    expect(inbox.normalizePhoneKey).toBe(normalizePhoneKey);
  });
});

/** A connection that answers from a script and records every call. */
function scripted(answers: Record<string, (input: JsonObject) => ConnectorCallResult>): {
  conn: AdapterConnection;
  calls: [string, JsonObject][];
} {
  const calls: [string, JsonObject][] = [];
  return {
    calls,
    conn: {
      id: 'conn-1',
      settings: {},
      call: async (operation, input) => {
        calls.push([operation, input]);
        const answer = answers[operation];
        if (answer === undefined) throw new Error(`unexpected call ${operation}`);
        return answer(input);
      },
    },
  };
}

const ok = (output: Record<string, Json>): ConnectorCallResult => ({
  ok: true,
  status: 200,
  output,
  ms: 2,
});

interface Person {
  id: string;
  email?: string;
  phone?: string;
}

/** Ops of a vendor whose search is loose: it answers every person whose address shares a part. */
function opsFor(exactSearch = false): EmailOrPhoneOps {
  return {
    emailField: 'email',
    phoneFields: ['mobile', 'phone'],
    exactSearch,
    search: (by, value) => ({ operation: 'search', input: { by, value } }),
    hits: (output) =>
      (output.hits as unknown as { id: string; emails?: string[]; phones?: string[] }[]).map(
        (h) => ({ id: h.id, values: h.emails ?? h.phones ?? null }),
      ),
    create: (payload) => ({ operation: 'create', input: { fields: { ...payload } } }),
    update: (id, payload) => ({ operation: 'update', input: { id, fields: { ...payload } } }),
    createdId: (output) => (typeof output.id === 'string' ? output.id : null),
  };
}

/** A vendor holding `people`; its search answers loose hits (same domain, same last 4 digits). */
function vendor(
  people: Person[],
  over: Record<string, (input: JsonObject) => ConnectorCallResult> = {},
) {
  return scripted({
    search: (input) => {
      const value = String(input.value);
      const hits = people.filter((p) =>
        input.by === 'email'
          ? p.email !== undefined && p.email.split('@')[1] === value.split('@')[1]?.toLowerCase()
          : p.phone !== undefined && p.phone.slice(-4) === value.slice(-4),
      );
      return ok({
        hits: hits.map((p) =>
          input.by === 'email'
            ? { id: p.id, emails: [p.email ?? ''] }
            : { id: p.id, phones: [p.phone ?? ''] },
        ),
      });
    },
    create: () => ok({ id: 'new-1' }),
    update: (input) =>
      people.some((p) => p.id === input.id)
        ? ok({ id: String(input.id) })
        : failed('http_404', { status: 404 }),
    ...over,
  });
}

describe('upsertByEmailOrPhone', () => {
  const payload: PushPayload = {
    email: 'Pat@Example.com ',
    mobile: '+1 512 555 0100',
    name: 'Pat',
  };

  it('updates a known id without searching', async () => {
    const { conn, calls } = vendor([{ id: 'p-9' }]);
    expect(await upsertByEmailOrPhone(conn, opsFor(), payload, { externalId: 'p-9' })).toEqual({
      externalId: 'p-9',
      created: false,
    });
    expect(calls).toEqual([['update', { id: 'p-9', fields: { ...payload } }]]);
  });

  it('goes on as if unknown when the known id answers 404', async () => {
    const { conn, calls } = vendor([{ id: 'p-1', email: 'pat@example.com' }]);
    expect(await upsertByEmailOrPhone(conn, opsFor(), payload, { externalId: 'gone' })).toEqual({
      externalId: 'p-1',
      created: false,
    });
    expect(calls.map(([op]) => op)).toEqual(['update', 'search', 'update']);
    expect(calls[2]?.[1]).toMatchObject({ id: 'p-1' });
  });

  it('throws any other failure of the known update', async () => {
    const { conn, calls } = vendor([], {
      update: () => failed('http_401', { status: 401 }),
    });
    await expect(
      upsertByEmailOrPhone(conn, opsFor(), payload, { externalId: 'p-9' }),
    ).rejects.toMatchObject({ code: 'http_401', lasting: true });
    expect(calls).toHaveLength(1);
  });

  it('reuses an exact email hit (case and space ignored)', async () => {
    const { conn, calls } = vendor([{ id: 'p-1', email: 'pat@example.com' }]);
    expect(await upsertByEmailOrPhone(conn, opsFor(), payload)).toEqual({
      externalId: 'p-1',
      created: false,
    });
    expect(calls.map(([op, input]) => [op, input.by ?? input.id])).toEqual([
      ['search', 'email'],
      ['update', 'p-1'],
    ]);
  });

  it('reuses an exact phone hit when the email finds none', async () => {
    const { conn, calls } = vendor([{ id: 'p-2', phone: '+15125550100' }]);
    expect(await upsertByEmailOrPhone(conn, opsFor(), payload)).toEqual({
      externalId: 'p-2',
      created: false,
    });
    expect(calls.map(([op, input]) => [op, input.by ?? input.id])).toEqual([
      ['search', 'email'],
      ['search', 'phone'],
      ['update', 'p-2'],
    ]);
    // The first phone field present is searched, as given.
    expect(calls[1]?.[1]).toEqual({ by: 'phone', value: '+1 512 555 0100' });
  });

  it('ignores a loose hit of another address and creates', async () => {
    const { conn, calls } = vendor([
      { id: 'p-3', email: 'sam@example.com' },
      { id: 'p-4', phone: '+14155550100' },
    ]);
    expect(await upsertByEmailOrPhone(conn, opsFor(), payload)).toEqual({
      externalId: 'new-1',
      created: true,
    });
    expect(calls.map(([op]) => op)).toEqual(['search', 'search', 'create']);
  });

  it('creates when nothing is found, and searches only the addresses the payload has', async () => {
    const { conn, calls } = vendor([]);
    expect(await upsertByEmailOrPhone(conn, opsFor(), { phone: '+15125550100' })).toEqual({
      externalId: 'new-1',
      created: true,
    });
    expect(calls.map(([op, input]) => [op, input.by ?? null])).toEqual([
      ['search', 'phone'],
      ['create', null],
    ]);
    const none = vendor([]);
    await upsertByEmailOrPhone(none.conn, opsFor(), { name: 'No address' });
    expect(none.calls.map(([op]) => op)).toEqual(['create']);
  });

  it('reuses a hit without addresses only when the search is exact', async () => {
    const bare = () =>
      vendor([], { search: () => ok({ hits: [{ id: 'p-7' }] }), update: () => ok({ id: 'p-7' }) });
    const loose = bare();
    expect(await upsertByEmailOrPhone(loose.conn, opsFor(false), payload)).toMatchObject({
      created: true,
    });
    const exact = bare();
    expect(await upsertByEmailOrPhone(exact.conn, opsFor(true), payload)).toEqual({
      externalId: 'p-7',
      created: false,
    });
  });

  it('throws the failure of a search, an update or a create, and a create without an id', async () => {
    const search = vendor([], {
      search: () => failed('http_429', { status: 429, transient: true, retryAfterSeconds: 9 }),
    });
    await expect(upsertByEmailOrPhone(search.conn, opsFor(), payload)).rejects.toMatchObject({
      code: 'http_429',
      lasting: false,
      retryAfterSeconds: 9,
    });
    const create = vendor([], { create: () => failed('http_422', { status: 422 }) });
    await expect(upsertByEmailOrPhone(create.conn, opsFor(), payload)).rejects.toMatchObject({
      code: 'http_422',
      lasting: true,
    });
    const update = vendor([{ id: 'p-1', email: 'pat@example.com' }], {
      update: () => failed('http_503', { status: 503, transient: true }),
    });
    await expect(upsertByEmailOrPhone(update.conn, opsFor(), payload)).rejects.toMatchObject({
      code: 'http_503',
      lasting: false,
    });
    const blank = vendor([], { create: () => ok({}) });
    await expect(upsertByEmailOrPhone(blank.conn, opsFor(), payload)).rejects.toMatchObject({
      code: 'invalid_answer',
      lasting: false,
    });
  });
});
