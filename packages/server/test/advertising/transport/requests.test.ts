// Proves the sample file of TADHS12a, not the product: that every sample is a request a wire could
// hand over, that every swapped form differs from its sample in one place, and that no operation
// or kind of the five wire specs is missing.
import { describe, expect, it } from 'vitest';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest, WireSecretName } from '../../../src/advertising/transport/wire-types.ts';
import {
  foreignId,
  idPattern,
  OVERRIDE_HEADERS,
  SAMPLES,
  type Sample,
  type SampleKind,
  type Swap,
} from './requests.ts';

const PLATFORMS: BuiltAdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];
const words = (text: string) => text.trim().split(/\s+/);

/** Written from the wire specs: the members of `operations` and `manager`, and the side operations. */
const OPERATIONS: Readonly<Record<BuiltAdsPlatform, string[]>> = {
  // TADG Q41.603, Q41.614, Q41.626.
  google: words(`
    listAccounts getAccount listObjects getObject findByMarker findTargets readFigures
    readSearchTerms createCampaign createAdGroup createAd createKeywords addNegativeKeywords
    setStatus setBudget setEndDay setBid setAccountCap uploadImage listLeadForms createLeadForm
    listLeads listConversions createConversion sendResults
    createAccount findAccounts closeAccount
    createAssetGroup linkCampaignAssets accountCapFor readAccountBudget`),
  // TADF Q41.704.
  meta: words(`
    listAccounts getAccount listIdentities listObjects getObject findByMarker findTargets
    readFigures createCampaign createAdGroup createAd setStatus setBudget setEndDay setBid
    setAccountCap uploadImage uploadVideo videoState listLeadForms createLeadForm subscribeLeads
    listLeads getLead listConversions createConversion sendResults
    createAccount findAccounts requestIdentity identityState`),
  // TADB Q41.803, Q41.814, Q41.815; TADB2 Q41.1558.
  microsoft: words(`
    listAccounts getAccount listObjects getObject findByMarker findTargets submitReport pollReport
    downloadReport createCampaign createAdGroup createAd createKeywords addNegativeKeywords
    setStatus setBudget setEndDay setBid uploadImage listConversions createConversion sendResults
    createAccount findAccounts
    setTargets readTargets setIntent placesFileUrl placesFile createPhone attachPhone
    searchOrders addOrder changeOrder endOrder`),
  // TADT Q41.902; the last row TADMS07 (Q41.1212).
  tiktok: words(`
    listAccounts getAccount listIdentities listObjects getObject findByMarker findTargets
    readFigures createCampaign createAdGroup createAd setStatus setBudget setEndDay setBid
    uploadImage uploadVideo videoState listLeadForms listLeads listConversions createConversion
    sendResults createAccount findAccounts readBalance moveBalance
    listTransfers closeAccount listTrades listLinkedIdentities`),
  // TADL Q41.1010 to Q41.1025; TADL2 Q41.1586.
  linkedin: words(`
    listAccounts getAccount listIdentities listObjects getObject findByMarker findTargets
    readFigures createCampaign createAdGroup createAd startImageUpload uploadImage setStatus
    setBudget setEndDay setBid listLeadForms createLeadForm listLeads listConversions
    createConversion sendResults createAccount findAccounts requestIdentity identityState
    closeAccount imageState`),
};

const KINDS: Readonly<Record<BuiltAdsPlatform, SampleKind[]>> = {
  google: ['account', 'object', 'upload', 'manager', 'none'],
  meta: ['account', 'object', 'identity', 'upload', 'manager', 'none'],
  microsoft: ['account', 'object', 'upload', 'download', 'manager', 'none'],
  tiktok: ['account', 'object', 'identity', 'upload', 'download', 'manager', 'none'],
  linkedin: ['account', 'object', 'identity', 'upload', 'manager', 'none'],
};

/** TADH's Q41.418: the secrets a platform has. */
const SECRETS: Readonly<Record<BuiltAdsPlatform, WireSecretName[]>> = {
  google: ['oauthAccessToken'],
  meta: ['oauthAccessToken', 'appSecretProof'],
  microsoft: ['oauthAccessToken', 'developerToken'],
  tiktok: ['oauthAccessToken', 'clientId'],
  linkedin: ['oauthAccessToken'],
};

const onHost = (host: string, hosts: readonly string[]): boolean =>
  hosts.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h));

const idsOf = (s: Sample): string[] => [
  ...new Set([s.account, ...(s.manager ? [s.manager] : []), ...s.objects, ...s.identities]),
];

const text = (r: WireRequest): string =>
  JSON.stringify([r.url, r.headers, typeof r.body === 'string' ? r.body : null]);

/** Percent-encoding taken off, as often as it was put on; a lone `%` stays. */
const decoded = (value: string): string => {
  let out = value;
  for (let i = 0; i < 3; i += 1)
    out = out.replace(/%([0-9A-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  return out;
};

const count = (value: string, id: string): number => value.match(idPattern(id, 'g'))?.length ?? 0;

/** How much of the list `a` is taken out and how much put in to get `b`, in one stretch. */
function stretch(a: string[], b: string[]): { removed: number; added: number } {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end))
    end += 1;
  return { removed: a.length - start - end, added: b.length - start - end };
}

/** The address changes in one segment of the path or in one member of the query, never in both. */
function oneInAddress(a: string, b: string): boolean {
  const [pathA = '', ...queryA] = a.split('?');
  const [pathB = '', ...queryB] = b.split('?');
  const path = stretch(pathA.split('/'), pathB.split('/'));
  const query = stretch(queryA.join('?').split('&'), queryB.join('?').split('&'));
  if (pathA === pathB) return query.removed <= 1 && query.added <= 2;
  // A kind word and the id behind it are two segments of one name.
  return queryA.join('?') === queryB.join('?') && path.removed <= 2 && path.added <= 3;
}

/** How many members of two JSON values differ; a member renamed counts once. */
function differences(a: unknown, b: unknown): number {
  if (JSON.stringify(a) === JSON.stringify(b)) return 0;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return 1;
  if (Array.isArray(a) !== Array.isArray(b)) return 1;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const gone = Object.keys(x).filter((k) => !(k in y)).length;
  const come = Object.keys(y).filter((k) => !(k in x)).length;
  return Object.keys(x)
    .filter((k) => k in y)
    .reduce((sum, k) => sum + differences(x[k], y[k]), Math.max(gone, come));
}

/** Which parts of the request differ; a header renamed in letter case is one part. */
function changedParts(a: WireRequest, b: WireRequest): string[] {
  const names = [...new Set([...Object.keys(a.headers), ...Object.keys(b.headers)])];
  const headers = names.filter((n) => a.headers[n] !== b.headers[n]);
  const renamed =
    headers.length === 2 &&
    headers[0]?.toLowerCase() === headers[1]?.toLowerCase() &&
    headers.filter((n) => n in a.headers).length === 1 &&
    headers.filter((n) => n in b.headers).length === 1;
  return [
    ...(a.url === b.url ? [] : ['url']),
    ...(renamed ? ['header'] : headers.map(() => 'header')),
    ...(Buffer.from(a.body ?? '').equals(Buffer.from(b.body ?? '')) ? [] : ['body']),
  ];
}

/** What is wrong with a swapped form; empty when it changes one place alone. */
function faults(s: Sample, swap: Swap): string[] {
  const a = s.request;
  const b = swap.request;
  const out: string[] = [];
  const rest = (r: WireRequest) =>
    JSON.stringify([r.method, r.secrets, r.maxRequestBytes, r.maxResponseBytes]);
  if (rest(a) !== rest(b)) out.push('something beside address, headers and body differs');
  const parts = changedParts(a, b);
  if (parts.length !== 1) out.push(`parts changed: ${parts.join(', ') || 'none'}`);

  const lost = idsOf(s).filter((id) => count(text(b), id) < count(text(a), id));
  if (lost.length > 1) out.push(`more than one id taken away: ${lost.join(', ')}`);
  for (const id of lost)
    if (count(text(a), id) - count(text(b), id) !== 1) out.push(`${id} taken from two places`);

  if (parts[0] === 'url' && !oneInAddress(a.url, b.url)) out.push('two places of the address');
  if (parts[0] === 'body') {
    const changed = differences(JSON.parse(String(a.body)), JSON.parse(String(b.body)));
    // None: a member written twice, of which a parser keeps the other one.
    const grew = String(b.body).length > String(a.body).length;
    if (changed > 1 || (changed === 0 && !grew)) out.push(`${changed} members of the body`);
  }
  for (const id of idsOf(s))
    if (!lost.includes(id) && count(text(b), id) < count(text(a), id)) out.push(`loses ${id}`);

  if (swap.what.startsWith('method override')) {
    const added = [...OVERRIDE_HEADERS.filter((h) => h in b.headers)].length;
    const member = /[?&"](method|batch)[="]/.test(`${b.url}${String(b.body ?? '')}`);
    if (added !== 1 && !member) out.push('no override in it');
  } else if (!swap.what.includes("our manager's id")) {
    const all = decoded(text(b));
    if (!idsOf(s).some((id) => all.includes(foreignId(id)))) out.push('no foreign id in it');
  }
  return out;
}

/** Ids inside a GAQL text are not places a check reads. */
const namingText = (r: WireRequest): string => {
  if (typeof r.body !== 'string') return text(r);
  const { query: _query, ...members } = JSON.parse(r.body) as Record<string, unknown>;
  return text({ ...r, body: JSON.stringify(members) });
};

describe('the one-place check', () => {
  const [s] = SAMPLES.tiktok.filter((x) => x.operation === 'setEndDay');
  if (!s) throw new Error('no sample');
  const swapped = (change: Partial<WireRequest>): Swap => ({
    what: 'account: plain',
    request: { ...s.request, ...change },
  });

  it('refuses a form that changes two places, or none', () => {
    const other = String(s.request.body)
      .replace(s.account, foreignId(s.account))
      .replace(s.objects[0] ?? '', foreignId(s.objects[0] ?? ''));
    expect(faults(s, swapped({ body: other }))).not.toEqual([]);
    expect(faults(s, swapped({}))).not.toEqual([]);
    expect(
      faults(
        s,
        swapped({
          url: `${s.request.url}?advertiser_id=${foreignId(s.account)}`,
          body: String(s.request.body).replace(s.account, foreignId(s.account)),
        }),
      ),
    ).not.toEqual([]);
    const one = String(s.request.body).replace(s.account, foreignId(s.account));
    expect(faults(s, swapped({ body: one }))).toEqual([]);
  });
});

describe.each(PLATFORMS)('the samples of %s', (platform) => {
  const samples = SAMPLES[platform];

  it('are requests of the platform, on its hosts, with exactly their placeholders', () => {
    for (const s of samples) {
      const { request } = s;
      const where = `${s.operation} ${request.method} ${request.url}`;
      expect(s.platform, where).toBe(platform);
      const url = new URL(request.url);
      expect(url.protocol, where).toBe('https:');
      expect(url.username + url.password + url.port + url.hash, where).toBe('');
      expect(onHost(url.hostname, ADS_PLATFORMS[platform].hosts), where).toBe(true);
      expect(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], where).toContain(request.method);

      const open = `${request.url} ${Object.values(request.headers).join(' ')}`;
      const used = [...open.matchAll(/\{\{secret:([A-Za-z]+)\}\}/g)].map((m) => m[1]);
      expect([...new Set(used)].sort(), where).toEqual([...request.secrets].sort());
      for (const name of request.secrets) expect(SECRETS[platform], where).toContain(name);
      for (const [name, value] of Object.entries(request.headers))
        if (/^(authorization|access-token|developertoken)$/i.test(name))
          expect(value, where).toMatch(/^(Bearer )?\{\{secret:[A-Za-z]+\}\}$/);

      if (typeof request.body === 'string') {
        expect(() => JSON.parse(request.body as string), where).not.toThrow();
        expect(request.body, where).toBe(JSON.stringify(JSON.parse(request.body)));
        expect(request.body, where).not.toContain('{{secret:');
      }
      expect(new URL(s.page).protocol, where).toBe('https:');
      expect(s.read, where).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('name the ids they say they name, and no other of the platform', () => {
    const known = new Set(samples.flatMap((s) => [...idsOf(s), ...(s.target ? [s.target] : [])]));
    for (const s of samples) {
      const where = `${s.operation} ${s.request.url}`;
      const all = text(s.request);
      for (const id of [...s.objects, ...s.identities])
        expect(count(all, id), `${where}: ${id}`).toBeGreaterThan(0);
      if (s.accountOf !== null && s.accountOf !== 'throws')
        expect(count(all, s.accountOf), where).toBeGreaterThan(0);
      if (s.target) expect(count(all, s.target), where).toBeGreaterThan(0);
      const listed = [...idsOf(s), s.target];
      for (const id of known)
        if (count(namingText(s.request), id) > 0) expect(listed, `${where}: ${id}`).toContain(id);
      for (const id of idsOf(s)) expect(count(all, foreignId(id)), where).toBe(0);
    }
  });

  it('cover every operation and every kind of the wire spec', () => {
    expect([...new Set(samples.map((s) => s.operation))].sort()).toEqual(
      [...OPERATIONS[platform]].sort(),
    );
    expect([...new Set(samples.map((s) => s.kind))].sort()).toEqual([...KINDS[platform]].sort());
  });

  it('change one place alone in every swapped form', () => {
    for (const s of samples) {
      expect(new Set(s.swapped.map((w) => w.what)).size, s.operation).toBe(s.swapped.length);
      for (const swap of s.swapped)
        expect(faults(s, swap), `${s.operation} ${s.request.url}: ${swap.what}`).toEqual([]);
    }
  });

  it('turn every id a request names against another tenant, in every form that applies', () => {
    for (const s of samples) {
      const whats = s.swapped.map((w) => w.what);
      for (const name of OVERRIDE_HEADERS)
        expect(whats).toContain(`method override: header ${name}`);
      if (platform === 'meta')
        for (const member of ['method', 'batch']) {
          expect(whats).toContain(`method override: query member ${member}`);
          if (s.request.body !== undefined)
            expect(whats).toContain(`method override: body member ${member}`);
        }
      // LinkedIn's upload address is opaque: nothing in it is searched for ids.
      if (s.request.url.includes('/dms-uploads/')) continue;
      for (const id of idsOf(s)) {
        if (count(text(s.request), id) === 0) continue;
        const own = whats.filter((w) => w.includes(` ${id} in `));
        for (const form of [
          /: plain/,
          /: percent-encoded once/,
          /: percent-encoded twice/,
          /: trailing dot/,
          /: trailing slash/,
          /repeated/,
          /: (as a|header repeated)/,
        ])
          expect(
            own.some((w) => form.test(w)),
            `${s.operation} ${s.request.url}: ${id} ${form}`,
          ).toBe(true);
      }
    }
  });

  it('use each special form somewhere', () => {
    const all = samples.flatMap((s) => s.swapped.map((w) => w.what)).join('\n');
    expect(all).toContain('letter case');
    expect(all).toContain('nested one level deeper');
    // LinkedIn writes its ids only inside URNs and member names: none can become a number.
    if (platform !== 'linkedin') expect(all).toContain('as a number');
    expect(all).toContain('a second account');
  });
});

describe('the cases the brief names', () => {
  const find = (platform: BuiltAdsPlatform, test: (s: Sample) => boolean) =>
    SAMPLES[platform].filter(test);

  it('has Meta requests that name objects only, one of them by `?ids=`', () => {
    const only = find('meta', (s) => s.accountOf === null && s.objects.length > 0);
    expect(only.some((s) => s.request.url.includes('?ids='))).toBe(true);
    expect(only.length).toBeGreaterThan(5);
  });

  it('has objects in a body without an account at TikTok and LinkedIn', () => {
    for (const [platform, path] of [
      ['tiktok', '/event/track/'],
      ['linkedin', '/rest/conversionEvents'],
    ] as const) {
      const [first] = find(platform, (s) => s.request.url.endsWith(path));
      expect(first?.accountOf).toBeNull();
      expect(first?.objects.length).toBeGreaterThan(0);
    }
  });

  it('has a Microsoft account whose customer id is not our manager’s', () => {
    const managers = find('microsoft', (s) => s.kind === 'manager').map((s) => s.account);
    const tenants = find('microsoft', (s) => s.request.headers.CustomerId !== undefined);
    for (const s of tenants) {
      expect(s.request.headers.CustomerId).toBe(s.manager);
      expect(managers).not.toContain(s.manager);
      expect(s.swapped.map((w) => w.request.headers.CustomerId)).toContain(managers[0]);
    }
  });
});
