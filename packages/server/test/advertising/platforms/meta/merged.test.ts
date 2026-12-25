// @vitest-environment node
// The door that is in `main` over every request our wire can build (Q41.1552): what it refuses, and
// which ids it wants vouched for. TADF2S09a gives `objectIds` by the table below. The looks are the
// door's own; for the manager's calls `sendManager` itself runs, with its surroundings replaced, so
// that its own look for a Page's token runs too. Nothing is sent and no database is read.
import { wire } from '@erp/ads-wire-meta';
import { describe, expect, it, vi } from 'vitest';
import type { PlanPlace } from '../../../../../ads/src/model.ts';
import type { WireRequest } from '../../../../../ads-wire-meta/src/wire.ts';
import {
  isUsPlace,
  needsEuropeanNames,
} from '../../../../src/advertising/platforms/meta/countries.ts';
import { PAGE_OPERATIONS } from '../../../../src/advertising/platforms/meta/pages.ts';
import {
  asksForPageToken,
  checkAccount,
  named,
} from '../../../../src/advertising/transport/accounts.ts';
import { sendManager } from '../../../../src/advertising/transport/managed.ts';
import { ADS_PLATFORMS } from '../../../../src/advertising/transport/platforms.ts';
import { staysInAccount } from '../../../../src/advertising/transport/reach.ts';
import { onlyReduces } from '../../../../src/advertising/transport/reduces.ts';
import { checkRequest } from '../../../../src/advertising/transport/request.ts';
import { allOperations, type WireFixture, wireFixtures } from './fixtures.ts';

vi.mock('../../../../src/advertising/transport/connected.ts', async (original) => ({
  ...(await original<object>()),
  closedFor: async () => null,
  noteWrongAccount: async () => {},
  sendThrough: async () => ({ kind: 'answered' }),
}));
vi.mock('../../../../src/advertising/transport/fake.ts', async (original) => ({
  ...(await original<object>()),
  fakeManager: () => ({}),
  managerOf: async () => ({ externalId: '2001' }),
}));

const KINDS = 'campaign adset ad page instagram form picture video dataset lead'.split(' ');
const PICTURE = '0a1b2c3d4e5f60718293a4b5c6d7e8f9';

/**
 * One line for each build fixture: `fixture | door | ids | answer`. The ids are those the request
 * names as object or identity, each with its kind: the binding's `objectIds`. `+` marks an id that
 * stands in no request and is vouched for all the same: the Page whose token `listLeads` is sent with.
 * Answer `not_managed`: a connected account may send it, our manager's credential may not.
 */
const TABLE = `
createAccount/build-billing-group | manager |  | ok
createAccount/build-billing-none | manager |  | ok
createAccount/build-billing-text | manager |  | ok
createAd/build-image | tenant | adset:5001 page:3001 picture:${PICTURE} | ok
createAd/build-image-no-description | tenant | adset:5001 page:3001 picture:${PICTURE} | ok
createAd/build-lead-form | tenant | adset:5001 page:3001 picture:${PICTURE} form:9001 | ok
createAd/build-lead-form-video | tenant | adset:5001 page:3001 picture:${PICTURE} video:8001 form:9001 | ok
createAd/build-phone | tenant | adset:5001 page:3001 picture:${PICTURE} | ok
createAd/build-video | tenant | adset:5001 page:3001 picture:${PICTURE} video:8001 | ok
createAd/build-video-no-description | tenant | adset:5001 page:3001 picture:${PICTURE} video:8001 | ok
createAdGroup/build-bid-cap | tenant | campaign:4001 | ok
createAdGroup/build-calls | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-category | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-europe | tenant | campaign:4001 | ok
createAdGroup/build-language-unknown | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-leads | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-places | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-sales | tenant | campaign:4001 | ok
createAdGroup/build-start-today | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-target-cost | tenant | campaign:4001 page:3001 | ok
createAdGroup/build-visits | tenant | campaign:4001 | ok
createAdGroup/build-whole-unit | tenant | campaign:4001 | ok
createAdOnInstagram/build | tenant | adset:5001 page:3001 instagram:17841400000000001 picture:${PICTURE} | ok
createAdOnInstagram/build-lead-form | tenant | adset:5001 page:3001 instagram:17841400000000001 picture:${PICTURE} form:9001 | ok
createCampaign/build-bid-cap | tenant |  | ok
createCampaign/build-calls | tenant |  | ok
createCampaign/build-category | tenant |  | ok
createCampaign/build-category-radius | tenant |  | ok
createCampaign/build-leads | tenant |  | ok
createCampaign/build-sales | tenant |  | ok
createCampaign/build-target-cost | tenant |  | ok
createCampaign/build-visits | tenant |  | ok
createCampaign/build-whole-unit | tenant |  | ok
createConversion/build | tenant |  | ok
createLeadForm/build | tenant | page:3001 | ok
createPageInstagram/build | tenant | page:3001 | not_managed
findAccounts/build | manager |  | ok
findAccounts/build-cursor | manager |  | ok
findByMarker/build | tenant |  | ok
findByMarker/build-ad | tenant | adset:5001 | ok
findByMarker/build-ad-group | tenant | campaign:4001 | ok
findTargets/build | tenant |  | ok
findTargets/build-country | tenant |  | ok
findTargets/build-interest | tenant |  | ok
getAccount/build | tenant |  | ok
getLead/build | tenant | lead:910000000000001 | ok
getObject/build-ad | tenant | ad:6001 | ok
getObject/build-ad-group | tenant | adset:5001 | ok
getObject/build-campaign | tenant | campaign:4001 | ok
identityState/build | manager |  | ok
listAccounts/build | discovery |  | ok
listAccounts/build-cursor | discovery |  | ok
listConversions/build | tenant |  | ok
listConversions/build-cursor | tenant |  | ok
listIdentities/build | discovery |  | ok
listIdentities/build-cursor | discovery |  | ok
listLeadForms/build | tenant | page:3001 | ok
listLeadForms/build-cursor | tenant | page:3001 | ok
listLeads/build | tenant | form:9001 +page:3001 | ok
listLeads/build-day | tenant | form:9001 +page:3001 | ok
listObjects/build-ad | tenant |  | ok
listObjects/build-ad-group | tenant |  | ok
listObjects/build-campaign | tenant |  | ok
listObjects/build-parent | tenant | adset:5001 | ok
listObjects/build-parent-campaign | tenant | campaign:4001 | ok
readAccountCounter/build | tenant |  | ok
readDsaDefaults/build | tenant |  | ok
readFigures/build-account | tenant |  | ok
readFigures/build-ad | tenant |  | ok
readFigures/build-ad-group | tenant |  | ok
readFigures/build-campaign | tenant |  | ok
readPageFields/build | tenant | page:3001 | ok
readPageInstagram/build | tenant | page:3001 | not_managed
readSpendByCountry/build | tenant |  | ok
readSpendByCountry/build-cursor | tenant |  | ok
removeLeadField/build | tenant | page:3001 | ok
removeLeadField/build-one | tenant | page:3001 | ok
requestIdentity/build | manager | page:3001 | ok
sendResults/build-all-refused | tenant | dataset:7700001 | ok
sendResults/build-lead-id | tenant | dataset:7700001 lead:12345678901234567 lead:23456789012345679 lead:34567890123456781 | ok
sendResults/build-lead-id-value | tenant | dataset:7700001 lead:12345678901234567 | ok
sendResults/build-qualified | tenant | dataset:7700001 | ok
sendResults/build-refused | tenant | dataset:7700001 | ok
sendResults/build-won | tenant | dataset:7700001 | ok
sendResults/build-won-no-value | tenant | dataset:7700001 | ok
setAccountCap/build-jpy | tenant |  | ok
setAccountCap/build-usd | tenant |  | ok
setAccountCap/build-whole-unit | tenant |  | ok
setAccountCap/build-zero | tenant |  | ok
setAccountCap/build-zero-jpy | tenant |  | ok
setBid/build-ad-group | tenant | adset:5001 | ok
setBid/build-campaign | tenant | campaign:4001 | ok
setBid/build-target-cost | tenant | adset:5001 | ok
setBid/build-whole-unit | tenant | adset:5001 | ok
setBudget/build-jpy | tenant | campaign:4001 | ok
setBudget/build-usd | tenant | campaign:4001 | ok
setBudget/build-whole-unit | tenant | campaign:4001 | ok
setDsaDefaults/build | tenant |  | ok
setEndDay/build | tenant | adset:5001 | ok
setEndDay/build-clock-change | tenant | adset:5001 | ok
setStatus/build-active | tenant | campaign:4001 | ok
setStatus/build-active-ad | tenant | ad:6001 | ok
setStatus/build-paused-ad-group | tenant | adset:5001 | ok
setStatus/build-removed | tenant | campaign:4001 | ok
subscribeLeads/build | tenant | page:3001 | ok
subscribeLeads/build-again | tenant | page:3001 | ok
subscribeLeads/build-several | tenant | page:3001 | ok
uploadImage/build | tenant |  | ok
uploadImage/build-png | tenant |  | ok
uploadVideo/build | tenant |  | ok
videoState/build | tenant | video:8001 | ok
`;

type Door = 'tenant' | 'discovery' | 'manager';
interface Line {
  file: string;
  door: Door;
  /** As the table has them: `campaign:4001`, `+page:3001`. */
  entries: string[];
  /** The ids the request names, and those of them with a `+`. */
  ids: string[];
  extra: string[];
  kinds: string[];
  answer: 'ok' | 'not_managed';
}

const lines: Line[] = TABLE.trim()
  .split('\n')
  .map((text) => {
    const [file = '', door, list = '', answer] = text.split('|').map((part) => part.trim());
    const entries = list.split(' ').filter(Boolean);
    const id = (entry: string) => entry.slice(entry.indexOf(':') + 1);
    return {
      file,
      door: door as Door,
      entries,
      ids: entries.filter((e) => !e.startsWith('+')).map(id),
      extra: entries.filter((e) => e.startsWith('+')).map(id),
      kinds: entries.map((e) => e.slice(0, e.indexOf(':')).replace('+', '')),
      answer: answer as Line['answer'],
    };
  });

const builds = new Map(
  wireFixtures.filter((f) => f.kind === 'build').map((f) => [f.file.replace('.json', ''), f]),
);

function fixture(line: Pick<Line, 'file'>): WireFixture {
  const found = builds.get(line.file);
  if (!found) throw new Error(`${line.file} is no build fixture`);
  return found;
}

function build(file: string, input?: Record<string, unknown>): WireRequest {
  const one = fixture({ file });
  const operation = allOperations.get(one.operation);
  if (!operation) throw new Error(`${one.operation} is no operation`);
  return operation.build(one.ctx, input ?? one.input);
}

/** A tenant's account below our manager, and one it connected itself. */
type Row = { externalId: string; parentExternalId: string | null };
const MANAGED: Row = { externalId: '1001', parentExternalId: '2001' };
const CONNECTED: Row = { externalId: '1001', parentExternalId: null };
const ROWS: Row[] = [MANAGED, CONNECTED];

/** `ids` as `sendWire` gets them: a request with an empty list gets no `objects`. */
function atTenant(
  request: WireRequest,
  ids: readonly string[] | null,
  row: Row = CONNECTED,
): string {
  const answer = checkAccount({
    platform: 'meta',
    request,
    row,
    accountOf: wire.accountOf(request),
    ...(ids === null ? {} : { objects: { ids, owned: true } }),
  });
  return answer.ok ? 'ok' : answer.reason;
}
const given = (line: Line): string[] | null => {
  const all = [...line.ids, ...line.extra];
  return all.length ? all : null;
};

const objectsNamed = (request: WireRequest): string[] => [
  ...new Set(
    named('meta', request)
      .ids.filter(({ role }) => role === 'object' || role === 'identity')
      .map(({ id }) => id),
  ),
];

/**
 * Another id than the one given: a 9 behind it. A lead id of 17 digits has no room for that, so its
 * last digit is changed.
 */
const another = (id: string) => (id.length === 17 ? changedAtTheEnd(id) : `${id}9`);
const changedAtTheEnd = (id: string) => `${id.slice(0, -1)}${(Number(id.at(-1)) + 1) % 10}`;

/** The manager's door, as `sendManager` runs it. */
async function atManager(request: WireRequest, target: string | undefined, owned = true) {
  const answer = await sendManager({
    platform: 'meta',
    tenantId: 'tenant',
    hosts: ADS_PLATFORMS.meta.hosts,
    request,
    accountOf: wire.accountOf,
    ...(target === undefined ? {} : { target: { id: target, owned: async () => owned } }),
  });
  return answer.kind === 'not_sent' ? answer.reason : answer.kind;
}

async function answerOf(line: Line): Promise<string> {
  const request = build(line.file);
  checkRequest('meta', ADS_PLATFORMS.meta.hosts, request);
  if (line.door === 'manager') {
    const sent = await atManager(request, line.ids[0]);
    return sent === 'answered' ? 'ok' : sent;
  }
  if (line.door === 'discovery') {
    const answer = checkAccount({ door: 'discovery', platform: 'meta', request });
    return answer.ok ? 'ok' : answer.reason;
  }
  if (asksForPageToken(request)) return 'page_token';
  const [managed, connected] = ROWS.map((row) => atTenant(request, given(line), row));
  if (connected !== 'ok') return connected as string;
  if (managed !== 'ok') return managed as string;
  return staysInAccount('meta', request, given(line) !== null) ? 'ok' : 'not_managed';
}

/** The request with one text of its address and body in the place of another. */
function swapped(request: WireRequest, from: string, to: string): WireRequest {
  const change = (text: string) => text.replaceAll(from, to);
  const copy = {
    ...request,
    url: change(request.url),
    ...(typeof request.body === 'string' ? { body: change(request.body) } : {}),
  };
  expect(copy).not.toEqual(request);
  return copy;
}

const tenant = lines.filter((line) => line.door === 'tenant');
const ofAccount = tenant.filter((line) => wire.accountOf(build(line.file)) !== null);
const ofObject = tenant.filter((line) => line.ids.length > 0 && !ofAccount.includes(line));
const byName = (list: Line[]) => list.map((line) => [line.file, line] as const);

describe('the table', () => {
  it('has one line for every build fixture, and every operation has one', () => {
    expect(lines.map((line) => line.file)).toEqual([...builds.keys()].sort());
    const covered = new Set(lines.map((line) => fixture(line).operation));
    expect([...covered].sort()).toEqual([...allOperations.keys()].sort());
    expect(allOperations.size).toBe(40);
  });

  it('sends each operation to its door and knows its kinds', () => {
    const discovery = ['listAccounts', 'listIdentities'];
    for (const line of lines) {
      const { operation } = fixture(line);
      const door = operation.startsWith('manager.')
        ? 'manager'
        : discovery.includes(operation)
          ? 'discovery'
          : 'tenant';
      expect([line.file, line.door]).toEqual([line.file, door]);
      expect(line.kinds.filter((kind) => !KINDS.includes(kind))).toEqual([]);
      if (line.extra.length) expect(PAGE_OPERATIONS).toContain(operation);
      // `sendWireAsPage` sends nothing when its Page is not among the ids given.
      if (PAGE_OPERATIONS.has(operation)) expect([line.file, ...line.kinds]).toContain('page');
    }
  });

  it('gives an id the same kind in every line', () => {
    const kinds = new Map<string, string>();
    for (const line of lines) {
      const ids = line.entries.map((entry) => entry.replace('+', '').split(':'));
      for (const [kind = '', id = ''] of ids) {
        expect([line.file, id, kind]).toEqual([line.file, id, kinds.get(id) ?? kind]);
        kinds.set(id, kind);
      }
    }
  });

  it.each(byName(lines))('%s: the door answers as the line says', async (_file, line) => {
    expect(await answerOf(line)).toBe(line.answer);
  });

  it.each(byName(lines))('%s: names the ids of the line and no other', (_file, line) => {
    const request = build(line.file);
    if (line.door === 'manager') {
      const answer = checkAccount({
        door: 'manager',
        platform: 'meta',
        request,
        manager: fixture(line).ctx.accountId,
        accountOf: wire.accountOf(request),
      });
      expect(answer.ok && answer.open.map(({ id }) => id)).toEqual(line.ids);
      expect(answer.ok && answer.needsTarget).toBe(line.ids.length > 0);
    } else expect(objectsNamed(request).sort()).toEqual([...line.ids].sort());
  });

  it('is refused in these two requests only, and only with our manager', () => {
    const refused = lines.filter((line) => line.answer !== 'ok');
    expect(refused.map((line) => `${line.file} ${line.answer}`)).toEqual([
      'createPageInstagram/build not_managed',
      'readPageInstagram/build not_managed',
    ]);
  });

  it('knows which requests end spending, and which ask Meta for Pages', () => {
    const where = (look: (request: WireRequest) => boolean) =>
      lines.filter((line) => look(build(line.file))).map((line) => line.file);
    expect(where((request) => onlyReduces('meta', request))).toEqual([
      'setStatus/build-paused-ad-group',
      'setStatus/build-removed',
    ]);
    // None of the tenant's door, where this is refused; the other two doors look for themselves.
    expect(where((request) => asksForPageToken(request))).toEqual([
      'identityState/build',
      'listIdentities/build',
      'listIdentities/build-cursor',
      'requestIdentity/build',
    ]);
  });
});

describe("a copy of a request that is not the tenant's own", () => {
  it.each(byName(ofAccount))('%s: another tenant and another account', (_file, line) => {
    const request = build(line.file);
    const other = swapped(request, 'act_1001', 'act_1002');
    for (const row of ROWS) {
      expect(atTenant(request, given(line), { ...row, externalId: '1002' })).toBe('account_of');
      expect(atTenant(other, given(line), row)).toBe('account_of');
    }
  });

  it.each(byName(tenant.filter((line) => line.ids.length > 0)))(
    '%s: each id swapped, and each left out',
    (_file, line) => {
      const request = build(line.file);
      for (const id of line.ids) {
        const other = swapped(request, id, another(id));
        const rest = [...line.ids, ...line.extra].filter((one) => one !== id);
        for (const row of ROWS) {
          expect(atTenant(other, given(line), row)).toBe('other_object');
          expect(atTenant(request, rest, row)).toBe('other_object');
        }
      }
    },
  );

  it.each(byName(ofObject))('%s: nothing given is refused', (_file, line) => {
    for (const row of ROWS) expect(atTenant(build(line.file), null, row)).toBe('no_account');
  });

  it("is refused at the manager's door too", async () => {
    for (const line of lines.filter((one) => one.door === 'manager')) {
      const request = build(line.file);
      const [page] = line.ids;
      expect(await atManager(swapped(request, '/2001', '/2002'), page)).toBe('wrong_account');
      if (page === undefined) continue;
      expect(await atManager(swapped(request, page, `${page}9`), page)).toBe('wrong_account');
      expect(await atManager(request, undefined)).toBe('wrong_account');
      expect(await atManager(request, page, false)).toBe('wrong_account');
    }
  });

  it('the binding names the campaign of a new ad set all the same: the door lets one of a goal without a Page pass without a word about it, for a connected account', () => {
    const silent = tenant.filter(
      (line) =>
        fixture(line).operation === 'createAdGroup' && atTenant(build(line.file), null) === 'ok',
    );
    expect(silent.map((line) => line.file.split('build-')[1])).toEqual([
      'bid-cap',
      'europe',
      'sales',
      'visits',
      'whole-unit',
    ]);
    for (const line of silent) {
      expect(line.kinds).toEqual(['campaign']);
      // With our manager's credential the second look refuses an id nobody has vouched for.
      expect(staysInAccount('meta', build(line.file), false)).toBe(false);
    }
  });
});

describe('the id of a lead', () => {
  const file = 'sendResults/build-lead-id-value';
  const { input } = fixture({ file });
  const [result] = input.results as object[];
  const withLead = (platformLeadId: string) =>
    build(file, { ...input, results: [{ ...result, platformLeadId }] });

  it('is read, wanted and passed up to 17 digits, and another id is refused', () => {
    // 2^53 and the number behind it are one number to JavaScript.
    for (const lead of [
      '123456789012345',
      '9007199254740991',
      '9007199254740993',
      '12345678901234567',
      '99999999999999999',
    ]) {
      const request = withLead(lead);
      expect(objectsNamed(request)).toEqual(['7700001', lead]);
      for (const row of ROWS) {
        expect(atTenant(request, ['7700001', lead], row)).toBe('ok');
        expect(atTenant(request, ['7700001'], row)).toBe('other_object');
        expect(atTenant(request, ['7700001', changedAtTheEnd(lead)], row)).toBe('other_object');
        for (const other of [another(lead), changedAtTheEnd(lead)]) {
          const copy = swapped(request, lead, other);
          expect(atTenant(copy, ['7700001', lead], row)).toBe('other_object');
        }
      }
      expect(staysInAccount('meta', request, true)).toBe(true);
    }
  });

  it('stands in the table as the input has it', () => {
    const withLeads = lines.filter(
      (line) => fixture(line).operation === 'sendResults' && line.kinds.includes('lead'),
    );
    expect(withLeads.map((line) => line.file)).toEqual([
      'sendResults/build-lead-id',
      'sendResults/build-lead-id-value',
    ]);
    for (const line of withLeads) {
      const results = fixture(line).input.results as { platformLeadId: string }[];
      expect(line.ids.slice(1)).toEqual(results.map((one) => one.platformLeadId));
    }
  });
});

describe('the shapes of places', () => {
  type Found = Extract<
    ReturnType<typeof wire.operations.findTargets.parse>,
    { ok: true }
  >['value'][number];

  it('takes a place of the plan and one that Meta found', () => {
    const ofPlan = (places: PlanPlace[]) => needsEuropeanNames(places);
    const found = (place: Found) => isUsPlace(place);
    const place = { country: 'DE', region: null, city: null, postalCode: null };
    expect(ofPlan([{ ...place, radiusKm: null, latitude: null, longitude: null }])).toBe(true);
    expect(found({ id: 'country:US', label: 'United States' })).toBe(true);
  });
});
