// The SAML identity provider of the stand-in (T12ES02; docs/design/part-12.md sections 2.16 and 8):
// the HTTP-Redirect request in, the signed response out, validated with the served certificate by
// `@node-saml/node-saml`, and every fault changing exactly what it says.
import { deflateRawSync } from 'node:zlib';
import { type CacheItem, type CacheProvider, SAML, type SamlConfig } from '@node-saml/node-saml';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignedXml } from 'xml-crypto';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { OTHER_SP, samlTestCredentials, WRAPPED_NAME_ID } from '../saml.mjs';
import { startIdpMock } from '../server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startIdpMock>>;

const SP = 'https://acme.example.test/api/sso/saml/metadata/conn-1';
const ACS = 'https://acme.example.test/api/sso/saml/acs';
const NAME = 'corp';

let mock: Mock;
let idp: { entityId: string; ssoUrl: string; certificate: string };
beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await post('/control/reset', {});
  const res = await post('/control/saml-idp', { name: NAME });
  expect(res.status).toBe(200);
  idp = await res.json();
});

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function setNext(extra: Record<string, unknown> = {}, name = NAME) {
  const res = await post('/control/next', {
    provider: `saml:${name}`,
    nameId: 'ada@corp.example.test',
    email: 'ada@corp.example.test',
    attributes: { givenName: 'Ada', groups: ['finance', 'admins'] },
    ...extra,
  });
  expect(res.status).toBe(200);
}

/** A request id store, as the product keeps one (T12ES03). */
class RequestIds implements CacheProvider {
  readonly items = new Map<string, CacheItem>();
  async saveAsync(key: string, value: string): Promise<CacheItem | null> {
    if (this.items.has(key)) return null;
    const item = { value, createdAt: Date.now() };
    this.items.set(key, item);
    return item;
  }
  async getAsync(key: string): Promise<string | null> {
    return this.items.get(key)?.value ?? null;
  }
  async removeAsync(key: string | null): Promise<string | null> {
    if (key === null) return null;
    const value = this.items.get(key)?.value ?? null;
    this.items.delete(key);
    return value;
  }
  async consumeAsync(key: string): Promise<string | null> {
    return this.removeAsync(key);
  }
  async saveIfAbsentAsync(key: string, value: string, expiresAtMs: number): Promise<boolean> {
    if (this.items.has(key)) return false;
    this.items.set(key, { value, createdAt: expiresAtMs });
    return true;
  }
}

function serviceProvider(extra: Partial<SamlConfig> = {}): SAML {
  return new SAML({
    idpCert: idp.certificate,
    idpIssuer: idp.entityId,
    issuer: SP,
    audience: SP,
    callbackUrl: ACS,
    entryPoint: idp.ssoUrl,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: 'never' as SamlConfig['validateInResponseTo'],
    ...extra,
  });
}

const strictProvider = (ids = new RequestIds(), extra: Partial<SamlConfig> = {}) =>
  serviceProvider({
    validateInResponseTo: 'always' as SamlConfig['validateInResponseTo'],
    cacheProvider: ids,
    rejectReplayedAssertions: true,
    ...extra,
  });

interface Answer {
  acsUrl: string;
  SAMLResponse: string;
  RelayState?: string;
}

/** What the browser does: follow the redirect to the stand-in, asking for the JSON form. */
async function login(sp: SAML, relayState = 'relay-1'): Promise<Answer & { requestId: string }> {
  const url = new URL(await sp.getAuthorizeUrlAsync(relayState, undefined, {}));
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  expect(res.status).toBe(200);
  const answer = (await res.json()) as Answer;
  const requestId = /InResponseTo="([^"]+)"/.exec(xmlOf(answer))?.[1] ?? '';
  return { ...answer, requestId };
}

const xmlOf = (answer: { SAMLResponse: string }) =>
  Buffer.from(answer.SAMLResponse, 'base64').toString('utf8');

/** The values a fault may change, read from the response's XML. */
function facts(xml: string) {
  const first = (re: RegExp) => re.exec(xml)?.[1];
  return {
    destination: first(/<samlp:Response\b[^>]*\sDestination="([^"]*)"/),
    responseInResponseTo: first(/<samlp:Response\b[^>]*\sInResponseTo="([^"]*)"/),
    recipient: first(/<saml:SubjectConfirmationData\b[^>]*\sRecipient="([^"]*)"/),
    audience: first(/<saml:Audience>([^<]*)</),
    notOnOrAfter: first(/<saml:Conditions\b[^>]*\sNotOnOrAfter="([^"]*)"/),
    nameId: first(/<saml:NameID\b[^>]*>([^<]*)</),
    issuer: first(/<saml:Issuer>([^<]*)</),
    signed: /<ds:Signature\b/.test(xml),
    encrypted: /<saml:EncryptedAssertion\b/.test(xml),
    assertions: (xml.match(/<saml:Assertion\b/g) ?? []).length,
  };
}
const recipientOf = (xml: string) =>
  /<saml:SubjectConfirmationData\b[^>]*\sRecipient="([^"]+)"/.exec(xml)?.[1];

describe('registering', () => {
  it('answers the entity id, the sign-on address and the certificate to configure', async () => {
    expect(idp.entityId).toBe(`${mock.url}/saml/${NAME}`);
    expect(idp.ssoUrl).toBe(`${mock.url}/saml/sso?idp=${NAME}`);
    expect(idp.certificate).toBe(samlTestCredentials().certificate);
    expect(idp.certificate).toContain('BEGIN CERTIFICATE');
    // again: the same answer
    const again = await (await post('/control/saml-idp', { name: NAME })).json();
    expect(again).toEqual(idp);
  });

  it('refuses a bad name, an unknown identity provider, and forgets all on reset', async () => {
    for (const name of ['', 'a/b', 'a b', 'x'.repeat(65), 7]) {
      expect((await post('/control/saml-idp', { name })).status).toBe(400);
    }
    const ghost = await fetch(`${mock.url}/saml/sso?idp=ghost&SAMLRequest=x`);
    expect(ghost.status).toBe(404);
    await post('/control/reset', {});
    const gone = await fetch(`${mock.url}/saml/sso?idp=${NAME}&SAMLRequest=x`);
    expect(gone.status).toBe(404);
  });

  it('validates /control/next for an identity provider', async () => {
    for (const body of [
      { provider: 'saml:bad/name', nameId: 'a@b.test' },
      { provider: `saml:${NAME}` },
      { provider: `saml:${NAME}`, nameId: '' },
      { provider: `saml:${NAME}`, nameId: 'a@b.test', attributes: { a: 1 } },
      { provider: `saml:${NAME}`, nameId: 'a@b.test', attributes: ['x'] },
      { provider: `saml:${NAME}`, nameId: 'a@b.test', fault: 'nonce' },
      { provider: `saml:${NAME}`, nameId: 'a@b.test', fault: 'replay' }, // nothing to replay yet
    ]) {
      expect((await post('/control/next', body)).status).toBe(400);
    }
  });
});

describe('the sign-in', () => {
  it('answers the request id as InResponseTo, the relay state, and a response the library validates', async () => {
    await setNext();
    const ids = new RequestIds();
    const sp = strictProvider(ids);
    const answer = await login(sp, 'relay-77');
    expect(answer.acsUrl).toBe(ACS);
    expect(answer.RelayState).toBe('relay-77');
    expect([...ids.items.keys()]).toEqual([answer.requestId]); // the id node-saml issued
    const f = facts(xmlOf(answer));
    expect(f).toMatchObject({
      destination: ACS,
      recipient: ACS,
      audience: SP, // the request's Issuer
      issuer: idp.entityId,
      responseInResponseTo: answer.requestId,
      signed: true,
      assertions: 1,
    });
    const { profile, loggedOut } = await sp.validatePostResponseAsync({
      SAMLResponse: answer.SAMLResponse,
    });
    expect(loggedOut).toBe(false);
    expect(profile?.nameID).toBe('ada@corp.example.test');
    expect(profile?.issuer).toBe(idp.entityId);
    expect(profile?.inResponseTo).toBe(answer.requestId);
    expect(profile?.attributes).toEqual({
      givenName: 'Ada',
      groups: ['finance', 'admins'],
      email: 'ada@corp.example.test',
    });
    expect(recipientOf(profile?.getAssertionXml?.() ?? '')).toBe(ACS);
    expect(ids.items.has(answer.requestId)).toBe(false); // consumed
  });

  it('answers the default person when no next was set, and the email as NameID and attribute', async () => {
    const answer = await login(serviceProvider());
    expect(facts(xmlOf(answer)).nameId).toBe('saml.user@example.test');
    await setNext({ nameId: undefined, attributes: undefined });
    const second = await login(serviceProvider());
    const { profile } = await serviceProvider().validatePostResponseAsync({
      SAMLResponse: second.SAMLResponse,
    });
    expect(profile?.nameID).toBe('ada@corp.example.test');
    expect(profile?.attributes).toEqual({ email: 'ada@corp.example.test' });
  });

  it('uses a next once', async () => {
    await setNext({ nameId: 'once@corp.example.test' });
    expect(facts(xmlOf(await login(serviceProvider()))).nameId).toBe('once@corp.example.test');
    expect(facts(xmlOf(await login(serviceProvider()))).nameId).toBe('saml.user@example.test');
  });

  it('answers an HTML page that posts SAMLResponse and RelayState to the ACS address', async () => {
    await setNext();
    const sp = strictProvider();
    const url = await sp.getAuthorizeUrlAsync('relay <&> "1"', undefined, {});
    const res = await fetch(url);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).toMatch(new RegExp(`<form method="post" action="${ACS}">`));
    const field = (name: string) => {
      const found = new RegExp(`<input type="hidden" name="${name}" value="([^"]*)">`).exec(
        html,
      )?.[1];
      return found
        ?.replace(/&quot;/g, '"')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&');
    };
    expect(field('RelayState')).toBe('relay <&> "1"');
    const { profile } = await sp.validatePostResponseAsync({
      SAMLResponse: field('SAMLResponse') ?? '',
    });
    expect(profile?.nameID).toBe('ada@corp.example.test');
  });

  it('answers 400 for a request it cannot read', async () => {
    const sso = `${mock.url}/saml/sso?idp=${NAME}`;
    const deflate = (xml: string) => deflateRawSync(Buffer.from(xml)).toString('base64');
    const NS = 'xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"';
    const request = (xml: string) => `&SAMLRequest=${encodeURIComponent(deflate(xml))}`;
    const acs = `AssertionConsumerServiceURL="${ACS}"`;
    for (const query of [
      '',
      `&SAMLRequest=${encodeURIComponent('not base64 or deflate')}`,
      request(`<samlp:LogoutRequest ${NS} ID="_a"/>`),
      request(`<samlp:AuthnRequest ${NS} ID="_a"/>`),
      request(
        `<samlp:AuthnRequest ${NS} ID="_a" AssertionConsumerServiceURL="javascript:alert(1)"/>`,
      ),
      request(`<!DOCTYPE x [<!ENTITY e "x">]><samlp:AuthnRequest ${NS} ID="_a" ${acs}/>`),
      request(`<samlp:AuthnRequest ${NS} ID="_a" ${acs}`),
    ]) {
      const res = await fetch(`${sso}${query}`, { headers: { accept: 'application/json' } });
      expect(res.status, query).toBe(400);
    }
    const ok = deflate(`<samlp:AuthnRequest ${NS} ID="_a" AssertionConsumerServiceURL="${ACS}"/>`);
    const res = await fetch(`${sso}&SAMLRequest=${encodeURIComponent(ok)}`, {
      headers: { accept: 'application/json' },
    });
    expect(res.status).toBe(200);
    // no Issuer in the request: the audience is the ACS address
    expect(facts(xmlOf((await res.json()) as Answer)).audience).toBe(ACS);
  });
});

describe('faults: each changes exactly what it says', () => {
  /** A normal response and one with the fault, both for fresh requests. */
  async function pair(fault: string) {
    await setNext();
    const normal = await login(serviceProvider());
    await setNext({ fault });
    const faulty = await login(serviceProvider());
    return { normal: facts(xmlOf(normal)), faulty: facts(xmlOf(faulty)), faultyAnswer: faulty };
  }
  const same = (a: Record<string, unknown>, b: Record<string, unknown>, keys: string[]) => {
    for (const key of keys) expect(b[key], key).toEqual(a[key]);
  };
  const ALL = ['destination', 'recipient', 'audience', 'nameId', 'issuer', 'signed', 'assertions'];

  it('unsigned: no signature, nothing else changed; the library refuses it', async () => {
    const { normal, faulty, faultyAnswer } = await pair('unsigned');
    expect(normal.signed).toBe(true);
    expect(faulty.signed).toBe(false);
    same(
      normal,
      faulty,
      ALL.filter((k) => k !== 'signed'),
    );
    await expect(
      serviceProvider().validatePostResponseAsync({ SAMLResponse: faultyAnswer.SAMLResponse }),
    ).rejects.toThrow(/signature/i);
  });

  it('wrapped: a valid signature, an unsigned first assertion naming the attacker; the library refuses it', async () => {
    const { faulty, faultyAnswer } = await pair('wrapped');
    const xml = xmlOf(faultyAnswer);
    // the signature alone is valid (what a naive reader checks) ...
    const signature = /<ds:Signature\b[\s\S]*<\/ds:Signature>/.exec(xml)?.[0] ?? '';
    const naive = new SignedXml({ publicCert: idp.certificate });
    naive.loadSignature(signature);
    expect(naive.checkSignature(xml)).toBe(true);
    // ... the original signed assertion sits inside it, and the one outside names the attacker
    expect(signature).toMatch(/<saml:NameID\b[^>]*>ada@corp\.example\.test</);
    expect(facts(xml.replace(signature, '')).nameId).toBe(WRAPPED_NAME_ID);
    expect(faulty.signed).toBe(true);
    expect(xml.replace(signature, '').match(/<saml:Assertion\b/g)).toHaveLength(1);
    await expect(
      serviceProvider().validatePostResponseAsync({ SAMLResponse: faultyAnswer.SAMLResponse }),
    ).rejects.toThrow(/signature/i);
  });

  it('expired: the validity ended an hour ago, nothing else changed; the library refuses it', async () => {
    const { normal, faulty, faultyAnswer } = await pair('expired');
    expect(Date.parse(String(normal.notOnOrAfter))).toBeGreaterThan(Date.now());
    expect(Date.parse(String(faulty.notOnOrAfter))).toBeLessThan(Date.now() - 1_800_000);
    same(normal, faulty, ALL);
    await expect(
      serviceProvider().validatePostResponseAsync({ SAMLResponse: faultyAnswer.SAMLResponse }),
    ).rejects.toThrow(/subject confirmation|expired|NotOnOrAfter/i);
  });

  it('audience: another service provider; the library refuses it', async () => {
    const { normal, faulty, faultyAnswer } = await pair('audience');
    expect(faulty.audience).toBe(`${OTHER_SP}/metadata`);
    same(
      normal,
      faulty,
      ALL.filter((k) => k !== 'audience'),
    );
    await expect(
      serviceProvider().validatePostResponseAsync({ SAMLResponse: faultyAnswer.SAMLResponse }),
    ).rejects.toThrow(/audience/i);
  });

  it('recipient: another ACS in Destination and Recipient (the library only logs it; our own check refuses)', async () => {
    const { normal, faulty, faultyAnswer } = await pair('recipient');
    expect(normal.recipient).toBe(ACS);
    expect(faulty.recipient).toBe(`${OTHER_SP}/acs`);
    expect(faulty.destination).toBe(`${OTHER_SP}/acs`);
    same(
      normal,
      faulty,
      ALL.filter((k) => k !== 'recipient' && k !== 'destination'),
    );
    const { profile } = await serviceProvider().validatePostResponseAsync({
      SAMLResponse: faultyAnswer.SAMLResponse,
    });
    expect(recipientOf(profile?.getAssertionXml?.() ?? '')).not.toBe(ACS);
  });

  it('encrypted: an EncryptedAssertion where the assertion was; it cannot be read', async () => {
    const { faulty, faultyAnswer } = await pair('encrypted');
    expect(faulty.encrypted).toBe(true);
    expect(faulty.assertions).toBe(0);
    await expect(
      serviceProvider().validatePostResponseAsync({ SAMLResponse: faultyAnswer.SAMLResponse }),
    ).rejects.toThrow(/decrypt|encrypted/i);
  });

  it('unsolicited: a valid response whose InResponseTo no request had', async () => {
    await setNext({ fault: 'unsolicited' });
    const ids = new RequestIds();
    const sp = strictProvider(ids);
    const answer = await login(sp);
    const f = facts(xmlOf(answer));
    expect(f.signed).toBe(true);
    expect(f.responseInResponseTo).toMatch(/^_[0-9a-f]{40}$/);
    expect(f.responseInResponseTo).not.toBe([...ids.items.keys()][0]);
    // the library with InResponseTo checking refuses it; without checking it is a valid response
    await expect(
      sp.validatePostResponseAsync({ SAMLResponse: answer.SAMLResponse }),
    ).rejects.toThrow(/InResponseTo/);
    const { profile } = await serviceProvider().validatePostResponseAsync({
      SAMLResponse: answer.SAMLResponse,
    });
    expect(profile?.nameID).toBe('ada@corp.example.test');
  });

  it('replay: the previous response of that identity provider, byte for byte; the library refuses the copy', async () => {
    await setNext();
    const ids = new RequestIds();
    const sp = strictProvider(ids);
    const first = await login(sp, 'relay-first');
    await sp.validatePostResponseAsync({ SAMLResponse: first.SAMLResponse }); // the real sign-in
    await setNext({ fault: 'replay' });
    const second = await login(sp, 'relay-second');
    expect(second.SAMLResponse).toBe(first.SAMLResponse);
    expect(xmlOf(second)).toBe(xmlOf(first));
    expect(second.RelayState).toBe('relay-second'); // the new browser's own state
    await expect(
      sp.validatePostResponseAsync({ SAMLResponse: second.SAMLResponse }),
    ).rejects.toThrow(/InResponseTo|already been received/);
    // the replay is not a new response: replaying again gives the same bytes
    await setNext({ fault: 'replay' });
    expect((await login(sp)).SAMLResponse).toBe(first.SAMLResponse);
  });

  it('replay: the library refuses the second copy by its assertion id', async () => {
    await setNext();
    const sp = strictProvider(new RequestIds(), {
      validateInResponseTo: 'never' as SamlConfig['validateInResponseTo'],
    });
    const first = await login(sp);
    await sp.validatePostResponseAsync({ SAMLResponse: first.SAMLResponse });
    await setNext({ fault: 'replay' });
    const copy = await login(sp);
    await expect(sp.validatePostResponseAsync({ SAMLResponse: copy.SAMLResponse })).rejects.toThrow(
      /already been received/,
    );
  });

  it('remembers the previous response per identity provider, faulty ones included', async () => {
    const other = (await (await post('/control/saml-idp', { name: 'other' })).json()) as typeof idp;
    await setNext({ fault: 'unsigned' });
    const first = await login(serviceProvider());
    // another identity provider has no earlier response
    const res = await post('/control/next', {
      provider: 'saml:other',
      nameId: 'a@b.test',
      fault: 'replay',
    });
    expect(res.status).toBe(400);
    await setNext({ fault: 'replay' });
    expect((await login(serviceProvider())).SAMLResponse).toBe(first.SAMLResponse);
    expect(other.entityId).toBe(`${mock.url}/saml/other`);
    expect(other.entityId).not.toBe(idp.entityId);
  });
});
