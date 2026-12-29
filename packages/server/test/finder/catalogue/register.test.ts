// Norway's register (step TLFCS14). The register is never called: a local HTTPS server behind the
// real gate answers for data.brreg.no. The units are invented; the paths, parameters and field
// names are those of https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html,
// read on 23 December 2026 ("Hent enhet på organisasjonsnummer", "Søk etter enheter").

import { closeConnections } from '@erp/db/testing';
import type { Egress, EgressPolicy, EgressRequest } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { registerFormOf } from '../../../src/finder/catalogue/register.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const HOST = 'data.brreg.no';
const PATH = '/enhetsregisteret/api/enheter';
const BUSINESS = 'forretningsadresse.postnummer';
const POSTAL = 'postadresse.postnummer';
const POLICY = {
  hosts: [HOST],
  timeoutMs: 5_000,
  maxRedirects: 0,
  maxResponseBytes: 262_144,
};
// Invented numbers with a right modulus 11 check digit.
const NUMBER = '123456785';
const OTHER = '987654325';

let server: TestServer;
let reply: (req: RecordedRequest) => TestReply;
/** What the reader handed to the gate. */
let calls: { req: EgressRequest; policy: EgressPolicy }[] = [];
/** A shorter limit than the reader's for the gate behind, so a late answer fails in the test. */
let gateTimeoutMs: number | undefined;

beforeAll(async () => {
  server = await startTestServer((req) => reply(req));
  const real = createTestEgress({
    resolve: { [HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [HOST]: { address: '127.0.0.1', port: server.port } },
  });
  const recording: Egress = {
    check: (url, policy) => real.check(url, policy),
    request: (req, policy) => {
      calls.push({ req, policy });
      return real.request(req, {
        ...policy,
        ...(gateTimeoutMs === undefined ? {} : { timeoutMs: gateTimeoutMs }),
      });
    },
  };
  setEgressForTests(recording);
});

afterAll(async () => {
  setEgressForTests(null);
  await server.close();
});

beforeEach(() => {
  calls = [];
  server.requests.length = 0;
  gateTimeoutMs = undefined;
  reply = () => ({ status: 500 });
});

const json = (value: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(value),
});

const unit = (name: string, number = NUMBER, form: unknown = 'AS', more: object = {}) => ({
  respons_klasse: 'Enhet',
  organisasjonsnummer: number,
  navn: name,
  organisasjonsform: { kode: form, beskrivelse: 'Invented' },
  ...more,
});

const found = (units: unknown[], total = units.length): TestReply =>
  json({
    ...(units.length === 0 ? {} : { _embedded: { enheter: units } }),
    page: { number: 0, size: 50, totalElements: total, totalPages: 1 },
  });

const href = (path: string) => ({ href: `https://${HOST}/enhetsregisteret/api/${path}` });
const DAY = '2024-01-04';
const ACTIVITY = 'Telekommunikasjonsvirksomhet';
const address = {
  kommune: 'Oslo',
  landkode: 'NO',
  postnummer: '0150',
  adresse: ['Oslo'],
  land: 'Norge',
  kommunenummer: '0301',
  poststed: 'Oslo',
};
const trade = { kode: '41.109', beskrivelse: 'Utvikling og salg av egen fast eiendom ellers' };

/**
 * An invented unit with every field of the documentation's example of a search answer, and values as
 * long as its values: larger than a unit of the register usually is.
 */
const fullUnit = (name: string, number: string) => ({
  respons_klasse: 'Enhet',
  organisasjonsnummer: number,
  navn: name,
  organisasjonsform: {
    _links: { self: href('organisasjonsformer/AS') },
    kode: 'AS',
    utgaatt: DAY,
    beskrivelse: 'Aksjeselskap',
  },
  historiskeNavn: [
    { navn: 'OPPDIKTEDE REGISTRENE AS', fraDato: `${DAY} 19:22:18`, tilDato: `${DAY} 16:51:43` },
  ],
  postadresse: address,
  forretningsadresse: address,
  registrertIMvaregisteret: true,
  maalform: 'Bokmål',
  naeringskode1: trade,
  naeringskode2: trade,
  naeringskode3: trade,
  hjelpeenhetskode: { kode: '70.100', beskrivelse: 'Hovedkontortjenester' },
  underAvvikling: true,
  underAvviklingDato: DAY,
  registrertIStiftelsesregisteret: true,
  konkurs: true,
  konkursdato: DAY,
  tvangsavvikletPgaManglendeSlettingDato: DAY,
  tvangsopplostPgaManglendeDagligLederDato: DAY,
  tvangsopplostPgaManglendeRevisorDato: DAY,
  tvangsopplostPgaManglendeRegnskapDato: DAY,
  tvangsopplostPgaMangelfulltStyreDato: DAY,
  vedtektsdato: DAY,
  vedtektsfestetFormaal: [ACTIVITY],
  aktivitet: [ACTIVITY],
  paategninger: [
    { infotype: 'NAVN', tekst: 'Påtegning på navn', innfoertDato: DAY },
    { infotype: 'FADR', tekst: 'Påtegning på forretningsadresse', innfoertDato: DAY },
  ],
  registrertIFrivillighetsregisteret: true,
  stiftelsesdato: DAY,
  institusjonellSektorkode: { kode: '8200', beskrivelse: 'Personlig næringsdrivende' },
  registrertIForetaksregisteret: true,
  registreringsdatoEnhetsregisteret: DAY,
  hjemmeside: 'www.brreg.no',
  sisteInnsendteAarsregnskap: '2024',
  frivilligMvaRegistrertBeskrivelser: ['Utleier av bygg eller anlegg'],
  underTvangsavviklingEllerTvangsopplosning: true,
  antallAnsatte: 50,
  harRegistrertAntallAnsatte: true,
  overordnetEnhet: '376181782',
  registreringsnummerIHjemlandet: '0000804843',
  registreringsdatoAntallAnsatteNAVAaregisteret: DAY,
  registreringsdatoAntallAnsatteEnhetsregisteret: DAY,
  registreringsdatoMerverdiavgiftsregisteret: DAY,
  registreringsdatoMerverdiavgiftsregisteretEnhetsregisteret: DAY,
  registreringsdatoFrivilligMerverdiavgiftsregisteret: DAY,
  registreringsdatoForetaksregisteret: DAY,
  registreringsdatoFrivillighetsregisteret: DAY,
  registrertIPartiregisteret: true,
  registreringsdatoPartiregisteret: DAY,
  epostadresse: 'epost@epost.com',
  telefon: '91504800',
  mobil: '91504800',
  erIKonsern: true,
  fravalgRevisjonDato: DAY,
  fravalgRevisjonBeslutningsDato: DAY,
  underRekonstruksjonsforhandlingDato: DAY,
  underUtenlandskInsolvensbehandlingDato: DAY,
  kapital: {
    belop: 1_000_000_000,
    antallAksjer: 100_000_000,
    type: 'Aksjekapital',
    bundet: 10_000,
    valuta: 'NOK',
    innbetalt: 1_000_000_000,
    fulltInnbetalt: true,
    innfortDato: DAY,
  },
  foretaksformIHjemlandet: {
    kode: 'AB',
    beskrivelse: 'Privat aktiebolag',
    beskrivelseBokmaal: 'Aksjeselskap',
  },
  utenlandskRegisterNavn: 'Danish Business Register',
  utenlandskRegisterAdresse: { adresse: ['Oslo'], land: 'Norge', poststed: 'Oslo' },
  underlagtLovgivningLand: 'Danmark',
  underlagtLovgivningLandKode: 'DK',
  _links: { overordnetEnhet: href(`enheter/${number}`), self: href(`enheter/${number}`) },
});

/** Answers the two searches of a name, by the address filter of the request. */
const searches = (business: TestReply, postal: TestReply) => (req: RecordedRequest) =>
  BUSINESS in req.query ? business : postal;

const ask = (name: string, postalCode: string | null = '0150', number: string | null = null) =>
  registerFormOf('NO', { name, postalCode, number });

/** Every request the stand-in saw, and what the gate was handed for it. */
function seen(): { path: string; query: Record<string, string> }[] {
  expect(server.requests).toHaveLength(calls.length);
  for (const { req, policy } of calls) {
    expect(req.method).toBe('GET');
    expect(req.secrets).toBeUndefined();
    expect(req.body).toBeUndefined();
    expect(new URL(req.url).hostname).toBe(HOST);
    expect(policy).toEqual(POLICY);
  }
  return server.requests.map((r) => {
    expect(r.method).toBe('GET');
    expect(r.headers.host).toBe(HOST);
    expect(r.headers.accept).toBe('application/vnd.brreg.enhetsregisteret.enhet.v2+json');
    return { path: r.path, query: r.query };
  });
}

function expectNumber(number = NUMBER): void {
  expect(seen()).toEqual([{ path: `${PATH}/${number}`, query: {} }]);
}

function expectSearches(name: string, postalCode = '0150'): void {
  const query = (filter: string) => ({
    navn: name,
    navnMetodeForSoek: 'FORTLOEPENDE',
    [filter]: postalCode,
    size: '50',
  });
  const requests = seen();
  expect(requests).toHaveLength(2);
  expect(requests).toEqual(
    expect.arrayContaining([
      { path: PATH, query: query(BUSINESS) },
      { path: PATH, query: query(POSTAL) },
    ]),
  );
}

describe('registerFormOf', () => {
  it.each(['SE', 'DK', 'no', ''])('asks nothing for the country %j', async (country) => {
    const business = { name: 'Fjell AS', postalCode: '0150', number: NUMBER };
    expect(await registerFormOf(country, business)).toBeNull();
    expect(seen()).toEqual([]);
  });

  describe('by number', () => {
    it('answers the form of the unit of a good number, spaces removed', async () => {
      reply = () => json(unit('Fjell AS'));
      expect(await ask('Another name', null, '123 456 785')).toBe('AS');
      expectNumber();
    });

    it.each(['123456784', '12345678', '1234567850', '123.456.785', 'NO123456785', ''])(
      'does not ask for the malformed number %j and searches the name',
      async (number) => {
        reply = searches(found([unit('Fjell AS', OTHER, 'ENK')]), found([]));
        expect(await ask('Fjell AS', '0150', number)).toBe('ENK');
        expectSearches('Fjell AS');
      },
    );

    it('answers null for a malformed number without a postal code, and asks nothing', async () => {
      expect(await ask('Fjell AS', null, '123456784')).toBeNull();
      expect(seen()).toEqual([]);
    });

    it.each([
      ['deleted, by its date', unit('Fjell AS', NUMBER, 'AS', { slettedato: '2024-01-04' })],
      ['deleted, by its class', unit('Fjell AS', NUMBER, 'AS', { respons_klasse: 'SlettetEnhet' })],
      ['without a form', unit('Fjell AS', NUMBER, 'AS', { organisasjonsform: undefined })],
      ['with a form of one letter', unit('Fjell AS', NUMBER, 'A')],
      ['with a form in small letters', unit('Fjell AS', NUMBER, 'as')],
      ['with a form that is no text', unit('Fjell AS', NUMBER, 7)],
      ['another unit than asked', unit('Fjell AS', OTHER)],
      ['no object', [unit('Fjell AS')]],
    ])('answers null for a unit %s', async (_, body) => {
      reply = () => json(body);
      expect(await ask('Fjell AS', '0150', NUMBER)).toBeNull();
      expectNumber();
    });

    const failures: [string, TestReply][] = [
      ['404', { status: 404 }],
      ['410', { status: 410 }],
      ['500', json(unit('Fjell AS'), 500)],
      ['a redirect', { status: 302, headers: { location: `https://${HOST}${PATH}/${OTHER}` } }],
      ['text instead of JSON', { status: 200, body: '<html>AS</html>' }],
      ['an answer over the limit', json(unit('x'.repeat(262_144)))],
    ];
    it.each(failures)('answers null for %s, after one request', async (_, answer) => {
      reply = () => answer;
      expect(await ask('Fjell AS', '0150', NUMBER)).toBeNull();
      expectNumber();
    });

    it('answers null for a late answer', async () => {
      gateTimeoutMs = 300;
      reply = () => ({ hang: true });
      expect(await ask('Fjell AS', '0150', NUMBER)).toBeNull();
      expectNumber();
    });
  });

  describe('by name and postal code', () => {
    it('answers the one match by the business address', async () => {
      reply = searches(found([unit('Fjell AS')]), found([]));
      expect(await ask('Fjell AS')).toBe('AS');
      expectSearches('Fjell AS');
    });

    it('answers the one match by the postal address alone', async () => {
      reply = searches(found([]), found([unit('Fjell', OTHER, 'ENK')]));
      expect(await ask('Fjell')).toBe('ENK');
      expectSearches('Fjell');
    });

    it('counts one unit found by both searches once', async () => {
      reply = () => found([unit('Fjell AS')]);
      expect(await ask('Fjell AS')).toBe('AS');
      expectSearches('Fjell AS');
    });

    it('answers null for two units of the name, one by each address', async () => {
      reply = searches(found([unit('Fjell AS')]), found([unit('Fjell AS', OTHER)]));
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    it('answers null for two units of the name in one search, one of them deleted', async () => {
      const gone = unit('Fjell AS', OTHER, 'AS', { slettedato: '2024-01-04' });
      reply = searches(found([unit('Fjell AS'), gone]), found([]));
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    it('passes over hits of another name', async () => {
      reply = searches(found([unit('Fjell Bygg AS', OTHER), unit('Fjell AS')]), found([]));
      expect(await ask('Fjell AS')).toBe('AS');
      expectSearches('Fjell AS');
    });

    it('answers null when no hit has the name', async () => {
      reply = searches(found([unit('Fjell Bygg AS')]), found([]));
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    it('answers null for a deleted unit and for one without a readable form', async () => {
      reply = () => found([unit('Fjell AS', NUMBER, 'AS', { slettedato: '2024-01-04' })]);
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
      calls = [];
      server.requests.length = 0;
      reply = () => found([unit('Fjell AS', NUMBER, null)]);
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    const failures: [string, TestReply][] = [
      ['fails', { status: 500 }],
      ['is refused', { status: 400 }],
      ['is not there', { status: 404 }],
      ['redirects', { status: 302, headers: { location: `https://${HOST}${PATH}` } }],
      ['is text instead of JSON', { status: 200, body: 'no' }],
      ['is over the limit', found([unit('x'.repeat(262_144))])],
      ['is cut', found([unit('Fjell AS')], 2)],
      ['has no page', json({ _embedded: { enheter: [] } })],
      ['has hits counted and no list', json({ page: { totalElements: 1 } })],
      ['holds a unit that cannot be read', found([{ navn: 'Fjell AS' }])],
      ['holds a unit without a real number', found([unit('Fjell AS', '')])],
      ['lists one unit twice', found([unit('Fjell AS'), unit('Fjell AS')])],
      [
        'is not UTF-8',
        { status: 200, body: Buffer.from('{"page":{"totalElements":0},"x":"ø"}', 'latin1') },
      ],
      ['breaks off in the middle', { status: 200, body: '{"_embedded":{"enheter":[' }],
    ];
    it.each(failures)('answers null when one search %s', async (_, bad) => {
      const good = found([unit('Fjell AS')]);
      for (const answer of [searches(good, bad), searches(bad, good)]) {
        calls = [];
        server.requests.length = 0;
        reply = answer;
        expect(await ask('Fjell AS')).toBeNull();
        expectSearches('Fjell AS');
      }
    });

    it('answers null for two units of the name that have no number to tell them apart', async () => {
      reply = searches(found([unit('Fjell AS', '')]), found([unit('Fjell AS', '', 'ENK')]));
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    it.each([
      ['another form', unit('Fjell AS', NUMBER, 'ENK')],
      ['a deletion', unit('Fjell AS', NUMBER, 'AS', { slettedato: '2024-01-04' })],
    ])('answers null when the searches disagree on one unit: %s', async (_, other) => {
      const [one, two] = [found([unit('Fjell AS')]), found([other])];
      for (const answer of [searches(one, two), searches(two, one)]) {
        calls = [];
        server.requests.length = 0;
        reply = answer;
        expect(await ask('Fjell AS')).toBeNull();
        expectSearches('Fjell AS');
      }
    });

    it('reads a full page of units as large as the documentation shows them', async () => {
      const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');
      // Measured: this unit is 3,833 bytes; the documentation's own values give 3,832.
      const one = bytes(fullUnit('Sesam stasjon', NUMBER));
      expect(one).toBe(3833);
      expect(100 * one).toBeGreaterThan(POLICY.maxResponseBytes);

      const units = Array.from({ length: 50 }, (_, i) =>
        fullUnit(i === 0 ? 'Fjell AS' : `Fjell ${i} AS`, String(100_000_000 + i)),
      );
      const page = found(units);
      expect(bytes(units)).toBeLessThan(POLICY.maxResponseBytes * 0.75);
      reply = () => page;
      expect(await ask('Fjell AS')).toBe('AS');
      expectSearches('Fjell AS');
    });

    it('answers null for a name with more hits than one page', async () => {
      reply = () => found([unit('Fjell AS')], 51);
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    it('answers null when one search is late', async () => {
      gateTimeoutMs = 300;
      reply = searches(found([unit('Fjell AS')]), { hang: true });
      expect(await ask('Fjell AS')).toBeNull();
      expectSearches('Fjell AS');
    });

    it('asks only for the postal code given: the same name elsewhere is not found', async () => {
      reply = (req) =>
        Object.values(req.query).includes('0150') ? found([unit('Fjell AS')]) : found([]);
      expect(await ask('Fjell AS', '5003')).toBeNull();
      expectSearches('Fjell AS', '5003');
    });

    it('takes a postal code with spaces around and within', async () => {
      reply = () => found([unit('Fjell AS')]);
      expect(await ask('Fjell AS', ' 01 50 ')).toBe('AS');
      expectSearches('Fjell AS');
    });

    it('compares æ, ø, å and capitals folded', async () => {
      reply = () => found([unit('BLÅBÆR OG RØDBETE AS')]);
      expect(await ask('Blåbær og Rødbete as')).toBe('AS');
      expectSearches('Blåbær og Rødbete as');
    });

    it('takes a form with a Norwegian letter', async () => {
      reply = () => found([unit('Fjell', NUMBER, 'BØ')]);
      expect(await ask('Fjell')).toBe('BØ');
      expectSearches('Fjell');
    });

    it('sends &, #, % and a line break inside the value of the name alone', async () => {
      const name = 'A&size=1 #B %26 &postadresse.postnummer=9999\nC';
      reply = () => found([unit(name)]);
      expect(await ask(name)).toBe('AS');
      expectSearches(name);
    });

    it.each([null, '', '150', '01500', 'NO-0150', 'abcd'])(
      'asks nothing without a postal code of four digits (%j)',
      async (postalCode) => {
        expect(await ask('Fjell AS', postalCode)).toBeNull();
        expect(seen()).toEqual([]);
      },
    );

    it.each(['', '  ', '---', 'x'.repeat(181)])('asks nothing for the name %j', async (name) => {
      expect(await ask(name)).toBeNull();
      expect(seen()).toEqual([]);
    });
  });
});
