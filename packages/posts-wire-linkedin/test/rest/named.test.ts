// @vitest-environment node
// The wrapper between the shared cases and the wire changes the names of `names.ts` and nothing else: else it
// could hide what the shared cases would have seen.
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED, type PostWire, type WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { json, mediaOf, planOf } from '../../../posts/test/walk/run.ts';
import { linkedin } from '../../src/index.ts';
import { named } from './named.ts';
import { NAMES, nameOf, urnOf } from './names.ts';
import { stageOf } from './stage.ts';

interface Used {
  post: string;
  comment: string;
  person: string;
  other: string;
}
/** Names the shared cases use, the URNs behind them, and ids that stand in no table. */
const BY_NAME: Used = { post: 'p', comment: 'c', person: 'person-1', other: 'person-2' };
const swapped = (used: Used, change: (id: string) => string): Used => ({
  post: change(used.post),
  comment: change(used.comment),
  person: change(used.person),
  other: change(used.other),
});
const BY_URN = swapped(BY_NAME, urnOf);
const ELSE: Used = {
  post: 'urn:li:ugcPost:7000000000000000004',
  comment: 'urn:li:comment:(urn:li:ugcPost:7000000000000000004,7000000000000000003)',
  person: 'urn:li:person:zZ9yXw',
  other: 'urn:li:organization:1000009',
};

const ACCOUNT = { externalId: '1000001', parentExternalId: null, facts: NO_ACCOUNT_FACTS };
const ORG = 'urn:li:organization:1000001';
const TIME = 1_800_000_000_000;
const SINCE = '2027-01-15T08:00:00.000Z';
const refused = json(403, { status: 403, message: 'Example message' });

/** Every member of the wire, called with these ids and answers that hold their URNs. */
function said(wire: PostWire, ids: Used): Record<string, unknown> {
  const { comments, figures, facts, readFacts, edit, remove } = wire as Required<PostWire>;
  const { hook, list, notices, one, answer, names } = comments as Required<typeof comments>;
  const urns = swapped(ids, urnOf);
  const [, thread, number] = /^urn:li:comment:\((.+),([0-9]+)\)$/.exec(urns.comment) ?? [];
  const plan = planOf('1000001', { externalId: ids.post, sentAt: SINCE, now: SINCE });
  const listed = { ...plan, externalId: null };
  const pictured = { ...listed, media: [mediaOf()] };
  const post = {
    id: urns.post,
    author: ORG,
    commentary: `Hello ${urns.post}`,
    lifecycleState: 'PUBLISHED',
    createdAt: TIME,
    publishedAt: TIME,
  };
  const comment = {
    actor: urns.person,
    commentUrn: urns.comment,
    id: number,
    object: thread,
    created: { actor: urns.person, time: TIME },
    message: { text: `Hi ${urns.person}` },
  };
  const row = {
    notificationId: 1,
    action: 'COMMENT',
    organizationalEntity: ORG,
    sourcePost: thread,
    generatedActivity: urns.comment,
    lastModifiedAt: TIME,
    decoratedSourcePost: { entity: urns.post, owner: ORG },
  };
  const both = (read: (r: WireResponse) => unknown, body: unknown, status = 200) => [
    read(json(status, body)),
    read(refused),
  ];
  const type = urns.post.startsWith('urn:li:share:') ? 'share' : 'ugcPost';
  const start = { uploadUrl: 'https://www.linkedin.com/dms-uploads/x', image: 'urn:li:image:X' };
  const roles = [{ state: 'APPROVED', role: 'ADMINISTRATOR', organizationTarget: ORG }];
  const name = { id: 1_000_001, localizedName: 'Page' };
  const notice = new TextEncoder().encode(
    JSON.stringify({ type: 'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS', notifications: [row] }),
  );
  const sending = linkedin.prepare(pictured, NOTHING_PREPARED);
  const personId = urns.person.replace('urn:li:person:', '');
  const people = { [`(id:${personId})`]: { id: personId, localizedFirstName: 'Ada' } };
  const refs = [ids.person, ids.other];
  return {
    network: wire.network,
    hosts: wire.hosts,
    uploadHosts: wire.uploadHosts,
    accounts: wire.accounts(null),
    readAccounts: both((r) => wire.readAccounts(r, null), { elements: roles }),
    facts: facts(ACCOUNT),
    readFacts: both((r) => readFacts(r, ACCOUNT), { results: { 1000001: name } }),
    prepare: [wire.prepare(pictured, NOTHING_PREPARED), wire.prepare(plan, NOTHING_PREPARED)],
    readPrepare: both((r) => wire.readPrepare(r, pictured, NOTHING_PREPARED), { value: start }),
    publish: wire.publish(plan, NOTHING_PREPARED, 'key'),
    readPublish: [
      wire.readPublish(json(201, {}, { 'x-restli-id': urns.post }), plan, NOTHING_PREPARED),
      wire.readPublish(refused, plan, NOTHING_PREPARED),
    ],
    look: [
      wire.look(plan, NOTHING_PREPARED, null),
      wire.look(listed, NOTHING_PREPARED, null),
      wire.look(listed, NOTHING_PREPARED, '50'),
    ],
    readLook: [
      both((r) => wire.readLook(r, plan, NOTHING_PREPARED, null), post),
      both((r) => wire.readLook(r, plan, NOTHING_PREPARED, null), {
        ...post,
        lifecycleState: 'PUBLISH_REQUESTED',
        publishedAt: undefined,
      }),
      both((r) => wire.readLook(r, listed, NOTHING_PREPARED, null), { elements: [post] }),
    ],
    edit: edit(ACCOUNT, ids.post, `To ${urns.post}`),
    remove: remove(ACCOUNT, ids.post),
    'comments.hook.verify': [hook.verify({}, notice, 's'), hook.verify({}, notice, '')],
    'comments.hook.read': [hook.read(notice), hook.read(new Uint8Array([255]))],
    'comments.list.request': [
      list.request(ACCOUNT, ids.post, null, null),
      list.request(ACCOUNT, ids.post, ids.comment, '50'),
    ],
    'comments.list.read': [
      both((r) => list.read(r, ACCOUNT, ids.post, null, null), { elements: [comment] }),
      both((r) => list.read(r, ACCOUNT, ids.post, ids.comment, null), {
        elements: [{ ...comment, id: '7', commentUrn: undefined, parentComment: urns.comment }],
      }),
    ],
    'comments.notices.request': notices.request(ACCOUNT, SINCE, null),
    'comments.notices.read': both((r) => notices.read(r, ACCOUNT, SINCE, null), {
      elements: [row],
    }),
    'comments.one.request': one.request(ACCOUNT, ids.comment),
    'comments.one.read': both((r) => one.read(r, ACCOUNT, ids.comment), comment),
    'comments.answer.request': answer.request(ACCOUNT, ids, `To ${urns.person}`),
    'comments.answer.read': both((r) => answer.read(r), { ...comment, actor: ORG }, 201),
    'comments.names.request': [
      names.request(ACCOUNT, refs, null),
      names.request(ACCOUNT, refs, 'people'),
    ],
    'comments.names.read': both((r) => names.read(r, refs, 'people'), { results: people }),
    'figures.most': figures.most,
    'figures.request': figures.request(ACCOUNT, [ids.post]),
    'figures.read': both((r) => figures.read(r, [ids.post]), {
      elements: [{ [type]: urns.post, totalShareStatistics: { impressionCount: 7 } }],
    }),
    accountOf: sending && wire.accountOf(sending),
    errorOf: [wire.errorOf(refused), wire.errorOf(json(200, {}))],
  };
}

/** The paths of all members, however deep. */
const membersOf = (x: object, at = ''): string[] =>
  Object.entries(x).flatMap(([key, one]) =>
    typeof one === 'object' && one !== null && !Array.isArray(one)
      ? membersOf(one, `${at}${key}.`)
      : [`${at}${key}`],
  );
/** `x` with the name in the place of each URN that stands alone, and of no part of a text. */
function renamed(x: unknown): unknown {
  if (typeof x === 'string') return nameOf(x);
  if (Array.isArray(x)) return x.map(renamed);
  if (typeof x !== 'object' || x === null || x instanceof Uint8Array) return x;
  return Object.fromEntries(Object.entries(x).map(([key, one]) => [key, renamed(one)]));
}

describe('the wire by names', () => {
  const wrapped = named(linkedin);

  it('has every member of the wire and no other, and every one is tried here', () => {
    expect(membersOf(wrapped).sort()).toEqual(membersOf(linkedin).sort());
    expect(Object.keys(said(linkedin, BY_URN)).sort()).toEqual(membersOf(linkedin).sort());
  });

  it('writes the same requests for a name as the wire for its URN, and says the same by names', () => {
    const [own, by] = [said(linkedin, BY_URN), said(wrapped, BY_NAME)];
    for (const [member, one] of Object.entries(own)) {
      expect(by[member], member).toEqual(renamed(one));
    }
    // What the answers held was read, and no refusal was compared with another.
    const told = JSON.stringify(by);
    for (const word of ['"p"', '"c"', '"person-1"', 'Ada', '"published"', '"candidates"']) {
      expect(told).toContain(word);
    }
  });

  it('is the wire itself for ids that stand in no table', () => {
    expect(said(wrapped, ELSE)).toEqual(said(linkedin, ELSE));
  });

  it('lets any word through, both ways', () => {
    for (const word of ['', '1000001', 'constructor', '__proto__', 'toString', 'P', 'person-8']) {
      expect(urnOf(word)).toBe(word);
      expect(nameOf(word)).toBe(word);
    }
    for (const name of NAMES) {
      expect(nameOf(urnOf(name))).toBe(name);
      expect(nameOf(name)).toBe(name);
      expect(urnOf(urnOf(name))).toBe(urnOf(name));
    }
    expect(new Set(NAMES.map(urnOf)).size).toBe(NAMES.length);
  });

  it('is a plain object like its stage, for the shared cases derive others from both', () => {
    const stage = stageOf();
    for (const one of [stage, stage.network, stage.wire, stage.wire.comments]) {
      expect(Object.getPrototypeOf(one)).toBe(Object.prototype);
    }
  });
});
