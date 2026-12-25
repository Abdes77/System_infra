// @vitest-environment node
// Every way to lose a post: a caller that goes by section 6 of docs/design/part-58.md
// (`pretended/caller.ts`) sends through the wire to the small Google, whatever is lost, repeated or late.
// Seven wrong wires show that these histories would notice. The words in square brackets are looked for by
// `autobuild/archive/TPO12/steps/tpo12-checks.mjs`.
import {
  type LookAnswer,
  type LookPost,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type PostWire,
  type SendMedia,
  type SendPlan,
  type WireRequest,
} from '@erp/posts';
import type { FaultKind } from '@erp/posts/stand-in';
import { describe, expect, it } from 'vitest';
import { planOf } from '../../posts/test/walk/run.ts';
import { google } from '../src/index.ts';
import { createCaller, fits, type Kept } from './pretended/caller.ts';
import {
  createSmallGoogle,
  type SmallGoogle,
  type SmallGoogleOptions,
} from './pretended/google.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const NOW = '2027-01-04T08:00:00.000Z';
const after = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();
const LINK = 'https://ours.example.com/a?utm_source=post&utm_campaign=abc123';
const WORDS = 'Fresh bread from seven';
const TOKEN = 'token-1';
const PLACE = 'locations/2001';
const PICTURE: SendMedia = {
  mediaId: 'p1',
  kind: 'picture',
  format: 'jpeg',
  width: 1080,
  height: 1080,
  bytes: 400_000,
  seconds: null,
  alt: 'Bread',
  ai: false,
  url: 'https://files.example.com/p1?signature=s',
};
const OFFER = { topic: 'offer', heading: 'Open day', from: '2027-02-01', to: '2027-02-03' };
const PLANS = {
  words: {},
  link: { link: { url: LINK, title: null }, linkCode: 'abc123' },
  picture: { media: [PICTURE] },
  'no words': { text: '', media: [PICTURE] },
  offer: { options: { ...OFFER, redeem_at: LINK }, linkCode: 'abc123' },
  'offer no address': { options: { ...OFFER, code: 'BREAD10' } },
} satisfies Record<string, Partial<SendPlan>>;
type Name = keyof typeof PLANS;
const NAMES = Object.keys(PLANS) as Name[];
const planFor = (name: Name, more: Partial<SendPlan> = {}): SendPlan =>
  planOf(PLACE, {
    account: { externalId: PLACE, parentExternalId: 'accounts/1001', facts: NO_ACCOUNT_FACTS },
    now: NOW,
    text: WORDS,
    ...PLANS[name],
    ...more,
  });

const KINDS: readonly FaultKind[] = [
  'lost_before',
  'lost_after',
  'acts_late',
  'late',
  'twice',
  'rate',
  'sign_in',
  'server_before',
  'server_after',
  'unreadable_after',
];
const STAGES = {
  'at once': {},
  '7 minutes': { worksForMs: 7 * MINUTE, listedAfterMs: MINUTE },
};
/** With the oldest first, ours stands on the last page. */
const ORDERS = { 'oldest first': true, 'newest first': false };
/** Both stages of Google, each with both orders of the list. */
const SETTINGS = Object.entries(STAGES).flatMap(([stage, more]) =>
  Object.entries(ORDERS).map(([order, isOldestFirst]) => ({
    label: `${stage}, ${order}`,
    more: { ...more, isOldestFirst } as Partial<SmallGoogleOptions>,
  })),
);

/** A post made at the small Google past the caller; its id. */
function put(net: SmallGoogle, t: SendPlan): string {
  const [first] = net.handle(google.publish(t, NOTHING_PREPARED, 'a'), {
    now: t.now,
    token: TOKEN,
  });
  const said = first && google.readPublish(first.response, t, NOTHING_PREPARED);
  if (!said?.ok || said.value.externalId === null) throw new Error(JSON.stringify(said));
  return said.value.externalId;
}
const older = (net: SmallGoogle) => {
  for (let n = 7; n > 0; n -= 1) {
    const url = `https://ours.example.com/o?utm_campaign=old${n}`;
    const link = n % 2 === 0 ? { url, title: null } : null;
    put(net, planFor('words', { text: `Older post ${n}`, link, now: after(-n * DAY) }));
  }
};

interface Asked {
  what: 'publish' | 'list' | 'one';
  now: string;
}

/** A small Google with seven older posts, and a caller of one target through `wire`. */
function world(
  wire: PostWire,
  name: Name,
  more: Partial<SmallGoogleOptions> = {},
  before: (net: SmallGoogle) => void = () => {},
) {
  const net = createSmallGoogle({
    people: [
      {
        token: TOKEN,
        accounts: [
          {
            name: 'accounts/1001',
            accountName: 'Sam Example',
            type: 'PERSONAL',
            places: [{ name: PLACE, title: 'Example Bakery', isVerified: true }],
          },
        ],
      },
    ],
    pictures: { [`${PICTURE.url}`]: PICTURE },
    ...more,
  });
  before(net);
  older(net);
  const stood = new Set(net.standing(NOW, PLACE).map(({ id }) => id));
  const asked: Asked[] = [];
  const counted = {
    handle(r: WireRequest, at: { now: string; token: string | null }) {
      const one = r.url.includes('/localPosts/') ? 'one' : 'list';
      asked.push({ what: r.method === 'POST' ? 'publish' : one, now: at.now });
      return net.handle(r, at);
    },
  };
  const caller = createCaller(wire, counted, { plan: planFor(name), token: TOKEN, now: NOW });
  return {
    net,
    caller,
    asked,
    sends: () => asked.filter(({ what }) => what === 'publish').length,
    /** What stands a day after the end and did not stand before. */
    posts: () =>
      net
        .standing(new Date(Date.parse(caller.now()) + DAY).toISOString(), PLACE)
        .filter(({ id }) => !stood.has(id)),
    stood,
  };
}
type World = ReturnType<typeof world>;

/**
 * How an end is judged, in every history: null is right. `byHand` are posts a person made beside the
 * caller; they are not of this sending.
 */
function judge({ net, caller, posts, stood }: World, byHand: readonly string[] = []) {
  const kept: Kept = caller.kept();
  const ours = posts()
    .map(({ id }) => id)
    .filter((id) => !byHand.includes(id));
  if (ours.length > 1) return `${ours.length} posts`;
  if (kept.state === 'published') {
    return ours.length === 1 && ours[0] === kept.externalId
      ? null
      : `published as ${kept.externalId}, and there stands ${ours[0] ?? 'nothing'}`;
  }
  if (kept.state === 'refused' || kept.state === 'waiting') {
    return ours.length === 0 ? null : `${kept.state}, and the post stands`;
  }
  if (kept.state !== 'unsure') return `ends ${kept.state}`;
  if (kept.looks.length < 4) return 'unsure before the fourth look';
  // The fourth, and every one that a person's *send it again* added.
  const isGivenUp = kept.looks.slice(3).some(({ at, isRead }) => {
    const there = net.standing(at, PLACE).filter(({ id }) => !stood.has(id));
    // One of ours that was public and alone had to be found; beside one by hand nobody can say.
    return isRead && there.length === 1 && !byHand.includes(there[0]?.id ?? '');
  });
  return isGivenUp ? 'given up: it was public at the fourth look or a later one' : null;
}

type Fault = Parameters<SmallGoogle['fault']>[0];
/** What was not as it should be, in the first history where it was not; null: all as it should be. */
type Wrong = string | null;

/**
 * One plan through all ten faults at the create, and through all ten at each call of the looks, after an
 * answer that came and after a lost one. After a lost one without the act there is nothing to find:
 * `[send again]` faults those looks.
 */
function everyHistory(wire: PostWire, name: Name) {
  let histories = 0;
  const unsure = new Set<FaultKind>();
  const done = (wrong: Wrong) => ({ wrong, histories, unsure: [...unsure] });
  for (const { label, more } of SETTINGS) {
    const run = (faults: readonly Fault[]) => {
      const w = world(wire, name, more);
      for (const fault of faults) w.net.fault(fault);
      w.caller.send();
      histories += 1;
      const said = faults.map(({ kind, op, skip }) => `${kind} at ${op} ${skip ?? 0}`);
      const wrong = judge(w);
      return { w, wrong: wrong && `${name}, ${label}, ${said.join(', ') || 'no fault'}: ${wrong}` };
    };
    for (const kind of KINDS) {
      const { w, wrong } = run([{ kind, op: 'publish' }]);
      if (wrong !== null) return done(wrong);
      if (w.caller.kept().state === 'unsure') unsure.add(kind);
    }
    for (const first of [null, 'lost_after'] as const) {
      const create: Fault[] = first === null ? [] : [{ kind: first, op: 'publish' }];
      const dry = run(create);
      if (dry.wrong !== null) return done(dry.wrong);
      const looks = dry.w.asked.length - dry.w.sends();
      for (let skip = 0; skip < looks; skip += 1) {
        for (const kind of KINDS) {
          const { wrong } = run([...create, { kind, op: 'look', skip }]);
          if (wrong !== null) return done(wrong);
        }
      }
    }
  }
  return done(null);
}

/** Sends with the faults at the publishing, and answers the world it happened in. */
function sent(wire: PostWire, name: Name, faults: readonly Fault[], more = {}) {
  const w = world(wire, name, more);
  for (const fault of faults) w.net.fault({ op: 'publish', ...fault });
  w.caller.send();
  return w;
}

/** The first of the claims that does not hold. */
const firstWrong = (where: string, claims: Record<string, boolean>): Wrong => {
  const broken = Object.entries(claims).find(([, holds]) => !holds);
  return broken === undefined ? null : `${where}: not ${broken[0]}`;
};

/** A retry after 429, or with a new token after 401: nothing was done. */
function nothingWasDone(wire: PostWire, kind: 'rate' | 'sign_in'): Wrong {
  for (const name of ['words', 'link'] as const) {
    for (const { label, more } of SETTINGS) {
      const where = `${name}, ${label}`;
      const once = sent(wire, name, [{ kind }], more);
      const tries = once.asked.filter(({ what }) => what === 'publish').map(({ now }) => now);
      const wrong =
        firstWrong(where, {
          'published by the second try': once.caller.kept().state === 'published',
          'tried again a minute later': tries.join() === [NOW, after(MINUTE)].join(),
          'sent at the first try': once.caller.kept().sentAt === NOW,
        }) ?? judge(once);
      if (wrong !== null) return wrong;
      for (const [lost, state] of [
        ['lost_after', 'published'],
        ['lost_before', 'unsure'],
      ] as const) {
        const w = sent(wire, name, [{ kind }, { kind: lost }], more);
        const bad =
          firstWrong(`${where}, then ${lost}`, {
            'two tries and never a third': w.sends() === 2,
            [state]: w.caller.kept().state === state,
          }) ?? judge(w);
        if (bad !== null) return bad;
      }
      const always = sent(wire, name, [{ kind, times: 100 }], more);
      const stopped =
        firstWrong(`${where}, without end`, {
          'six tries': always.sends() === 6,
          waiting: always.caller.kept().state === 'waiting',
          'without any look': always.asked.length === 6,
        }) ?? judge(always);
      if (stopped !== null) return stopped;
    }
  }
  return null;
}

/** Posts that Google works on for 90 minutes, and whose answer was lost. */
function late90(wire: PostWire): Wrong {
  for (const name of NAMES) {
    for (const isOldestFirst of [true, false]) {
      const where = `${name}, ${isOldestFirst ? 'oldest' : 'newest'} first`;
      const more = { worksForMs: 90 * MINUTE, listedAfterMs: MINUTE, isOldestFirst };
      const w = sent(wire, name, [{ kind: 'lost_after' }], more);
      const atEnd = firstWrong(where, {
        unsure: w.caller.kept().state === 'unsure',
        'without the offer to send again': !w.caller.offersSendAgain(),
      });
      w.caller.sendAgain();
      const early = firstWrong(`${where}, asked for while it works`, {
        'nothing sent': w.sends() === 1,
        unsure: w.caller.kept().state === 'unsure',
      });
      w.caller.passTo(after(100 * MINUTE));
      w.caller.sendAgain();
      const wrong =
        atEnd ??
        early ??
        firstWrong(`${where}, asked for after 100 minutes`, {
          found: w.caller.kept().state === 'published',
          'one post': w.posts().length === 1,
          'one sending': w.sends() === 1,
        }) ??
        judge(w);
      if (wrong !== null) return wrong;
    }
  }
  return null;
}

const actsLate = (ms: number): Fault => ({ kind: 'acts_late', ms });

/** Posts that Google makes only after the answer was given up. */
function latePost(wire: PostWire): Wrong {
  for (const name of ['words', 'link'] as const) {
    for (const { label, more } of SETTINGS) {
      for (const ms of [5 * SECOND, 20 * MINUTE]) {
        const w = sent(wire, name, [actsLate(ms)], more);
        const wrong =
          firstWrong(`${name}, ${label}, ${ms} ms late`, {
            found: w.caller.kept().state === 'published',
          }) ?? judge(w);
        if (wrong !== null) return wrong;
      }
      const w = sent(wire, name, [actsLate(61 * MINUTE)], more);
      const atEnd =
        firstWrong(`${name}, ${label}, 61 minutes late`, {
          unsure: w.caller.kept().state === 'unsure',
          'offered to be sent again': w.caller.offersSendAgain(),
        }) ?? judge(w);
      w.caller.passTo(after(65 * MINUTE));
      w.caller.sendAgain();
      // At 65 minutes the late post is listed; where Google still works on it, it is not sent either.
      const isDone = more.worksForMs === undefined;
      const wrong =
        atEnd ??
        firstWrong(`${name}, ${label}, sent again five minutes later`, {
          'looked first, and nothing sent': w.sends() === 1,
          found: w.caller.kept().state === (isDone ? 'published' : 'unsure'),
          'one post': w.posts().length === 1,
        }) ??
        judge(w);
      if (wrong !== null) return wrong;
    }
  }
  return null;
}

function lateAnswer(wire: PostWire): Wrong {
  for (const name of NAMES) {
    for (const { label, more } of SETTINGS) {
      const soon = sent(wire, name, [{ kind: 'late', ms: 20 * SECOND }], more);
      const inTime =
        firstWrong(`${name}, ${label}, 20 seconds`, {
          published: soon.caller.kept().state === 'published',
          'by the answer': soon.asked.every(({ what }) => what !== 'list'),
        }) ?? judge(soon);
      const slow = sent(wire, name, [{ kind: 'late', ms: 130 * SECOND }], more);
      const wrong =
        inTime ??
        firstWrong(`${name}, ${label}, 130 seconds`, {
          published: slow.caller.kept().state === 'published',
          'found by the list': slow.asked[1]?.what === 'list',
          'looked for a minute after it was given up': slow.asked[1]?.now === after(3 * MINUTE),
          'one sending': slow.sends() === 1,
        }) ??
        judge(slow);
      if (wrong !== null) return wrong;
    }
  }
  return null;
}

function rejected(wire: PostWire): Wrong {
  for (const name of ['link', 'offer'] as const) {
    for (const { label, more } of SETTINGS) {
      for (const faults of [[], [{ kind: 'lost_after' }]] as const) {
        const w = sent(wire, name, faults, { ...more, refuses: WORDS });
        const wrong =
          firstWrong(`${name}, ${label}, ${faults.length === 0 ? 'answered' : 'lost'}`, {
            refused: w.caller.kept().state === 'refused',
            'nothing stands': w.posts().length === 0,
            'one sending': w.sends() === 1,
          }) ?? judge(w);
        if (wrong !== null) return wrong;
      }
    }
  }
  return null;
}

/** The plans that are known again by their text alone. */
const BY_TEXT = ['words', 'picture', 'no words', 'offer no address'] as const;

function sameWordsLastWeek(wire: PostWire): Wrong {
  for (const name of BY_TEXT) {
    for (const { label, more } of SETTINGS) {
      for (const lost of ['lost_before', 'lost_after'] as const) {
        let old = '';
        const w = world(wire, name, more, (net) => {
          old = put(net, planFor(name, { now: after(-7 * DAY - MINUTE) }));
        });
        w.net.fault({ kind: lost, op: 'publish' });
        w.caller.send();
        const kept = w.caller.kept();
        const wrong =
          firstWrong(`${name}, ${label}, ${lost}`, {
            'never the old post': kept.externalId !== old,
            'unsure or published': kept.state === (lost === 'lost_before' ? 'unsure' : 'published'),
          }) ?? judge(w);
        if (wrong !== null) return wrong;
      }
    }
  }
  return null;
}

/** The same words posted by hand half a minute after ours, whose answer was lost. */
function twoThatFit(wire: PostWire): Wrong {
  for (const name of BY_TEXT) {
    for (const { label, more } of SETTINGS) {
      const w = world(wire, name, more);
      const hand = put(w.net, planFor(name, { now: after(30 * SECOND) }));
      w.net.fault({ kind: 'lost_after', op: 'publish' });
      w.caller.send();
      const atEnd =
        firstWrong(`${name}, ${label}`, { unsure: w.caller.kept().state === 'unsure' }) ??
        judge(w, [hand]);
      w.caller.sendAgain();
      const wrong =
        atEnd ??
        firstWrong(`${name}, ${label}, sent again`, {
          'nothing sent': w.sends() === 1,
          'ours and the one by hand': w.posts().length === 2,
        });
      if (wrong !== null) return wrong;
    }
  }
  return null;
}

/** What a page of a look can come to without being read. */
const UNREAD: readonly Fault[] = [
  { kind: 'lost_before' },
  { kind: 'late', ms: 130 * SECOND },
  { kind: 'rate' },
  { kind: 'sign_in' },
  { kind: 'server_before' },
  { kind: 'unreadable_after' },
];

/** The post stands, no look saw it, and the one before *send it again* breaks off at a page. */
function unreadLook(wire: PostWire, fault: Fault): Wrong {
  // The oldest first: ours stands on the third page, and a list cut off before it looks empty of it.
  for (const page of [0, 1, 2]) {
    const w = world(wire, 'words', { isOldestFirst: true });
    w.net.fault({ kind: 'lost_after', op: 'publish' });
    w.net.fault({ kind: 'server_before', op: 'look', times: 4 });
    w.net.fault({ ...fault, op: 'look', skip: 4 + page });
    w.caller.send();
    w.caller.sendAgain();
    const where = `${fault.kind} at page ${page}`;
    const kept = w.caller.kept();
    const atFifth = firstWrong(where, {
      unsure: kept.state === 'unsure',
      'nothing sent': w.sends() === 1,
      'one post': w.posts().length === 1,
      'five looks, none of them read':
        kept.looks.length === 5 && kept.looks.every(({ isRead }) => !isRead),
    });
    w.caller.sendAgain();
    const wrong =
      atFifth ??
      firstWrong(`${where}, asked again`, {
        published: w.caller.kept().state === 'published',
        'one sending': w.sends() === 1,
      }) ??
      judge(w);
    if (wrong !== null) return wrong;
  }
  return null;
}

/** Every history there is for a wrong wire to fall in, by the words of its tests. */
const HISTORIES: Record<string, (wire: PostWire) => Wrong> = {
  ...Object.fromEntries(
    NAMES.map((name) => [`caller ${name}`, (wire: PostWire) => everyHistory(wire, name).wrong]),
  ),
  'caller 429': (wire) => nothingWasDone(wire, 'rate'),
  'caller signed out': (wire) => nothingWasDone(wire, 'sign_in'),
  'late 90 minutes': late90,
  'late post': latePost,
  'late answer': lateAnswer,
  rejected,
  'same words last week': sameWordsLastWeek,
  'two that fit': twoThatFit,
  'unread look': (wire) =>
    UNREAD.map((fault) => unreadLook(wire, fault)).find((wrong) => wrong !== null) ?? null,
};

describe('the caller sends through the wire, whatever is lost', () => {
  /** How many histories each plan has; fewer would mean that a call of the looks is left out. */
  const MANY: Record<Name, number> = {
    words: 348,
    link: 268,
    picture: 348,
    'no words': 348,
    offer: 268,
    'offer no address': 348,
  };
  for (const name of NAMES) {
    it(`[caller ${name}] one post at most, none given up, and unsure only where nothing was made`, () => {
      expect(everyHistory(google, name)).toEqual({
        wrong: null,
        histories: MANY[name],
        unsure: ['lost_before', 'server_before'],
      });
    });
  }

  it('[caller 429] tries again, never a third time after a lost answer, six times at most', () => {
    expect(HISTORIES['caller 429']?.(google)).toBeNull();
  });
  it('[caller 429] waits, and does not try again more than 6 hours after the first try', () => {
    const slow: PostWire = {
      ...google,
      readPublish(r, t, done) {
        const said = google.readPublish(r, t, done);
        return said.ok ? said : { ok: false, error: { ...said.error, retryAfterMs: 150 * MINUTE } };
      },
    };
    const w = sent(slow, 'words', [{ kind: 'rate', times: 100 }]);
    expect(w.asked.map(({ now }) => now)).toEqual([NOW, after(150 * MINUTE), after(300 * MINUTE)]);
    expect(w.caller.kept().state).toBe('waiting');
  });
  it('[caller signed out] the same after 401', () => {
    expect(HISTORIES['caller signed out']?.(google)).toBeNull();
  });
  it('[late 90 minutes] is unsure without the offer to send again, and found after 100', () => {
    expect(late90(google)).toBeNull();
  });
  it('[late 90 minutes] nothing is offered or sent where the answer came and said it is taken', () => {
    for (const name of NAMES) {
      const w = sent(google, name, [], { worksForMs: 90 * MINUTE });
      expect([w.caller.kept().state, w.caller.offersSendAgain()]).toEqual(['unsure', false]);
      w.caller.sendAgain();
      expect([w.caller.kept().state, w.sends()]).toEqual(['unsure', 1]);
    }
  });
  it('[late post] is found, and a person who sends again gets the look first', () => {
    expect(latePost(google)).toBeNull();
  });
  it('[late post] the known rest: sent again before the late post is there, there are 2', () => {
    const w = sent(google, 'words', [actsLate(61 * MINUTE)]);
    expect([w.caller.kept().state, w.caller.now()]).toEqual(['unsure', after(60 * MINUTE)]);
    w.caller.sendAgain();
    expect(w.sends()).toBe(2);
    expect(w.posts()).toHaveLength(2);
  });
  it('[late answer] counts when it comes in time, else the post is found by the list', () => {
    expect(lateAnswer(google)).toBeNull();
  });
  it('[rejected] ends as refused, with an answer and without one, and nothing stands', () => {
    expect(rejected(google)).toBeNull();
  });
  it('[same words last week] the old post is never taken for the new one', () => {
    expect(sameWordsLastWeek(google)).toBeNull();
  });
  it('[two that fit] stays unsure, and nothing is sent beside them', () => {
    expect(twoThatFit(google)).toBeNull();
  });
});

describe('a person presses send it again', () => {
  it.each(['lost_before', 'server_before'] as const)(
    '[send again] after %s nothing is there, and it goes out once',
    (kind) => {
      for (const name of NAMES) {
        for (const { more } of SETTINGS) {
          const w = sent(google, name, [{ kind }], more);
          expect(w.caller.offersSendAgain()).toBe(true);
          w.caller.sendAgain();
          expect([w.caller.kept().state, w.sends(), w.posts().length]).toEqual(['published', 2, 1]);
          expect(w.caller.kept().sentAt).toBe(NOW);
          expect(judge(w)).toBeNull();
          w.caller.sendAgain();
          expect(w.sends()).toBe(2);
        }
      }
    },
  );

  it.each(UNREAD)('[send again] sends nothing when a page of its look is $kind', (fault) => {
    expect(unreadLook(google, fault)).toBeNull();
  });

  it.each(['rate', 'sign_in'] as const)(
    '[send again] looks before each try after %s, and finds a first post that came meanwhile',
    (kind) => {
      for (const name of ['words', 'link'] as const) {
        for (const { more } of SETTINGS) {
          // The first act takes place at 61.5 minutes; the person presses at 60.
          const w = sent(google, name, [actsLate(61.5 * MINUTE), { kind, times: 3 }], more);
          expect(w.caller.offersSendAgain()).toBe(true);
          w.caller.sendAgain();
          expect(w.posts()).toHaveLength(1);
          expect(judge(w)).toBeNull();
          // Where Google still works on it, it is not sent either.
          const isDone = more.worksForMs === undefined;
          expect(w.caller.kept().state).toBe(isDone ? 'published' : 'unsure');
          expect(w.caller.offersSendAgain()).toBe(false);
        }
      }
    },
  );
  it('[send again] stays unsure when its own tries do nothing, for the first may still have', () => {
    const refusing: PostWire = {
      ...google,
      readPublish: (r, t, done) => {
        const said = google.readPublish(r, t, done);
        if (said.ok || said.error.class !== 'sign_in') return said;
        return { ok: false, error: { class: 'refused', code: 'no_right', retryAfterMs: null } };
      },
    };
    for (const [wire, kind, sends] of [
      [google, 'rate', 7],
      [google, 'sign_in', 7],
      [refusing, 'sign_in', 2],
    ] as const) {
      const w = sent(wire, 'words', [actsLate(70 * MINUTE), { kind, times: 100 }]);
      w.caller.sendAgain();
      expect([w.caller.kept().state, w.sends(), judge(w)]).toEqual(['unsure', sends, null]);
      w.caller.passTo(after(75 * MINUTE));
      w.caller.sendAgain();
      expect([w.caller.kept().state, w.sends(), judge(w)]).toEqual(['published', sends, null]);
    }
  });
});

describe('what fits', () => {
  const post = (more: Partial<LookPost>): LookPost => ({
    externalId: 'x',
    state: 'public',
    url: null,
    text: WORDS,
    link: null,
    at: NOW,
    ours: null,
    ...more,
  });
  it('[what fits] not earlier than the sending less 2 minutes, and never without an instant', () => {
    const is = (at: string | null) => fits(post({ at }), planFor('words'), NOW);
    expect([is(after(-2 * MINUTE)), is(after(DAY))]).toEqual([true, true]);
    expect([is(after(-2 * MINUTE - 1)), is(null)]).toEqual([false, false]);
  });
  it('[what fits] by the code in the link where there is one, else by the words', () => {
    const coded = (more: Partial<LookPost>) => fits(post(more), planFor('link'), NOW);
    expect(coded({ text: 'Other words', link: LINK })).toBe(true);
    expect(coded({ link: 'https://ours.example.com/a?utm_campaign=other' })).toBe(false);
    expect(coded({ link: null })).toBe(false);
    const plain = (text: string | null) => fits(post({ text, link: LINK }), planFor('words'), NOW);
    expect(plain(` Fresh  bread\nfrom sev\u200Ben `)).toBe(true);
    expect([plain('Fresh bread from eight'), plain(null)]).toEqual([false, false]);
  });
});

/** The right wire, but what its look says is changed. */
const wrongWire = (change: (said: LookAnswer, t: SendPlan) => LookAnswer): PostWire => ({
  ...google,
  readLook(r, t, done, step) {
    const said = google.readLook(r, t, done, step);
    return said.ok ? { ok: true, value: change(said.value, t) } : said;
  },
});
const wrongPosts = (change: (post: LookPost, t: SendPlan) => LookPost) =>
  wrongWire((said, t) =>
    said.state === 'candidates'
      ? { ...said, posts: said.posts.map((post) => change(post, t)) }
      : said,
  );
const isOlder = (post: LookPost, t: SendPlan) =>
  post.at !== null && Date.parse(post.at) < Date.parse(`${t.sentAt}`) - 2 * MINUTE;

/** The histories that send a post with a link, which is known again by the code in it. */
const WITH_A_LINK = [
  'caller link',
  'caller offer',
  'caller 429',
  'caller signed out',
  'late 90 minutes',
  'late post',
  'late answer',
];
/**
 * Each wrong wire with the histories it has to fall in, and no other. Those of the six plans are the
 * ones the plan of this step names; the rest fall with them, for they use the same plans.
 */
const WRONG_WIRES: [string, PostWire, readonly string[]][] = [
  ['broken at null', wrongPosts((post) => ({ ...post, at: null })), Object.keys(HISTORIES)],
  ['broken at now', wrongPosts((post, t) => ({ ...post, at: t.now })), ['same words last week']],
  [
    'broken processing',
    wrongPosts((post) => (post.state === 'working' ? { ...post, state: 'refused' } : post)),
    WITH_A_LINK,
  ],
  [
    'broken early',
    wrongWire((said, t) =>
      said.state === 'candidates' && said.posts.every((post) => isOlder(post, t))
        ? { ...said, next: null }
        : said,
    ),
    Object.keys(HISTORIES),
  ],
  [
    'broken no words',
    wrongPosts((post) => (post.text === '' ? { ...post, text: null } : post)),
    ['caller no words', 'late 90 minutes', 'late answer', 'same words last week', 'two that fit'],
  ],
  ['broken link', wrongPosts((post) => ({ ...post, link: null })), [...WITH_A_LINK, 'rejected']],
  // Beyond the six of the plan: a list that could not be read told as one with nothing in it.
  [
    'broken errors',
    {
      ...google,
      readLook(r, t, done, step) {
        const said = google.readLook(r, t, done, step);
        if (said.ok || t.externalId !== null) return said;
        return { ok: true, value: { state: 'candidates', posts: [], next: null } };
      },
    },
    ['unread look'],
  ],
];

describe('the net proves itself', () => {
  for (const [name, wire, falls] of WRONG_WIRES) {
    describe(`[${name}]`, () => {
      // Without brackets: the words in brackets are those of the histories through the right wire.
      it.each(Object.keys(HISTORIES))('%s', (history) => {
        const wrong = HISTORIES[history]?.(wire) ?? null;
        expect(wrong !== null).toBe(falls.includes(history));
      });
    });
  }
});
