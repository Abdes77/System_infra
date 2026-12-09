import { beforeEach, describe, expect, it } from 'vitest';
import {
  EINVOICE_DEFAULT_TIMEOUT_MS,
  EINVOICE_MAX_BYTES,
  type EInvoiceAdapter,
  EInvoiceError,
  type EInvoiceErrorCode,
  einvoiceAdapter,
  resetEInvoiceFixture,
  type SenderInput,
  STORECOVE_DEFAULT_URL,
} from '../../src/adapters/einvoice.js';

const NOW = new Date('2026-12-09T10:20:30.000Z');
const now = () => NOW;
const fetchCalls: unknown[] = [];
const noFetch: typeof fetch = (input) => {
  fetchCalls.push(input);
  throw new Error('the fixture must not call fetch');
};
const fixture = (): EInvoiceAdapter => {
  const adapter = einvoiceAdapter({ EINVOICE_SOURCE: 'fixture' }, { now, fetch: noFetch });
  if (!adapter) throw new Error('no adapter');
  return adapter;
};
const SECRET = 'sk_live_Abc123-very-secret-KEY';
const storecove = (extra: Record<string, string | undefined> = {}) =>
  einvoiceAdapter(
    { EINVOICE_SOURCE: 'storecove', STORECOVE_API_KEY: SECRET, ...extra },
    { fetch: noFetch },
  );
const UBL = new TextEncoder().encode('<Invoice/>');
const sender: SenderInput = {
  tenantId: 't1',
  legalEntityId: 'le1',
  name: 'Fixture AB',
  country: 'SE',
  vatNumber: 'SE556036079301',
  registrationNumber: '5560360793',
  peppolId: '0007:5560360793',
  address: { line1: 'Gatan 1', postalCode: '11122', city: 'Stockholm' },
};

/** The error a promise or function ends with, asserted to be an EInvoiceError. */
async function failure(work: () => unknown): Promise<EInvoiceError> {
  try {
    await work();
  } catch (error) {
    expect(error).toBeInstanceOf(EInvoiceError);
    return error as EInvoiceError;
  }
  throw new Error('expected an EInvoiceError');
}

const ALL_CODES: EInvoiceErrorCode[] = [
  'not_configured',
  'invalid_participant',
  'unauthorized',
  'rate_limited',
  'refused',
  'not_found',
  'receiver_rejected',
  'unavailable',
  'timeout',
  'redirect_refused',
  'too_large',
  'bad_answer',
];

describe('einvoice adapter source', () => {
  it('source: unset or empty EINVOICE_SOURCE is the fixture only in development and test', () => {
    for (const APP_ENV of ['development', 'test', ' Test ', 'DEVELOPMENT']) {
      expect(einvoiceAdapter({ APP_ENV })?.provider, APP_ENV).toBe('fixture');
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: '  ' })?.provider, APP_ENV).toBe(
        'fixture',
      );
    }
  });

  it('source: unset EINVOICE_SOURCE is off (null) in production, staging or without APP_ENV', () => {
    for (const APP_ENV of [undefined, '', 'production', 'staging', 'preview']) {
      expect(einvoiceAdapter({ APP_ENV }), String(APP_ENV)).toBeNull();
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: '' }), String(APP_ENV)).toBeNull();
    }
  });

  it('source: an explicit fixture works everywhere, off is null everywhere', () => {
    for (const APP_ENV of ['production', 'staging', 'test', undefined]) {
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: 'fixture' })?.provider).toBe('fixture');
      expect(einvoiceAdapter({ APP_ENV, EINVOICE_SOURCE: 'off' })).toBeNull();
    }
  });

  it('source: an unknown EINVOICE_SOURCE throws an Error naming the allowed values', () => {
    for (const EINVOICE_SOURCE of ['peppol', 'Storecove', 'FIXTURE', 'none']) {
      let thrown: unknown;
      try {
        einvoiceAdapter({ EINVOICE_SOURCE, APP_ENV: 'test' });
      } catch (error) {
        thrown = error;
      }
      expect(thrown, EINVOICE_SOURCE).toBeInstanceOf(Error);
      expect(thrown).not.toBeInstanceOf(EInvoiceError);
      expect((thrown as Error).message).toMatch(/storecove, fixture, off/);
      expect((thrown as Error).message).not.toContain(EINVOICE_SOURCE);
    }
  });

  it('source: storecove without a usable key is not_configured and never shows a value', async () => {
    const bad: (string | undefined)[] = [
      undefined,
      '',
      '   ',
      'sk_live_Abc\nsecret-tail',
      'sk_live_Abc\r\nsecret-tail',
      'sk_live_Abc secret-tail',
      'sk_live_Abc\tsecret-tail',
      'sk_live_Åbc-secret-tail',
    ];
    for (const STORECOVE_API_KEY of bad) {
      const error = await failure(() =>
        einvoiceAdapter({ EINVOICE_SOURCE: 'storecove', STORECOVE_API_KEY }),
      );
      expect(error.code).toBe('not_configured');
      expect(error.transient).toBe(false);
      expect(error.message).toContain('STORECOVE_API_KEY');
      expect(error.message).not.toMatch(/sk_live|secret-tail/);
      expect(error.cause).toBeUndefined();
    }
    // A key with spaces around it is trimmed and accepted.
    expect(storecove({ STORECOVE_API_KEY: `  ${SECRET}\n` })?.provider).toBe('storecove');
  });

  it('source: STORECOVE_URL needs https without user info, http only to a loopback host', async () => {
    for (const STORECOVE_URL of [
      'https://user:pw@api.storecove.example/api/v2',
      'https://user@api.storecove.example/api/v2',
      'http://api.storecove.example/api/v2',
      'http://10.0.0.1/api/v2',
      'ftp://api.storecove.example/api/v2',
      'not a url',
    ]) {
      const error = await failure(() => storecove({ STORECOVE_URL }));
      expect(error.code, STORECOVE_URL).toBe('not_configured');
      expect(error.message).toContain('STORECOVE_URL');
      expect(error.message).not.toContain(SECRET);
      expect(error.message).not.toMatch(/pw@|user@/);
    }
    for (const STORECOVE_URL of [
      'http://127.0.0.1:4010/api/v2',
      'http://localhost:4010/api/v2',
      'http://[::1]:4010/api/v2',
      'https://sandbox.storecove.example/api/v2',
      undefined,
      '',
    ]) {
      expect(storecove({ STORECOVE_URL })?.provider, String(STORECOVE_URL)).toBe('storecove');
    }
  });

  it('source: the storecove adapter keeps its key out of every property', () => {
    const adapter = storecove();
    expect(adapter?.provider).toBe('storecove');
    expect(Object.keys(adapter ?? {}).sort()).toEqual(
      ['lookup', 'provider', 'registerSender', 'send', 'status'].sort(),
    );
    expect(JSON.stringify(adapter)).not.toContain(SECRET);
    for (const value of Object.values(adapter ?? {})) {
      expect(String(value)).not.toContain(SECRET);
    }
    expect(fetchCalls).toEqual([]);
  });

  it('source: the constants are the Storecove URL, 15 seconds and 1 MiB', () => {
    expect(STORECOVE_DEFAULT_URL).toBe('https://api.storecove.com/api/v2');
    expect(EINVOICE_DEFAULT_TIMEOUT_MS).toBe(15_000);
    expect(EINVOICE_MAX_BYTES).toBe(1024 * 1024);
  });

  it('source: transient is true exactly for rate_limited, unavailable and timeout', () => {
    for (const code of ALL_CODES) {
      const error = new EInvoiceError(code, 'case');
      expect(error.code).toBe(code);
      expect(error.name).toBe('EInvoiceError');
      expect(error.message).toContain(code);
      expect(error.transient, code).toBe(['rate_limited', 'unavailable', 'timeout'].includes(code));
    }
  });

  it('source: a malformed participant id is invalid_participant before any network call', async () => {
    const adapter = storecove();
    if (!adapter) throw new Error('no adapter');
    for (const id of [
      '5560360793',
      '007:5560360793',
      '0007-5560360793',
      '0007:',
      'abcd:12',
      '0007: 1',
    ]) {
      expect((await failure(() => adapter.lookup(id))).code, id).toBe('invalid_participant');
    }
    // A well-formed id with a scheme outside the table is refused the same way.
    expect((await failure(() => adapter.lookup('9999:123'))).code).toBe('invalid_participant');
    expect(
      (await failure(() => adapter.registerSender({ ...sender, peppolId: '0007' }))).code,
    ).toBe('invalid_participant');
    expect(
      (
        await failure(() =>
          adapter.send({
            providerRef: '123',
            receiverId: 'x:1',
            documentType: 'invoice',
            ubl: UBL,
            idempotencyKey: 'k',
          }),
        )
      ).code,
    ).toBe('invalid_participant');
    expect(fetchCalls).toEqual([]);
  });

  it('source: a Storecove providerRef that is not a safe integer is refused before any network call', async () => {
    const adapter = storecove();
    if (!adapter) throw new Error('no adapter');
    // Number('9007199254740993') is 9007199254740992: sending under it would name another entity.
    for (const providerRef of ['9007199254740993', '9999999999999999', 'FIXREF-le1', '0', '01']) {
      const error = await failure(() =>
        adapter.send({
          providerRef,
          receiverId: '0007:5560360793',
          documentType: 'invoice',
          ubl: UBL,
          idempotencyKey: 'k',
        }),
      );
      expect(error.code, providerRef).toBe('refused');
    }
    expect(fetchCalls).toEqual([]);
  });
});

describe('einvoice adapter fixture', () => {
  beforeEach(() => {
    resetEInvoiceFixture();
  });

  const sendOf = (over: Partial<Parameters<EInvoiceAdapter['send']>[0]> = {}) => ({
    providerRef: 'FIXREF-le1',
    receiverId: '0007:5560360793',
    documentType: 'invoice' as const,
    ubl: UBL,
    idempotencyKey: 'delivery-1',
    ...over,
  });

  it('fixture: registerSender returns FIXREF-<legalEntityId> and checks the participant id', async () => {
    const adapter = fixture();
    expect(await adapter.registerSender(sender)).toEqual({ providerRef: 'FIXREF-le1' });
    expect(await adapter.registerSender({ ...sender, legalEntityId: '019a-xyz' })).toEqual({
      providerRef: 'FIXREF-019a-xyz',
    });
    const error = await failure(() => adapter.registerSender({ ...sender, peppolId: 'SE5560' }));
    expect(error.code).toBe('invalid_participant');
  });

  it('fixture: lookup of an id ending in 0 is unreachable, every other reachable for both types', async () => {
    const adapter = fixture();
    expect(await adapter.lookup('0007:5560360790')).toEqual({
      reachable: false,
      documentTypes: [],
    });
    expect(await adapter.lookup('9999:1230')).toEqual({ reachable: false, documentTypes: [] });
    expect(await adapter.lookup('0007:5560360793')).toEqual({
      reachable: true,
      documentTypes: ['invoice', 'credit_note'],
    });
    expect(await adapter.lookup('0088:7300010000001')).toEqual({
      reachable: true,
      documentTypes: ['invoice', 'credit_note'],
    });
  });

  it('fixture: a malformed participant id is invalid_participant in lookup and send', async () => {
    const adapter = fixture();
    for (const id of ['5560360793', '07:123', '0007:', ':123', '0007:12 3', '']) {
      expect((await failure(() => adapter.lookup(id))).code, id).toBe('invalid_participant');
      expect((await failure(() => adapter.send(sendOf({ receiverId: id })))).code, id).toBe(
        'invalid_participant',
      );
    }
  });

  it('fixture: send returns FIXSEND-<n> counting from 1; a receiver ending in 9 is receiver_rejected', async () => {
    const adapter = fixture();
    expect(await adapter.send(sendOf())).toEqual({ providerId: 'FIXSEND-1' });
    expect(await adapter.send(sendOf({ idempotencyKey: 'delivery-2' }))).toEqual({
      providerId: 'FIXSEND-2',
    });
    const error = await failure(() =>
      adapter.send(sendOf({ receiverId: '0007:5560360799', idempotencyKey: 'delivery-3' })),
    );
    expect(error.code).toBe('receiver_rejected');
    expect(error.transient).toBe(false);
    // A rejected send uses no number.
    expect(
      await adapter.send(sendOf({ idempotencyKey: 'delivery-4', documentType: 'credit_note' })),
    ).toEqual({ providerId: 'FIXSEND-3' });
  });

  it('fixture: idempotency is keyed on providerRef and key; another receiver or type is refused', async () => {
    const adapter = fixture();
    const first = await adapter.send(sendOf());
    expect(await adapter.send(sendOf())).toEqual(first);
    const otherReceiver = await failure(() =>
      adapter.send(sendOf({ receiverId: '0088:7300010000001' })),
    );
    expect(otherReceiver.code).toBe('refused');
    const otherType = await failure(() => adapter.send(sendOf({ documentType: 'credit_note' })));
    expect(otherType.code).toBe('refused');
    // The same key under another providerRef is a new submission.
    expect(await adapter.send(sendOf({ providerRef: 'FIXREF-le2' }))).toEqual({
      providerId: 'FIXSEND-2',
    });
    expect(await adapter.send(sendOf())).toEqual(first);
  });

  it('fixture: status is pending first, then delivered at the clock; unknown ids', async () => {
    const adapter = fixture();
    const { providerId } = await adapter.send(sendOf());
    expect(await adapter.status(providerId)).toEqual({ state: 'pending' });
    expect(await adapter.status(providerId)).toEqual({
      state: 'delivered',
      at: '2026-12-09T10:20:30.000Z',
    });
    expect(await adapter.status(providerId)).toEqual({
      state: 'delivered',
      at: '2026-12-09T10:20:30.000Z',
    });
    // A well-formed id this process did not send (another process did) is delivered.
    expect(await adapter.status('FIXSEND-4711')).toEqual({
      state: 'delivered',
      at: '2026-12-09T10:20:30.000Z',
    });
    for (const id of [
      'FIXSEND-0',
      'FIXSEND-',
      'FIXSEND-01',
      'fixsend-1',
      'SEND-1',
      'FIXSEND-1x',
      '',
    ]) {
      const error = await failure(() => adapter.status(id));
      expect(error.code, id).toBe('not_found');
    }
  });

  it('fixture: state is shared across two einvoiceAdapter calls and cleared by resetEInvoiceFixture', async () => {
    const a = fixture();
    const b = einvoiceAdapter({ APP_ENV: 'test' }, { now, fetch: noFetch });
    if (!b) throw new Error('no adapter');
    const sent = await a.send(sendOf());
    expect(await b.send(sendOf())).toEqual(sent);
    expect(await b.send(sendOf({ idempotencyKey: 'other' }))).toEqual({ providerId: 'FIXSEND-2' });
    expect(await b.status(sent.providerId)).toEqual({ state: 'pending' });
    expect((await a.status(sent.providerId)).state).toBe('delivered');

    resetEInvoiceFixture();
    expect(await b.send(sendOf({ idempotencyKey: 'other' }))).toEqual({ providerId: 'FIXSEND-1' });
    expect(await a.status('FIXSEND-1')).toEqual({ state: 'pending' });
  });

  it('fixture: keeps at most 10,000 submissions, the oldest dropped first', async () => {
    const adapter = fixture();
    expect(await adapter.send(sendOf({ idempotencyKey: 'k-0' }))).toEqual({
      providerId: 'FIXSEND-1',
    });
    for (let i = 1; i <= 10_000; i += 1) {
      await adapter.send(sendOf({ idempotencyKey: `k-${i}` }));
    }
    // k-0 was dropped: the same pair is a new submission now; k-1 is still known.
    expect(await adapter.send(sendOf({ idempotencyKey: 'k-0' }))).toEqual({
      providerId: 'FIXSEND-10002',
    });
    expect(await adapter.send(sendOf({ idempotencyKey: 'k-2' }))).toEqual({
      providerId: 'FIXSEND-3',
    });
    // The status of a dropped id is that of an unknown well-formed id.
    expect((await adapter.status('FIXSEND-1')).state).toBe('delivered');
  });

  it('fixture: a send without a providerRef, key, document type or UBL is refused', async () => {
    const adapter = fixture();
    for (const over of [
      { providerRef: '' },
      { idempotencyKey: '' },
      { documentType: 'order' as unknown as 'invoice' },
      { ubl: new Uint8Array() },
    ]) {
      expect((await failure(() => adapter.send(sendOf(over)))).code).toBe('refused');
    }
  });

  it('fixture: never calls the given fetch', async () => {
    fetchCalls.length = 0;
    const adapter = fixture();
    await adapter.registerSender(sender);
    await adapter.lookup('0007:5560360793');
    await adapter.lookup('0007:5560360790');
    const { providerId } = await adapter.send(sendOf());
    await adapter.status(providerId);
    await adapter.status(providerId);
    await failure(() => adapter.send(sendOf({ receiverId: '0007:1239', idempotencyKey: 'x' })));
    expect(fetchCalls).toEqual([]);
    expect(adapter.provider).toBe('fixture');
  });
});
