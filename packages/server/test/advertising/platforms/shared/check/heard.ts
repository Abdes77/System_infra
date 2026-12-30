// One request of a fixture, heard: everything a `Heard` says against the fixture and the lists.
import { isDeepStrictEqual } from 'node:util';
import { startOfLocalDay } from '@erp/scheduling';
import type {
  WireContext,
  WireRequest,
} from '../../../../../src/advertising/transport/wire-types.ts';
import type { RecordedFixture } from '../fixtures.ts';
import { type Heard, OBJECT_KINDS, type ObjectKind, type Speaker } from '../speaker.ts';
import type { ForeignId, HearingSubject } from '../speaker-check.ts';
import { type Expected, without } from './lists.ts';
import { type Places, placesOf, stands } from './request.ts';
import {
  asJson,
  type Branch,
  isBranch,
  isObject,
  messageOf,
  show,
  spotsOf,
  textsOf,
  wholesOf,
} from './values.ts';

/** A build fixture ready to be heard. `input` is as JSON (`asJson`). */
export interface Case {
  fixture: RecordedFixture;
  input: Branch;
  expected: Expected;
  /** The recorded request, and the one the operation builds now; null when it builds none. */
  recorded: WireRequest;
  built: WireRequest | null;
}

/** What a speaker is made for: a fixture, or a value that is given beside them. */
export type Asked = Pick<RecordedFixture, 'name' | 'operation' | 'ctx' | 'input'>;

export function hearWith(
  subject: HearingSubject,
  { fixture }: { fixture: Asked },
  request: WireRequest,
  foreign?: ForeignId,
): Heard {
  return hearBy(subject.speakerFor(fixture, foreign), fixture.ctx, request);
}
export const hearBy = (speaker: Speaker, ctx: WireContext, request: WireRequest): Heard =>
  speaker.hear(request, { asPage: pageOf(speaker.platform, ctx), now: ctx.now });
/** Only at Meta a request carries the token of a Page (`Heard.asPage`). */
const pageOf = (platform: string, ctx: WireContext) =>
  platform === 'meta' ? ctx.identityId : null;

/** Each place where what was heard, or read, is not what was asked or given. */
export function* differences(
  got: unknown,
  wanted: unknown,
  path: string,
  how: 'heard' | 'read' = 'heard',
): Generator<string> {
  if (isDeepStrictEqual(got, wanted)) return;
  const lists = Array.isArray(got) && Array.isArray(wanted) && got.length === wanted.length;
  if (isBranch(got) && isBranch(wanted) && (lists || (isObject(got) && isObject(wanted)))) {
    for (const name of new Set([...Object.keys(wanted), ...Object.keys(got)])) {
      const here = lists ? `${path}[${name}]` : [path, name].filter(Boolean).join('.');
      yield* differences(got[name], wanted[name], here, how);
    }
    return;
  }
  const sameText = !isBranch(got) && !isBranch(wanted) && String(got) === String(wanted);
  yield sameText
    ? `"${path}" is ${how} as the ${typeof got} ${show(got)}, not as the ${typeof wanted}`
    : `"${path}" is ${how} as ${show(got)}, not as ${show(wanted)}`;
}

/** What a member's name says its id is. A dataset is where Meta counts a conversion. */
const KIND_OF_MEMBER: Readonly<Record<string, readonly ObjectKind[]>> = {
  campaignId: ['campaign'],
  adGroupId: ['ad_group'],
  adGroupIds: ['ad_group'],
  adId: ['ad'],
  formId: ['lead_form'],
  leadFormId: ['lead_form'],
  conversionId: ['conversion', 'dataset'],
  identityId: ['identity'],
  pageId: ['identity'],
  platformLeadId: ['lead'],
  reportId: ['report', 'task'],
  places: ['place'],
  excludedPlaces: ['place'],
  targets: ['target'],
  images: ['image'],
  logos: ['image'],
  videos: ['video'],
};
const PARENT_OF: Readonly<Record<string, ObjectKind>> = {
  ad_group: 'campaign',
  ad: 'ad_group',
  keyword: 'ad_group',
};
const isKind = (x: unknown): x is ObjectKind => (OBJECT_KINDS as readonly unknown[]).includes(x);

/** The kinds the members of the input say this id has; none where no member says one. */
function kindsOf(id: string, value: unknown, list = ''): ObjectKind[] {
  if (!isBranch(value)) return [];
  return Object.entries(value).flatMap(([name, part]): ObjectKind[] => {
    const member = Array.isArray(value) ? list : name;
    if (isBranch(part)) return kindsOf(id, part, member);
    if (typeof part !== 'string' || !wholesOf(part).includes(id)) return [];
    const { kind } = value;
    if (name === 'parentId')
      return Object.hasOwn(PARENT_OF, String(kind)) ? [PARENT_OF[String(kind)] as ObjectKind] : [];
    if ((name === 'id' || name === 'platformId') && isKind(kind)) return [kind];
    const said = name === 'id' || name === 'platformId' ? list : member;
    return Object.hasOwn(KIND_OF_MEMBER, said) ? [...(KIND_OF_MEMBER[said] ?? [])] : [];
  });
}

export function namedBy(subject: HearingSubject, { fixture, input }: Case): readonly string[] {
  const { operation, ctx } = fixture;
  if (!Object.hasOwn(subject.namedIds, operation)) return [];
  return subject.namedIds[operation]?.(input, ctx) ?? [];
}

/** The members of an input whose text is an id. */
export function idsIn(value: unknown, member = ''): string[] {
  if (!isBranch(value)) return /^id$|Ids?$/.test(member) ? textsOf(value) : [];
  return Object.entries(value).flatMap(([name, part]) =>
    idsIn(part, Array.isArray(value) ? member : name),
  );
}

/** The parts of an address too: LinkedIn gives one to send a picture to, and the picture's id stands in it. */
const partsOf = (text: string): string[] =>
  /^https:\/\/\S+$/.test(text) ? [text, ...text.split(/[/?&=]+/)] : wholesOf(text);

function* idProblems(
  subject: HearingSubject,
  item: Case,
  heard: Heard,
  places: Places,
): Generator<string> {
  const { ctx } = item.fixture;
  const { objectIds, objectKinds } = heard;
  const named = namedBy(subject, item);
  const asNamed = isDeepStrictEqual([...objectIds], [...named]);
  if (!asNamed) {
    yield `the ids are heard as ${show(objectIds)}, not as ${show(named)}`;
  }
  const { accountId, managerId, identityId } = ctx;
  const given = new Set(textsOf([item.input, accountId, managerId, identityId]).flatMap(partsOf));
  for (const id of objectIds) if (!given.has(id)) yield `the id ${id} is heard, which nobody gave`;
  // `namedIds` may have forgotten it as the speaker did, and no input has it.
  if (identityId !== null && stands(places, identityId) && !objectIds.includes(identityId)) {
    const asValue = [...textsOf(item.expected.wanted), ctx.accountId, ctx.managerId];
    if (!asValue.includes(identityId)) yield `the identity ${identityId} is named and not heard`;
  }
  // Of other ids nothing says what kind they must have.
  if (objectKinds === undefined || !asNamed) return;
  if (objectKinds.length !== objectIds.length) {
    yield `${objectKinds.length} kinds are heard for ${objectIds.length} ids`;
    return;
  }
  for (const [at, id] of objectIds.entries()) {
    const said = kindsOf(id, item.input);
    if (id === identityId) said.push('identity');
    const kind = objectKinds[at] as ObjectKind;
    if (said.length > 0 && !said.includes(kind)) {
      yield `the kind of the id ${id} is heard as ${kind}, not as ${[...new Set(said)].join(' or ')}`;
    }
  }
}

/** Whether a request names the account; Meta writes it as `act_<id>`. */
const namesAccount = (places: Places, id: string): boolean =>
  stands(places, id) || stands(places, `act_${id}`);

/**
 * The accounts a list of accounts goes through: at some platforms each has requests of its own, and the
 * cursor says whose turn it is (at Google in base64). Each counts only where the request names it.
 */
function turnsOf({ fixture, input }: Case, places: Places): string[] {
  if (fixture.operation !== 'listAccounts') return [];
  const { accountId, managerId } = fixture.ctx;
  const cursor = typeof input.cursor === 'string' ? input.cursor : '';
  const texts = [cursor, Buffer.from(cursor, 'base64url').toString()];
  return [accountId, managerId ?? '', ...texts.flatMap((text) => text.split(/[^A-Za-z0-9-]+/))]
    .filter(Boolean)
    .filter((id) => namesAccount(places, id));
}

/**
 * Whose account and which manager. What the request names must be heard, and nothing else; an operation of
 * our manager account has the manager's id as the account of its context. A request that names no account
 * may be heard with none, or with the owner the speaker looked up.
 */
function* accountProblems(item: Case, heard: Heard, places: Places): Generator<string> {
  const { ctx, operation } = item.fixture;
  const { accountId, managerId } = heard;
  const turns = turnsOf(item, places);
  const own = [ctx.accountId, item.input.accountId].filter((id) => typeof id === 'string');
  if (accountId === null) {
    const unheard = own.filter((id) => id !== managerId && namesAccount(places, id));
    if (unheard.length > 0) yield `the account ${unheard.join(', ')} is named and not heard`;
  } else if (!own.includes(accountId) && !turns.includes(accountId)) {
    yield `the account is heard as ${accountId}, not as ${own.join(' or ')}`;
  }
  const over = [ctx.managerId, operation.startsWith('manager.') ? ctx.accountId : null];
  const managers = over.filter((id) => id !== null);
  if (managerId === null) {
    const unheard = managers.filter((id) => id !== accountId && stands(places, id));
    if (unheard.length > 0) yield `the manager ${unheard.join(', ')} is named and not heard`;
  } else if (!managers.includes(managerId) && !turns.includes(managerId)) {
    yield `the manager is heard as ${managerId}, not as ${managers.join(' or ') || 'none'}`;
  }
}

const seconds = (at: number): number => Math.floor(at / 1000);

/** The day begins in the account's zone or, at LinkedIn, in UTC; one that has begun starts now. */
function* startProblems({ fixture, input }: Case, startAt: string): Generator<string> {
  const { now, timeZone } = fixture.ctx;
  const { startDay } = input;
  if (typeof startDay !== 'string') {
    if (seconds(Date.parse(startAt)) === seconds(Date.parse(now))) return;
    yield `the start is heard as ${startAt}, and the input names no day`;
    return;
  }
  const starts = [timeZone, 'UTC'].map((zone) =>
    Math.max(startOfLocalDay(startDay, zone).getTime(), Date.parse(now)),
  );
  if (starts.some((at) => seconds(at) === seconds(Date.parse(startAt)))) return;
  yield `the start is heard as ${startAt}, not as the beginning of ${startDay}`;
}

/** What is wrong with one request as it is heard; `heard` is null when it was not. */
export function hearOnce(
  subject: HearingSubject,
  item: Case,
  request: WireRequest,
): { heard: Heard | null; problems: string[] } {
  const { fixture, expected } = item;
  const { ctx, name, operation } = fixture;
  const { sameRequest } = subject.kit;
  let heard: Heard;
  try {
    heard = hearWith(subject, item, request);
  } catch (error) {
    return { heard: null, problems: [`${name} is not heard: ${messageOf(error)}`] };
  }
  const under = [name, operation].find((key) => Object.hasOwn(sameRequest, key));
  const asked = under === undefined ? operation : sameRequest[under];
  if (heard.operation !== asked) {
    return { heard, problems: [`${name} is heard as ${heard.operation}, not as ${asked}`] };
  }

  const problems: string[] = [];
  let got: unknown = heard.input;
  for (const { key, path } of expected.unheard) {
    const there = spotsOf({ root: got }, path);
    if (there.length === 0 || (path === '' && isDeepStrictEqual(got, {}))) continue;
    const value = show(there[0]?.owner[there[0].key]);
    problems.push(`unheard: ${key} names "${path}", and ${name} is heard with it as ${value}`);
    got = without(got, path);
  }
  const places = placesOf(request);
  const wrong = [
    ...differences(got, expected.wanted, ''),
    ...idProblems(subject, item, heard, places),
    ...accountProblems(item, heard, places),
  ];
  const page = pageOf(subject.speakerFor(fixture).platform, ctx);
  if (heard.asPage !== page) wrong.push(`the Page is heard as ${heard.asPage}, not as ${page}`);
  if (heard.currency !== undefined && heard.currency !== ctx.currency) {
    wrong.push(`the currency is heard as ${heard.currency}, not as ${ctx.currency}`);
  }
  if (heard.startAt !== undefined) wrong.push(...startProblems(item, heard.startAt));
  problems.push(...wrong.map((what) => `${name}: ${what}`));
  return { heard, problems };
}

/** The value with one text in place of another. */
const withText = (value: unknown, from: string, to: string): unknown =>
  JSON.parse(JSON.stringify(value), (_key, part: unknown) => (part === from ? to : part));

/** An account id of the same form that the fixture does not have. */
const otherAccount = (id: string): string =>
  /\d/.test(id) ? id.replace(/\d/g, (digit) => String(9 - Number(digit))) : `${id}-other`;

/**
 * The recorded request once more for each id it names, also one that is heard in the input alone (a
 * place). The id now belongs to another tenant, and all but the account is heard as without that. Where
 * the request names no account and the speaker looks the owner up, the first id decides (what something is
 * made below, or what is changed), so that one gives the other tenant's account.
 */
export function* foreignProblems(
  subject: HearingSubject,
  item: Case,
  plain: Heard,
): Generator<string> {
  const { ctx, name } = item.fixture;
  const places = placesOf(item.recorded);
  const isNamed = plain.accountId !== null && namesAccount(places, plain.accountId);
  const inInput = idsIn(item.input).filter((id) => stands(places, id));
  for (const id of new Set([...plain.objectIds, ...inInput])) {
    if (id === ctx.accountId || id === ctx.managerId) continue;
    const accountId = otherAccount(ctx.accountId);
    const what = `${name}, the id ${id} of another tenant`;
    let heard: Heard;
    try {
      heard = hearWith(subject, item, item.recorded, { id, accountId });
    } catch (error) {
      yield `${what} is refused: ${messageOf(error)}`;
      continue;
    }
    // Judged below. An input that names the owner names the other one now.
    const but = ({ accountId: _judged, input, ...rest }: Heard) =>
      asJson({ ...rest, input: withText(asJson(input), accountId, ctx.accountId) });
    const other = [...differences(but(heard), but(plain), '')];
    if (other.length > 0) yield `${what} is not heard as it stands: ${other.join(', ')}`;
    const looksFirst = plain.accountId !== null && !isNamed && id === plain.objectIds[0];
    const right = looksFirst
      ? [accountId]
      : isNamed
        ? [plain.accountId]
        : [plain.accountId, accountId];
    if (!right.includes(heard.accountId)) {
      yield `${what} is heard with the account ${heard.accountId}, not with ${right.join(' or ')}`;
    }
  }
}
