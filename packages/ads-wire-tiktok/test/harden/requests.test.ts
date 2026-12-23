// @vitest-environment node
// Hostile inputs, over all operations: whatever a text holds, the request keeps its host and path
// and says exactly what was given, or `build` refuses. And whatever is changed in a finished
// request, `accountOf` never gives our account for a request that names another one.
import { describe, expect, it } from 'vitest';
import { wire } from '../../src/index.ts';
import type { WireRequest } from '../../src/wire.ts';
import {
  BASE,
  type BuildFixture,
  CASES,
  leavesOf,
  type Member,
  member,
  sentOf,
  TOKEN,
  withAt,
} from './common.ts';

const OTHER = '7999999999999999999';
const HOSTILE: Record<string, string> = {
  quotes: `a"b'c\\"},"advertiser_id":"${OTHER}"`,
  'line breaks': 'a\r\nHost: example.com\r\n\r\n\u2028b',
  separators: `a&advertiser_id=${OTHER}#b?c=d;e+f`,
  'codes of a url': '%00%0d%0a%2e%2e%2f%26advertiser_id%3D1',
  'steps in a path': '../../../bc/transfer/?bc_id=1',
  'another host': '@example.com/https://example.com:8443/',
  emoji: 'a \u{1F600}\u{1F468}\u200D\u{1F469}\u200D\u{1F467} b',
  'a byte order mark and a zero': '\uFEFFa\u0000b\u202Eb',
  '10,000 characters': 'x'.repeat(10_000),
  '10,000 digits': '7'.repeat(10_000),
  'half a character': 'a\ud83d',
  'the placeholder': TOKEN,
  'the placeholder of another secret': '{{secret:developerToken}}',
  'the placeholder, spelt otherwise': '{{ SECRET :oauthAccessToken}}',
  'a proto key': '{"__proto__":{"advertiser_id":"1"}}',
  nothing: '',
  spaces: ' \t ',
};
/**
 * Members that are given and not sent, so that nothing of them can be found in the request. Each
 * is named by `WIRE_NOTES` or is a word that only a person reads.
 */
const NOT_SENT: Record<string, string[]> = {
  createAd: ['businessName', 'campaignId', 'finalUrl', 'requestId', 'images', 'ratio', 'marker'],
  createAdGroup: ['label', 'requestId', 'marker'],
  createCampaign: ['label', 'requestId', 'marker', 'places', 'languages', 'targets'],
  createConversion: ['kind'],
  'manager.createAccount': ['marker', 'street', 'city', 'region', 'postalCode', 'identityId'],
  'manager.moveBalance': ['requestId'],
  findTargets: ['country'],
  findByMarker: ['marker'],
  getObject: ['parentId'],
  setEndDay: ['campaignId'],
  setStatus: ['parentId'],
  // The file is that of the task; `formId` only says whose leads they are.
  listLeads: ['from', 'formId'],
  // These name no account of `ctx`: they look for accounts, or name an event set.
  listAccounts: ['accountId'],
  sendResults: [
    ...['accountId', 'clickIds', 'platformLeadId', 'email', 'phone', 'consent'],
    ...['currency', 'kind', 'at', 'key'],
  ],
};
/** Members of the context that say how to write a request, not what is in it. */
const CONTEXT_ONLY = ['currency', 'timeZone', 'identityId', 'managerId', 'now'];

function checkSafe(request: WireRequest, path: string, where: string): void {
  const { protocol, host, pathname, hash, username, password } = new URL(request.url);
  expect(`${protocol}//${host}${pathname}`, where).toBe(path);
  expect(hash + username + password, where).toBe('');
  // The gate refuses anything but printable signs here.
  expect(request.url, where).toMatch(/^[!-~]+$/);
  for (const text of Object.values(request.headers)) expect(text, where).toMatch(/^[ -~]*$/);
  expect(request.headers['Access-Token'], where).toBe(TOKEN);
  expect(request.secrets, where).toEqual(['oauthAccessToken']);
  const written = decodeURIComponent(request.url) + String(request.body ?? '');
  expect(written, where).not.toMatch(/\{\{\s*secret\s*:/i);
}

/** The refusal's message, or null for a request. */
function build({ operation }: Member, ctx: unknown, input: unknown): WireRequest | string {
  try {
    return operation.build(ctx as never, input);
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return (error as Error).message;
  }
}

describe.each(CASES)('%s', (name, one) => {
  it('sends a hostile text as it is, or refuses it', () => {
    for (const { file, ctx, input, request } of one.builds) {
      const path = request.url.split('?')[0] as string;
      for (const [what, text] of Object.entries(HOSTILE)) {
        const places: [unknown, unknown, string[]][] = [
          ...leavesOf(input)
            .filter(([, value]) => typeof value === 'string')
            .map(([at]): [unknown, unknown, string[]] => [ctx, withAt(input, at, text), at]),
          ...['accountId', 'managerId', 'identityId', 'currency', 'timeZone', 'now'].map(
            (key): [unknown, unknown, string[]] => [withAt(ctx, [key], text), input, [key]],
          ),
        ];
        for (const [ownCtx, ownInput, at] of places) {
          const where = `${file}, ${at.join('.')}: ${what}`;
          const built = build(one, ownCtx, ownInput);
          if (typeof built === 'string') {
            // A refusal of ours, which names a field and never quotes the text.
            expect(built, where).toMatch(/^ads-wire-tiktok: [a-z_]+: [\w.-]+$/);
            continue;
          }
          checkSafe(built, path, where);
          const known = [...(NOT_SENT[name] ?? []), ...(at.length === 1 ? CONTEXT_ONLY : [])];
          // Nothing in a member that may be empty is left out.
          if (text.trim() === '' || at.some((key) => known.includes(key))) continue;
          const sent = leavesOf(sentOf(built)).map(([, value]) => value);
          expect(sent.includes(text) || sent.includes(text.trim()), `${where}: not sent`).toBe(
            true,
          );
        }
      }
    }
  });

  it('names our account whatever a text says', () => {
    for (const { file, ctx, input, account } of one.builds) {
      for (const [what, text] of Object.entries(HOSTILE)) {
        for (const [at] of leavesOf(input).filter(([, value]) => typeof value === 'string')) {
          const built = build(one, ctx, withAt(input, at, text));
          if (typeof built === 'string') continue;
          expect(wire.accountOf(built), `${file}, ${at.join('.')}: ${what}`).toBe(account);
        }
      }
    }
  });

  it('is not taken for a request of ours once it names another account', () => {
    for (const { file, request, account } of one.builds) {
      for (const [how, changed] of tampered(request, account)) {
        let seen: string | null = 'throws';
        try {
          seen = wire.accountOf(changed);
        } catch (error) {
          expect((error as Error).message, how).toMatch(/^ads-wire-tiktok: account_of: /);
        }
        if (how.startsWith('changed')) expect(['throws', OTHER], `${file}, ${how}`).toContain(seen);
        else expect(seen, `${file}, ${how}`).toBe('throws');
      }
    }
  });

  it('names the same account or none once the fields moved', () => {
    for (const { file, request, account } of one.builds) {
      const [path = '', query] = request.url.split('?');
      const fields = sentOf(request);
      const moved: WireRequest =
        query === undefined
          ? { ...request, url: `${path}?${queryOf(fields)}`, body: '{}' }
          : { ...request, url: path, body: JSON.stringify(fields) };
      let seen: string | null = account;
      try {
        seen = wire.accountOf(moved);
      } catch {
        // Refused is as good.
      }
      expect(seen, file).toBe(account);
    }
  });
});

const queryOf = (fields: Record<string, unknown>): string =>
  Object.entries(fields)
    .map(([key, value]) => {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      return `${encodeURIComponent(key)}=${encodeURIComponent(text)}`;
    })
    .join('&');

/** The request with another account in place of ours or beside it. */
function tampered(request: WireRequest, account: string | null): [string, WireRequest][] {
  const { url, body } = request;
  const field = /\/bc\/|\/balance\//.test(url) ? 'bc_id' : 'advertiser_id';
  const beside = url.includes('?') ? '&' : '?';
  const added: [string, WireRequest][] = [
    ['beside, in the query', { ...request, url: `${url}${beside}${field}=${OTHER}` }],
    ['beside, as a list', { ...request, url: `${url}${beside}advertiser_ids=["${OTHER}","1"]` }],
    ['beside, after a fragment', { ...request, url: `${url}#${field}=${OTHER}` }],
    ['beside, coded', { ...request, url: `${url}${beside}${field.replace('_', '%5F')}=${OTHER}` }],
    ['beside, in capitals', { ...request, url: `${url}${beside}${field.toUpperCase()}=${OTHER}` }],
  ];
  if (typeof body === 'string') {
    const pair = `"${field}":"${OTHER}"`;
    added.push(
      ['beside, first in the body', { ...request, body: body.replace('{', `{${pair},`) }],
      ['beside, last in the body', { ...request, body: body.replace(/\}$/, `,${pair}}`) }],
      ['beside, deep in the body', { ...request, body: body.replace(/\}$/, `,"x":[{${pair}}]}`) }],
      ['beside, as bytes', { ...request, body: new TextEncoder().encode(`{${pair},${body}`) }],
    );
  } else {
    added.push(['beside, in a body', { ...request, body: `{"${field}":"${OTHER}"}` }]);
  }
  if (account === null) return added;
  const swap = (text: string) => text.replaceAll(account, OTHER);
  const changed = { ...request, url: swap(url) };
  return [
    ...added,
    ['changed', typeof body === 'string' ? { ...changed, body: swap(body) } : changed],
  ];
}

describe('one by one', () => {
  it('every request goes below one address', () => {
    for (const [, { builds }] of CASES) {
      for (const { request } of builds) expect(request.url.startsWith(BASE)).toBe(true);
    }
  });

  it('an ad leads to a web address, not to a script or a file', () => {
    const one = member('createAd');
    const website = one.builds.find(({ file }) => file === 'build-website-tt-user.json');
    const { ctx, input } = website as BuildFixture;
    for (const finalUrl of [
      ...['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'www.example.com'],
      ...['//example.com', 'https://', 'https://example.com/a b', ' https://example.com/'],
    ]) {
      expect(build(one, ctx, { ...(input as object), finalUrl }), finalUrl).toBe(
        'ads-wire-tiktok: not_supported: finalUrl',
      );
    }
  });

  it('no address of a person leaves as the key of a result, also when it is given nowhere else', () => {
    const one = member('sendResults');
    const { ctx, input } = one.builds.find(({ file }) => file === 'build-crm.json') as BuildFixture;
    const [first] = (input as { results: object[] }).results;
    for (const key of ['eva@example.com', 'won:Eva.Berg@mail.example.com:1', 'eva%40example.com']) {
      const results = [{ ...first, key, email: null, phone: null }];
      const request = build(one, ctx, { ...(input as object), results }) as WireRequest;
      expect(String(request.body)).not.toContain('example.com');
    }
  });
});
