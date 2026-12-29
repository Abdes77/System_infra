// @vitest-environment node
// Histories: a caller that does what design part 58 section 6 says, before the small LinkedIn, while answers
// are lost, repeated, cut, or replaced by something between us, and while the caller itself is killed. What
// is measured: a post never stands there twice, and the end the caller believes is the one that is so.
import {
  type FoundComment,
  type LookPost,
  NOTHING_PREPARED,
  type Prepared,
  type SendMedia,
  type SendPlan,
  type WireAnswer,
  type WireError,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import type { FaultKind } from '@erp/posts/stand-in';
import { describe, expect, it } from 'vitest';
import { FAULTS, KINDS, Sending } from '../../posts/src/stand-in/sending.ts';
import { bare, json } from '../../posts/test/walk/run.ts';
import { linkedin } from '../src/index.ts';
import { LOOKS, settle } from './lost.ts';
import type { FrontOptions, SmallLinkedIn } from './rest/front.ts';
import { sendable } from './rest/hostile.ts';
import { ACCOUNT, ACCOUNTS, planFor, type RestStage, stageOf, TOKEN } from './rest/stage.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** After everything that is under way anywhere here. */
const FAR = '2027-03-01T00:00:00.000Z';
const at = (ms: number) => new Date(ms).toISOString();

// ---------- what is sent ----------

const CODE = 'c0de7';
/** With brackets in front of its code, as an address of a customer can have them. */
const LINK = `https://ours.example.com/a_(b)/[c]?x=1&ref=${CODE}#top`;
/** Addresses as customers write them: what stands in front of the code can be any sign but a blank. */
const LINKS = [
  LINK,
  `https://ours.example.com/${CODE}`,
  `https://ours.example.com:8443/é/~{d}|*?q=50%25&to=https://b.example/x&c=${CODE}&n=a,b;c!d'e`,
  `https://ours.example.com/عربي/<e>|f?ref=${CODE}_x-`,
];
const COMMENTS = linkedin.comments as Required<NonNullable<typeof linkedin.comments>>;

/** The five forms, and between them the three ways to be known again: a code, an address, words alone. */
const FORMS = ['words', 'article', 'picture', 'pictures', 'video'] as const;
type Form = (typeof FORMS)[number];
const PLANS: Readonly<Record<Form, SendPlan>> = {
  words: planFor('text', { text: 'Boats (new) #sea *today*' }),
  article: planFor('picture', {
    text: 'Read this [now]',
    link: { url: LINK, title: 'Our "boats" (1)' },
    linkCode: CODE,
  }),
  picture: planFor('picture', { text: 'See https://ours.example.com/b_1 for more' }),
  pictures: planFor('pictures', { text: `Three of them: ${LINK}`, linkCode: CODE }),
  video: planFor('video', { text: 'A film\n#boats', title: 'A film (short)' }),
};

// ---------- what can go wrong with one call ----------

type Answer = { afterMs: number; response: WireResponse } | null;
interface Trouble {
  name: string;
  /** Whether LinkedIn did what was asked. */
  acts: boolean;
  /** What the caller hears bears out that nothing was done, so that it may send again. */
  again: boolean;
  /** `go` hands the request to LinkedIn. null: no answer came. */
  meet(go: () => Answer, network: SmallLinkedIn): Answer;
}

const faultOf = (kind: FaultKind, ms?: number): Trouble => ({
  name: ms === undefined ? kind : `${kind} by ${ms / MINUTE} minutes`,
  acts: FAULTS[kind].acts,
  again: FAULTS[kind].says === 'later' || FAULTS[kind].says === 'sign_in',
  // Directly before its call: no other request can take it.
  meet(go, network) {
    network.fault({ kind, ...(ms === undefined ? {} : { ms }) });
    return go();
  },
});
/** Something between us answers in LinkedIn's place, after it acted or before. */
const insteadOf = (name: string, response: WireResponse, acts: boolean): Trouble => ({
  name: `${name}, ${acts ? 'after the act' : 'before it'}`,
  acts,
  again: false,
  meet(go) {
    if (acts) go();
    return { afterMs: 0, response };
  },
});
const inBothWays = (name: string, response: WireResponse) => [
  insteadOf(name, response, true),
  insteadOf(name, response, false),
];

const OF_NETWORK = KINDS.map((kind) => faultOf(kind));
const UNREADABLE = [401, 403, 404, 409, 422, 429].flatMap((status) =>
  inBothWays(`${status} without a body`, bare(status)),
);
/** What LinkedIn says to a sending that came a second time; also when the first one never arrived. */
const READABLE = [404, 409, 422].flatMap((status) =>
  inBothWays(`a readable ${status}`, json(status, { status, message: 'Example message' })),
);
const HTML = '<!doctype html><title>Sorry</title>';
/** What else says nothing of what was done: other statuses in LinkedIn's form, and pages of something between us. */
const SAYS_NOTHING = [
  ...[408, 412, 413, 414, 415, 502, 503, 504].flatMap((status) =>
    inBothWays(`a readable ${status}`, json(status, { status, message: 'Example message' })),
  ),
  ...[200, 302, 400, 401, 403, 404, 409, 422, 429, 503].flatMap((status) =>
    inBothWays(`${status} with a page`, bare(status, { 'retry-after': '1' }, HTML)),
  ),
];
/** A success that does not name the post, or by a status that no page promises. */
const NAMELESS = [
  ...inBothWays('201 without an id', bare(201)),
  ...inBothWays('201 with an id of something else', bare(201, { 'x-restli-id': '7000000000001' })),
  ...inBothWays('202 with an id', bare(202, { 'x-restli-id': 'urn:li:share:7000000000001' })),
];
/** The answer is lost on our side; no fault of the front, which has none together with `failsAfterMs`. */
const UNHEARD: Trouble = {
  name: 'the answer unheard',
  acts: true,
  again: false,
  meet(go) {
    go();
    return null;
  },
};
/** The same request arrives twice, and only what is said to the second is heard. */
const REPEATED: Trouble = {
  name: 'sent twice on the way, the second answer heard',
  acts: true,
  again: false,
  meet(go) {
    go();
    return go();
  },
};

// ---------- the way there ----------

type What = 'prepare' | 'publish' | 'look';
const whatOf = ({ method, url }: WireRequest): What => {
  if (new URL(url).pathname.split('/')[2] !== 'posts') return 'prepare';
  return method === 'GET' ? 'look' : 'publish';
};

class Killed extends Error {}

/** The trouble for a call, by its number and by what went before it (`way.sendings` counts it already). */
type TroubleFor = (n: number, what: What, way: Way) => Trouble | null;

/** The network as the caller reaches it: with the checks of the transport, trouble and kills. */
class Way {
  readonly stage: RestStage;
  /** Its `ask` alone is used: the checks of design 7.2, then the network. */
  readonly #transport: Sending;
  readonly calls: What[] = [];
  /** The call after which the caller is killed, before it wrote anything down; none when negative. */
  killAfter = -1;
  now: number;
  readonly #troubleFor: TroubleFor;

  constructor(stage: RestStage, now: string, troubleFor: TroubleFor) {
    this.stage = stage;
    this.now = Date.parse(now);
    this.#transport = new Sending(stage, 'text');
    this.#troubleFor = troubleFor;
  }

  /** `now` is the caller's: a late answer takes its time. */
  ask(r: WireRequest, done: Prepared): WireResponse | null {
    const n = this.calls.length;
    const what = whatOf(r);
    this.calls.push(what);
    const go = (): Answer => {
      this.#transport.now = this.now;
      this.#transport.done = done;
      return this.#transport.ask(r)[0] ?? null;
    };
    const trouble = this.#troubleFor(n, what, this);
    const answer = trouble === null ? go() : trouble.meet(go, this.stage.network);
    if (n === this.killAfter) throw new Killed();
    this.now += answer?.afterMs ?? 0;
    return answer?.response ?? null;
  }
  get sendings(): number {
    return this.calls.filter((what) => what === 'publish').length;
  }
}

// ---------- the caller ----------

/** What the server keeps of a target, and all that outlives a kill. */
interface Kept {
  phase: 'preparing' | 'sending' | 'unsure' | 'taken';
  done: Prepared;
  /** When the first sending began, and when the last one did. */
  sentAt: string | null;
  lastAt: number;
  externalId: string | null;
  /** How often it began again because nothing was done. */
  tries: number;
  /** The instant of the last look that came to its end. */
  looked: number;
}
type End =
  | { end: 'published'; externalId: string }
  | { end: 'refused' | 'held' }
  | { end: 'unsure'; mayAppear: boolean };

/** Design 6, "A retry without looking": at most so many. */
const TRIES = 5;
const LOST: WireError = { class: 'unclear', code: 'lost', retryAfterMs: null };
/** For a look that nobody answered: `settle` wants an answer, and this one says nothing either. */
const NOBODY = bare(504);

const heard = <T>(
  r: WireResponse | null,
  read: (r: WireResponse) => WireAnswer<T>,
): WireAnswer<T> => (r === null ? { ok: false, error: LOST } : read(r));

/**
 * One life of the caller, from what is kept to an end or to a kill. The gate before every sending belongs to
 * the sender and always says yes here, which is the harder case. `known`: ids of other targets.
 */
function live(way: Way, plan: SendPlan, box: { text: string }, known: ReadonlySet<string>): End {
  const { wire } = way.stage;
  const kept = () => JSON.parse(box.text) as Kept;
  const keep = (more: Partial<Kept>) => {
    box.text = JSON.stringify({ ...kept(), ...more });
  };
  /** After an error that says that nothing was done, or before anything was sent. null: once more. */
  const begunAgain = ({ class: kind, retryAfterMs }: WireError): End | null => {
    if (kind === 'refused') return { end: 'refused' };
    const { tries, done } = kept();
    if (tries >= TRIES) return { end: 'held' };
    // What a file or an address stood for is gone: all of it anew.
    keep({
      phase: 'preparing',
      tries: tries + 1,
      done: kind === 'not_found' ? NOTHING_PREPARED : done,
    });
    way.now += kind === 'later' ? (retryAfterMs ?? MINUTE) : SECOND;
    return null;
  };

  // It said that it sends and did not say what came back.
  if (kept().phase === 'sending') keep({ phase: 'unsure' });

  while (kept().phase === 'preparing') {
    for (let waits = 0; ; ) {
      way.now += SECOND;
      const { done } = kept();
      const t = { ...plan, now: at(way.now) };
      const r = wire.prepare(t, done);
      if (r === null) break;
      const said = heard(way.ask(r, done), (x) => wire.readPrepare(x, t, done));
      if (!said.ok) {
        const end = begunAgain(said.error);
        if (end !== null) return end;
      } else if (said.value.kind === 'prepared') keep({ done: said.value });
      else {
        waits += 1;
        if (waits > said.value.most) throw new Error('longer at work than the wire allows');
        way.now += said.value.ms;
      }
    }
    const { done, sentAt, tries } = kept();
    const now = at(way.now);
    const t = { ...plan, now, sentAt: sentAt ?? now };
    // Written down before anything is sent.
    keep({ phase: 'sending', sentAt: t.sentAt, lastAt: way.now });
    const r = wire.publish(t, done, `attempt-${tries}`);
    const said = heard(way.ask(r, done), (x) => wire.readPublish(x, t, done));
    if (said.ok) {
      const { state, externalId } = said.value;
      if (state === 'published') return { end: 'published', externalId };
      keep(externalId === null ? { phase: 'unsure' } : { phase: 'taken', externalId });
    } else if (said.error.class === 'unclear') keep({ phase: 'unsure' });
    else {
      const end = begunAgain(said.error);
      if (end !== null) return end;
    }
  }

  // From here on nothing is ever sent again.
  const { phase, done, sentAt, lastAt, externalId, looked } = kept();
  if (sentAt === null) throw new Error('nothing was sent');
  if (phase === 'taken') {
    for (const minutes of LOOKS) {
      const then = lastAt + minutes * MINUTE;
      if (then <= looked) continue;
      way.now = then;
      const t = { ...plan, now: at(then), sentAt, externalId };
      const said = heard(way.ask(wire.look(t, done, null), done), (x) =>
        wire.readLook(x, t, done, null),
      );
      // An error is no move, whatever its class.
      if (said.ok) {
        const { value } = said;
        if (value.state === 'published') return { end: 'published', externalId: externalId ?? '' };
        if (value.state === 'refused') return { end: 'refused' };
        if (value.state !== 'not_yet') throw new Error(`not expected: ${value.state}`);
      }
      keep({ looked: then });
    }
    return { end: 'unsure', mayAppear: true };
  }

  // `settle` alone says what counts as found. It counts its looks from the instant after which the post was
  // made, the first sending; they follow the last one.
  const later = lastAt - Date.parse(sentAt);
  let current = looked;
  const lost = {
    calls: ['POST /rest/posts'],
    done,
    last: { ok: false as const, error: LOST },
    published: null,
    isPublic: false,
    look: null,
  };
  const { end, mayAppear, ...found } = settle(
    wire,
    { ...plan, now: sentAt, sentAt: null },
    lost,
    (r, now) => {
      const then = Date.parse(now) + later;
      // Before a kill this look came to its end and found nothing.
      if (then <= looked) return NOBODY;
      if (then > current) keep({ looked: current });
      current = then;
      way.now = then;
      return way.ask(r, done) ?? NOBODY;
    },
    known,
  );
  return end === 'published'
    ? { end, externalId: found.externalId ?? '' }
    : { end: 'unsure', mayAppear };
}

// ---------- a history ----------

interface Told {
  way: Way;
  end: End;
  isKilled: boolean;
  /** What stands there of this target when all is over. */
  there: readonly { id: string; text: string }[];
}
interface Setting {
  troubleFor?: TroubleFor;
  killAfter?: number;
  options?: Partial<FrontOptions>;
  plan?: SendPlan;
  stage?: RestStage;
  /** After an unsure end a person presses *send it again*. */
  isPressed?: boolean;
  /** Ids of other targets that the caller knows, and of posts that are no target of ours. */
  known?: readonly string[];
  strange?: readonly string[];
}

function history(form: Form, setting: Setting = {}): Told {
  const { plan = PLANS[form], known = [], strange = [] } = setting;
  const { stage = stageOf(setting.options, linkedin) } = setting;
  const way = new Way(stage, plan.now, setting.troubleFor ?? (() => null));
  way.killAfter = setting.killAfter ?? -1;
  const fresh: Kept = {
    phase: 'preparing',
    done: NOTHING_PREPARED,
    sentAt: null,
    lastAt: 0,
    externalId: null,
    tries: 0,
    looked: 0,
  };
  const box = { text: JSON.stringify(fresh) };
  let isKilled = false;
  let end: End;
  try {
    end = live(way, plan, box, new Set(known));
  } catch (error) {
    if (!(error instanceof Killed)) throw error;
    isKilled = true;
    // "A target in `sending` whose claim is older than 120 seconds."
    way.now += 2 * MINUTE;
    end = live(way, plan, box, new Set(known));
  }
  if (setting.isPressed && end.end === 'unsure') {
    box.text = JSON.stringify({ ...JSON.parse(box.text), phase: 'preparing' });
    end = live(way, plan, box, new Set(known));
  }
  const others = new Set([...known, ...strange]);
  const there = stage.network.standing(FAR, ACCOUNT).filter(({ id }) => !others.has(id));
  return { way, end, isKilled, there };
}

/** Never twice, and what the caller believes is so. */
function agrees({ end, there }: Told, plan: SendPlan, name: string): void {
  expect(there.length, `${name}: posts that stand there`).toBeLessThanOrEqual(1);
  for (const { text } of there) expect(text, name).toBe(plan.text);
  if (end.end === 'published') expect([end.externalId], name).toEqual(there.map(({ id }) => id));
  else if (end.end !== 'unsure') expect(there, `${name}: ${end.end}`).toEqual([]);
}

const onceAt =
  (trouble: Trouble, call: number): TroubleFor =>
  (n) =>
    n === call ? trouble : null;
const atFirstSending =
  (trouble: Trouble): TroubleFor =>
  (_n, what, way) =>
    what === 'publish' && way.sendings === 1 ? trouble : null;

/**
 * With one trouble no doubt is left over: whatever stands there is found by one of the four looks, and only a
 * sending that nobody carried out ends unsure. `call`: the one that met the trouble.
 */
function isSettled(told: Told, trouble: Trouble, call: number, killAfter: number, name: string) {
  // A kill before it can move the trouble to another call.
  const isUndone = told.way.calls[call] === 'publish' && !trouble.acts;
  const isSentAgain = isUndone && trouble.again && killAfter !== call;
  expect(told.way.sendings, `${name}: sendings`).toBe(isSentAgain ? 2 : 1);
  expect(told.end.end, name).toBe(isUndone && !isSentAgain ? 'unsure' : 'published');
  if (told.end.end === 'unsure') expect(told.there, name).toEqual([]);
}

/** The history without a kill, and one with a kill after each of its calls. */
function withKills(form: Form, setting: Setting, check: (told: Told, killAfter: number) => void) {
  for (let killAfter = -1; ; killAfter += 1) {
    const told = history(form, { ...setting, killAfter });
    if (killAfter >= 0 && !told.isKilled) return killAfter + 1;
    agrees(told, setting.plan ?? PLANS[form], `${form}, killed after ${killAfter}`);
    check(told, killAfter);
  }
}

const crossed = <A, B>(as: readonly A[], bs: readonly B[]): [A, B][] =>
  as.flatMap((a) => bs.map((b): [A, B] => [a, b]));
const byForm = (troubles: readonly Trouble[]) =>
  crossed(FORMS, troubles).map(([form, trouble]) => ({ form, name: trouble.name, trouble }));

describe('without any trouble', () => {
  it.each<[Form, string]>([
    ['words', 'publish look'],
    ['article', 'prepare prepare prepare prepare publish look'],
    ['picture', 'prepare prepare prepare prepare publish look'],
    ['pictures', `${'prepare '.repeat(8)}publish look`],
    // The start, three parts, the end, and the state until it is ready; the post itself is at work too.
    ['video', `${'prepare '.repeat(12)}publish look look`],
  ])('%s: these calls, and one post', (form, calls) => {
    const told = history(form);
    expect(told.way.calls.join(' ')).toBe(calls);
    expect(told.there).toHaveLength(1);
    expect(told.end).toEqual({ end: 'published', externalId: told.there[0]?.id });
  });

  it.each(FORMS)('%s: a kill after every call', (form) => {
    const many = withKills(form, {}, ({ way, end }) => {
      expect(end.end).toBe('published');
      expect(way.sendings).toBe(1);
    });
    expect(many).toBe(history(form).way.calls.length + 1);
  });
});

/** So many histories are tried for each trouble, at the least; fewer would mean that some are left out. */
const LEAST: Readonly<Record<Form, number>> = {
  words: 6,
  article: 42,
  picture: 42,
  pictures: 110,
  video: 200,
};

describe('one trouble at every call, and a kill after every call: never two posts, no wrong end', () => {
  it.each(byForm([...OF_NETWORK, ...UNREADABLE]))('$form: $name', ({ form, trouble }) => {
    let histories = 0;
    for (let call = 0; ; call += 1) {
      const troubleFor = onceAt(trouble, call);
      // The call this trouble would meet is not made any more.
      if (history(form, { troubleFor }).way.calls.length <= call) break;
      histories += withKills(form, { troubleFor }, (told, killAfter) => {
        const name = `${trouble.name} at call ${call}, killed after ${killAfter}`;
        isSettled(told, trouble, call, killAfter, name);
      });
    }
    expect(histories).toBeGreaterThanOrEqual(LEAST[form]);
  });
});

describe('a sending whose answer is a no, or says nothing', () => {
  // After the act: the request came twice and the answer is about the second. Before it: nothing stands there.
  it.each(byForm(READABLE))(
    '$form: $name: looked for, and never sent again',
    ({ form, trouble }) => {
      withKills(form, { troubleFor: atFirstSending(trouble) }, ({ way, end, there }) => {
        expect(way.sendings).toBe(1);
        expect(there).toHaveLength(trouble.acts ? 1 : 0);
        expect(end.end).toBe(trouble.acts ? 'published' : 'unsure');
      });
    },
  );

  it.each(byForm([...SAYS_NOTHING, ...NAMELESS]))(
    '$form: $name, which says nothing: looked for, and never sent again',
    ({ form, trouble }) => {
      const told = history(form, { troubleFor: atFirstSending(trouble) });
      agrees(told, PLANS[form], form);
      expect(told.way.sendings).toBe(1);
      expect(told.there).toHaveLength(trouble.acts ? 1 : 0);
      expect(told.end.end).toBe(trouble.acts ? 'published' : 'unsure');
    },
  );

  it.each(FORMS)("%s: LinkedIn's own 422 for a duplicate: the look finds the first one", (form) => {
    const options = { refusesDuplicates: true };
    const troubleFor = atFirstSending(REPEATED);
    withKills(form, { troubleFor, options }, ({ way, end, there }) => {
      expect(way.sendings).toBe(1);
      expect(there).toHaveLength(1);
      expect(end.end).toBe('published');
    });
  });

  const undone = [...READABLE, ...UNREADABLE].filter(({ acts }) => !acts);
  it.each(byForm(undone))(
    '$form: a person sends again after four looks that nobody answered, and hears: $name',
    ({ form, trouble }) => {
      const troubleFor: TroubleFor = (_n, what, way) => {
        if (way.sendings === 1) return what === 'prepare' ? null : UNHEARD;
        return what === 'publish' ? trouble : null;
      };
      const told = history(form, { troubleFor, isPressed: true });
      agrees(told, PLANS[form], form);
      expect(told.way.sendings).toBe(2);
      expect(told.there).toHaveLength(1);
      // The first one stands there since before the second sending, and is found all the same.
      expect(told.end.end).toBe('published');
    },
  );
});

describe('trouble at the sending, and at every call after it', () => {
  const ALL = [...OF_NETWORK, ...UNREADABLE, ...READABLE];
  it.each(byForm([...ALL, UNHEARD]).filter(({ form }) => form === 'words' || form === 'video'))(
    '$form: $name, then each of the others for good',
    ({ form, trouble }) => {
      for (const after of ALL) {
        const name = `${trouble.name}, then ${after.name}`;
        const told = history(form, {
          troubleFor: (_n, what, way) => {
            if (way.sendings === 0) return null;
            return what === 'publish' && way.sendings === 1 ? trouble : after;
          },
        });
        agrees(told, PLANS[form], name);
        const again = after.again ? 1 + TRIES : 2;
        expect(told.way.sendings, name).toBe(trouble.again ? again : 1);
        if (trouble.again && after.again) expect(told.end, name).toEqual({ end: 'held' });
        const isDone = trouble.acts || (trouble.again && after.acts);
        expect(told.there, name).toHaveLength(isDone ? 1 : 0);
      }
    },
  );
});

describe('what comes late, or never', () => {
  it.each(crossed(FORMS, [2, 30, 180]))('%s: LinkedIn acts %i minutes later', (form, minutes) => {
    const trouble = faultOf('acts_late', minutes * MINUTE);
    withKills(form, { troubleFor: atFirstSending(trouble) }, ({ way, end, there }) => {
      expect(way.sendings).toBe(1);
      expect(there).toHaveLength(1);
      // After the fourth look nobody looks any more, and nothing goes out by itself either.
      expect(end).toMatchObject(
        minutes > 60 ? { end: 'unsure', mayAppear: false } : { end: 'published' },
      );
    });
  });

  it.each(crossed(FORMS, [30, 120]))(
    '%s: a post that is taken and fails after %i minutes is never believed',
    (form, minutes) => {
      const options = { failsAfterMs: minutes * MINUTE };
      const isOver = minutes < 60;
      withKills(form, { options }, ({ way, end, there }) => {
        expect(way.sendings).toBe(1);
        expect(there).toEqual([]);
        expect(end).toMatchObject(isOver ? {} : { end: 'unsure', mayAppear: true });
      });
      expect(history(form, { options }).end.end).toBe(isOver ? 'refused' : 'unsure');
      const troubleFor = atFirstSending(UNHEARD);
      withKills(form, { options, troubleFor }, ({ end, there }) => {
        expect(there).toEqual([]);
        expect(end).toEqual({ end: 'unsure', mayAppear: !isOver });
      });
    },
  );
});

// ---------- among other posts ----------

const [BEFORE_ACT, AFTER_ACT] = [faultOf('lost_before'), faultOf('lost_after')];

/** Another post of `plan` on this stage, `ms` before those of the histories; its id. */
function earlier(stage: RestStage, form: Form, ms: number): string {
  const plan = PLANS[form];
  const told = history(form, { stage, plan: { ...plan, now: at(Date.parse(plan.now) - ms) } });
  if (told.end.end !== 'published') throw new Error(told.end.end);
  return told.end.externalId;
}

describe('other posts with the same words', () => {
  it.each(FORMS)("%s: another target's, just before: never taken for ours", (form) => {
    for (const trouble of [BEFORE_ACT, AFTER_ACT]) {
      const stage = stageOf();
      const known = [earlier(stage, form, 30 * SECOND)];
      const told = history(form, { stage, known, troubleFor: atFirstSending(trouble) });
      agrees(told, PLANS[form], form);
      expect(told.end.end).toBe(trouble.acts ? 'published' : 'unsure');
    }
  });

  it.each(FORMS)('%s: one from long before: never taken for ours', (form) => {
    for (const trouble of [BEFORE_ACT, AFTER_ACT]) {
      const stage = stageOf();
      const strange = [earlier(stage, form, HOUR)];
      const told = history(form, { stage, strange, troubleFor: atFirstSending(trouble) });
      agrees(told, PLANS[form], form);
      expect(told.end.end).toBe(trouble.acts ? 'published' : 'unsure');
    }
  });

  it.each(FORMS)('%s: a second one that nobody knows: nobody can say which is ours', (form) => {
    const stage = stageOf();
    const strange = [earlier(stage, form, 30 * SECOND)];
    const told = history(form, { stage, strange, troubleFor: atFirstSending(AFTER_ACT) });
    expect(told.there).toHaveLength(1);
    expect(told.end).toEqual({ end: 'unsure', mayAppear: false });
  });
});

describe('more posts than one page of the list holds', () => {
  /** Colleagues post `many` times before the first look, and once more before every further question. */
  const colleagues = (
    stage: RestStage,
    many: number,
    ids: string[],
    then: Trouble | null = null,
  ) => {
    const post = (now: number, text: string) => {
      const r = stage.wire.publish({ ...PLANS.words, text }, NOTHING_PREPARED, 'theirs');
      const [first] = stage.network.handle(r, { now: at(now), token: TOKEN });
      ids.push(first?.response.headers['x-restli-id'] ?? '');
    };
    const busy = (n: number, way: Way): Trouble => ({
      name: 'colleagues',
      acts: true,
      again: false,
      meet(go, network) {
        const isFirst = ids.length === 0;
        for (let i = 0; i < (isFirst ? many : 1); i += 1) post(way.now, `Theirs ${n}.${i}`);
        return then !== null && way.calls.filter((what) => what === 'look').length === 2
          ? then.meet(go, network)
          : go();
      },
    });
    return busy;
  };
  const among = (
    form: Form,
    many: number,
    sending: Trouble,
    killAfter: number,
    page2?: Trouble,
  ) => {
    const stage = stageOf();
    const strange: string[] = [];
    const busy = colleagues(stage, many, strange, page2);
    const told = history(form, {
      stage,
      strange,
      killAfter,
      troubleFor: (n, what, way) => {
        if (what === 'look') return busy(n, way);
        return what === 'publish' ? sending : null;
      },
    });
    expect(strange.length).toBeGreaterThan(many);
    expect(strange).not.toContain('');
    return told;
  };

  // 49: ours is the last one of the first page, and by the next question the first one of the second.
  it.each(crossed(FORMS, [49, 60]))('%s: found once behind %i others', (form, many) => {
    const calls = history(form).way.calls.length;
    // No kill, then one after the first page, then one after the second.
    for (const killAfter of [-1, calls - 1, calls]) {
      const told = among(form, many, AFTER_ACT, killAfter);
      agrees(told, PLANS[form], form);
      expect(told.isKilled).toBe(killAfter >= 0);
      expect(told.end.end).toBe('published');
      expect(told.way.sendings).toBe(1);
    }
    const none = among(form, many, BEFORE_ACT, -1);
    expect(none).toMatchObject({ there: [], end: { end: 'unsure' } });
  });

  it.each([...OF_NETWORK, ...UNREADABLE, ...READABLE])(
    'the second page met by $name: the look is no move, or it finds the post',
    (trouble) => {
      const told = among('words', 60, AFTER_ACT, -1, trouble);
      agrees(told, PLANS.words, trouble.name);
      expect(told.end.end).toBe('published');
      expect(told.way.sendings).toBe(1);
    },
  );
});

// ---------- what arrives ----------

describe('what arrives is what was written', () => {
  const words = sendable(200);
  const media = (form: Form, all: readonly string[], i: number): SendMedia[] =>
    PLANS[form].media.map((file, k) => ({ ...file, alt: all[(i + 7 * k + 1) % all.length] ?? '' }));

  /** The link of ours stands on another line, before the words, or in brackets behind them. */
  const placed = (text: string, link: string, i: number): string =>
    [`${text}\n${link}`, `${link} ${text}`, `${text} (${link})`][i % 3] ?? '';

  it.each(FORMS)(
    '%s: 200 hostile texts, with every file, its words, the link and its title',
    async (form) => {
      const all = await words;
      expect(all).toHaveLength(200);
      for (const [i, text] of all.entries()) {
        const title = all[(i + 100) % all.length] ?? '';
        const link = LINKS[i % LINKS.length] ?? '';
        const isArticle = form === 'article';
        const plan: SendPlan = {
          ...PLANS[form],
          text: isArticle ? text : placed(text, link, i),
          title: form === 'video' ? title : null,
          link: isArticle ? { url: link, title } : null,
          linkCode: CODE,
          media: media(form, all, i),
        };
        const stage = stageOf();
        const told = history(form, { stage, plan });
        const name = JSON.stringify(plan);
        agrees(told, plan, name);
        expect(told.end.end, name).toBe('published');
        const [post] = stage.network.standing(FAR, ACCOUNT);
        expect(post, name).toMatchObject({ text: plan.text, title: plan.title, link: plan.link });
        const files = post?.media.map(({ mediaId, kind, alt }) => ({ mediaId, kind, alt }));
        expect(files, name).toEqual(
          plan.media.map(({ mediaId, kind, alt }) => ({ mediaId, kind, alt })),
        );
        expect(listed(told, plan), name).toMatchObject([
          { externalId: post?.id, state: 'public', text: plan.text, link },
        ]);
      }
    },
  );
});

/** What the list says an hour after a history. */
function listed({ way }: Pick<Told, 'way'>, plan: SendPlan): readonly LookPost[] {
  const { wire } = way.stage;
  way.now = Date.parse(plan.now) + 2 * HOUR;
  const t = { ...plan, now: at(way.now), sentAt: plan.now, externalId: null };
  const r = wire.look(t, NOTHING_PREPARED, null);
  const said = heard(way.ask(r, NOTHING_PREPARED), (x) =>
    wire.readLook(x, t, NOTHING_PREPARED, null),
  );
  if (!said.ok || said.value.state !== 'candidates') throw new Error(JSON.stringify(said));
  return said.value.posts;
}

// ---------- after it stands there ----------

/** A public post an hour later, and a way to ask with one trouble. */
function publicOne(form: Form, options: Partial<FrontOptions> = {}) {
  const stage = stageOf(options);
  const told = history(form, { stage });
  if (told.end.end !== 'published') throw new Error(told.end.end);
  const { externalId: id } = told.end;
  const plan = PLANS[form];
  const one = new Sending(stage, 'text');
  one.now = Date.parse(plan.now) + HOUR;
  const ask = (r: WireRequest, trouble: Trouble | null = null, token = TOKEN) => {
    one.pass(SECOND);
    const go = (): Answer => one.ask(r, token)[0] ?? null;
    return (trouble === null ? go() : trouble.meet(go, stage.network))?.response ?? null;
  };
  /** The error of an answer that has no reader; null: a success. */
  const errorOf = (r: WireRequest, trouble: Trouble | null = null, token = TOKEN) => {
    const answer = ask(r, trouble, token);
    return answer === null ? LOST : stage.wire.errorOf(answer, r);
  };
  const standing = () => stage.network.standing(FAR, ACCOUNT);
  return { ...told, stage, plan, id, one, ask, errorOf, standing, account: plan.account };
}
const TROUBLES = [...OF_NETWORK, ...UNREADABLE, ...SAYS_NOTHING];

describe('a change', () => {
  const NEW = 'Changed (now) #sea2027 {hashtag|x}';

  it.each(byForm(TROUBLES))(
    '$form: $name: the new words stand there, in one post',
    ({ form, trouble }) => {
      const { way, id, plan, account, errorOf, standing, one } = publicOne(form);
      const change = () => linkedin.edit?.(account, id, NEW) as WireRequest;
      let error = errorOf(change(), trouble);
      let changes = 1;
      while (error !== null) {
        expect(['unclear', 'later', 'sign_in']).toContain(error.class);
        // The list alone says with which words the post stands there.
        const isThere = listed({ way }, plan).some(
          ({ externalId, text }) => externalId === id && text === NEW,
        );
        if (error.class === 'unclear' && isThere) break;
        error = errorOf(change());
        changes += 1;
      }
      expect(changes).toBeLessThanOrEqual(2);
      expect(standing()).toMatchObject([{ id, text: NEW }]);
      one.pass(HOUR);
      expect(listed({ way }, plan)).toMatchObject([{ externalId: id, text: NEW }]);
    },
  );
});

describe('a removal', () => {
  const removal = ({ account, id }: ReturnType<typeof publicOne>) =>
    linkedin.remove?.(account, id) as WireRequest;

  it.each(FORMS)('%s: removed twice, both a success', (form) => {
    const post = publicOne(form);
    for (let time = 1; time <= 2; time += 1) {
      expect(post.errorOf(removal(post))).toBeNull();
      expect(post.standing()).toEqual([]);
    }
    expect(listed(post, post.plan)).toEqual([]);
  });

  it.each(byForm(TROUBLES))('$form: $name: gone only when it is gone', ({ form, trouble }) => {
    const post = publicOne(form);
    let error = post.errorOf(removal(post), trouble);
    if (error === null) expect(post.standing()).toEqual([]);
    for (let times = 0; error !== null; times += 1) {
      expect(times).toBe(0);
      expect(['unclear', 'later', 'sign_in']).toContain(error.class);
      error = post.errorOf(removal(post));
    }
    expect(post.standing()).toEqual([]);
  });

  it.each(FORMS)('%s: without the right to it, it still counts as standing', (form) => {
    const [first] = ACCOUNTS;
    if (first === undefined) throw new Error('no accounts');
    const other = { ...first, externalId: '2000009', name: 'Another page', token: 'token-2' };
    const post = publicOne(form, { accounts: [...ACCOUNTS, other] });
    const error = post.errorOf(removal(post), null, 'token-2');
    expect(error).toEqual({ class: 'refused', code: 'no_right', retryAfterMs: null });
    expect(post.standing()).toHaveLength(1);
    // LinkedIn may hide from such a person that there is a post at all.
    for (const trouble of READABLE.filter(({ acts }) => !acts)) {
      const said = post.errorOf(removal(post), trouble);
      expect(['refused', 'unclear'], trouble.name).toContain(said?.class);
      expect(post.standing()).toHaveLength(1);
    }
  });
});

describe('comments', () => {
  const PERSON = { ref: 'urn:li:person:zZ9yXw', name: 'Ada Example' };
  const ANSWER = 'Thank you (all) #1 @Ada <3';

  function spoken(form: Form, text = 'Nice') {
    const post = publicOne(form);
    const { stage, id, one, ask, account } = post;
    const say = (words: string, under?: string) =>
      stage.network.comment(id, {
        text: words,
        author: PERSON,
        now: at(one.now),
        ...(under === undefined ? {} : { under }),
      });
    const notice = say(text);
    const comment = notice.externalId;
    /** The list below `under`, read to its end, each comment once. `between`: what happens after a page. */
    const all = (under: string | null, between = () => {}) => {
      const found = new Map<string, FoundComment>();
      let page: string | null = null;
      let pages = 0;
      do {
        const asked: string | null = page;
        const r = COMMENTS.list.request(account, id, under, asked);
        const said: ReturnType<typeof COMMENTS.list.read> = heard(ask(r), (x) =>
          COMMENTS.list.read(x, account, id, under, asked),
        );
        if (!said.ok) throw new Error(JSON.stringify(said));
        for (const item of said.value.items) found.set(item.externalId, item);
        page = said.value.next;
        pages += 1;
        between();
      } while (page !== null);
      return { found: [...found.values()], pages };
    };
    const single = (which: string) =>
      heard(ask(COMMENTS.one.request(account, which)), (x) => COMMENTS.one.read(x, account, which));
    const answered = (trouble: Trouble | null = null) =>
      heard(ask(COMMENTS.answer.request(account, { post: id, comment }, ANSWER), trouble), (x) =>
        COMMENTS.answer.read(x),
      );
    return { ...post, notice, comment, say, all, single, answered };
  }
  const own = (found: readonly FoundComment[]) =>
    found.filter((one) => one.own).map(({ text }) => text);

  it.each(FORMS)('%s: from the notice to the answer, and removed', async (form) => {
    const [text = ''] = (await sendable(9)).slice(-1);
    const { stage, id, one, ask, account, notice, comment, all, single, answered } = spoken(
      form,
      text,
    );
    const told = (which: typeof notice) => {
      const { headers, body } = stage.network.noticeOf(which);
      expect(COMMENTS.hook.verify(headers, body, stage.secret ?? '')).toBe(true);
      expect(COMMENTS.hook.verify(headers, body, 'another secret')).toBe(false);
      return COMMENTS.hook.read(body);
    };
    const named = { accountExternalId: ACCOUNT, externalId: comment, comment: null };
    expect(told(notice)).toEqual([{ ...named, change: 'added', postExternalId: id }]);
    const theirs = { externalId: comment, text, own: false, authorRef: PERSON.ref };
    expect(single(comment)).toMatchObject({ ok: true, value: theirs });
    expect(all(null).found).toMatchObject([{ ...theirs, postExternalId: id }]);

    const said = answered();
    if (!said.ok) throw new Error(JSON.stringify(said));
    expect(all(comment).found).toMatchObject([
      { externalId: said.value.externalId, own: true, text: ANSWER, parentExternalId: comment },
    ]);

    one.pass(SECOND);
    const gone = stage.network.removeComment(comment, at(one.now));
    expect(told(gone)).toEqual([{ ...named, change: 'removed', postExternalId: id }]);
    expect(single(comment)).toMatchObject({ ok: false, error: { class: 'not_found' } });
    expect(all(null).found).toEqual([]);
    // And the list of notices tells the same to whoever missed them.
    const since = PLANS[form].now;
    const r = COMMENTS.notices.request(account, since, null);
    const noted = heard(ask(r), (x) => COMMENTS.notices.read(x, account, since, null));
    if (!noted.ok) throw new Error(JSON.stringify(noted));
    expect(noted.value.items).toEqual([
      { ...named, change: 'added', postExternalId: null },
      { ...named, externalId: said.value.externalId, change: 'added', postExternalId: null },
      { ...named, change: 'removed', postExternalId: null },
    ]);
  });

  it.each(crossed(FORMS, ['the last', 'the first', 'in between'] as const))(
    '%s: 51 answers under one comment, ours %s of them and its answer lost: found once',
    (form, place) => {
      const { comment, say, all, answered } = spoken(form);
      const [before, after] = { 'the last': [50, 0], 'the first': [0, 50], 'in between': [1, 49] }[
        place
      ];
      for (let n = 0; n < (before ?? 0); n += 1) say(`Before ${n}`, comment);
      expect(answered(AFTER_ACT)).toEqual({ ok: false, error: LOST });
      for (let n = 0; n < (after ?? 0); n += 1) say(`After ${n}`, comment);
      const { found, pages } = all(comment);
      expect(pages).toBe(2);
      expect(found).toHaveLength(51);
      expect(own(found)).toEqual([ANSWER]);
      // One more comes between two pages, and an entry stands on both.
      const moved = all(comment, () => void say('Another', comment));
      expect(moved.found).toHaveLength(51);
      expect(own(moved.found)).toEqual([ANSWER]);
    },
  );

  it.each(byForm([...TROUBLES, ...READABLE]))(
    '$form: $name to an answer: never answered twice',
    ({ form, trouble }) => {
      const { comment, all, answered, one } = spoken(form);
      let said = answered(trouble);
      let answers = 1;
      while (!said.ok && said.error.class !== 'unclear') {
        // The class says that nothing was done.
        expect(['later', 'sign_in']).toContain(said.error.class);
        said = answered();
        answers += 1;
      }
      expect(answers).toBe(trouble.again ? 2 : 1);
      one.pass(HOUR);
      expect(own(all(comment).found)).toEqual(trouble.acts || trouble.again ? [ANSWER] : []);
    },
  );
});

describe('figures', () => {
  it.each(FORMS)('%s: a post with none counts 0, and one with some as LinkedIn says', (form) => {
    const { stage, id, ask, account } = publicOne(form);
    const { figures } = linkedin;
    const read = () => {
      const r = figures?.request(account, [id]) as WireRequest;
      const said = heard(ask(r), (x) => figures?.read(x, [id]) as WireAnswer<never[]>);
      if (!said.ok) throw new Error(JSON.stringify(said));
      return said.value as readonly { externalId: string; figure: string; value: number | null }[];
    };
    const names = ['shown', 'reached', 'clicks', 'reactions', 'comments', 'shares'];
    expect(read()).toEqual(names.map((figure) => ({ externalId: id, figure, value: 0 })));
    stage.network.setFigures(id, { shown: 7 });
    expect(read()).toContainEqual({ externalId: id, figure: 'shown', value: 7 });
  });
});
