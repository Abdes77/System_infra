// Walks a sample from the plan to the post with written answers, and keeps the calls it made. The sender of
// TPO2 goes the same way: `prepare` until null, `publish` once, `look` by steps.
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '../../src/limits.ts';
import type {
  LookAnswer,
  Prepared,
  PublishAnswer,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '../../src/wire.ts';
import type { Sample } from './frame.ts';

export const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): WireResponse => ({
  status,
  headers,
  body: new TextEncoder().encode(JSON.stringify(body)),
});
export const bare = (
  status: number,
  headers: Record<string, string> = {},
  text = '',
): WireResponse => ({
  status,
  headers,
  body: new TextEncoder().encode(text),
});

export function mediaOf(more: Partial<SendMedia> = {}): SendMedia {
  return {
    mediaId: 'm1',
    kind: 'picture',
    format: 'jpeg',
    width: 1080,
    height: 1080,
    bytes: 400_000,
    seconds: null,
    alt: 'A boat',
    ai: false,
    url: 'https://files.example/one?signature=s',
    ...more,
  };
}
export function planOf(account: string, more: Partial<SendPlan> = {}): SendPlan {
  return {
    account: { externalId: account, parentExternalId: null, facts: NO_ACCOUNT_FACTS },
    now: '2027-01-04T08:00:00.000Z',
    sentAt: null,
    language: 'en',
    text: 'Hello',
    title: null,
    link: null,
    externalId: null,
    linkCode: null,
    appId: null,
    media: [],
    options: {},
    ...more,
  };
}

export interface Walk {
  /** `POST /path?query`, with `account` and `uploadOf` behind it where they are set. */
  calls: string[];
  done: Prepared;
  /** What the last reader said. */
  last: WireAnswer<unknown>;
  published: PublishAnswer | null;
  /** True once an answer said that the post is certainly public. */
  isPublic: boolean;
  look: LookAnswer | null;
}

const spoken = (r: WireRequest): string => {
  const { pathname, search } = new URL(r.url);
  const beside = [r.account && `account ${r.account}`, r.uploadOf && `upload ${r.uploadOf}`];
  return [`${r.method} ${pathname}${search}`, ...beside.filter(Boolean)].join(', ');
};

/** The transport's checks of design 7.2, in short. */
function allowed(wire: Sample, r: WireRequest, t: SendPlan, done: Prepared): void {
  const { protocol, host } = new URL(r.url);
  if (protocol !== 'https:') throw new Error('not https');
  if (r.body !== undefined && r.bodyOf !== undefined) throw new Error('two bodies');
  if (r.uploadOf !== undefined) {
    if (done.addresses[r.uploadOf] !== r.url) throw new Error('not the address of this target');
    if (!wire.uploadHosts.includes(host)) throw new Error(`a strange host for an upload: ${host}`);
    return;
  }
  if (!wire.hosts.includes(host)) throw new Error(`a strange host: ${host}`);
  if (wire.accountOf(r) !== t.account.externalId) throw new Error(`not this account: ${spoken(r)}`);
}

/** `told`: the answers in order. The walk ends at the first failure, at a wait, or when they are used up. */
export function walk(wire: Sample, plan: SendPlan, told: readonly WireResponse[]): Walk {
  const left = [...told];
  let t = plan;
  const w: Walk = {
    calls: [],
    done: NOTHING_PREPARED,
    last: { ok: true, value: null },
    published: null,
    isPublic: false,
    look: null,
  };
  const ask = (r: WireRequest): WireResponse | undefined => {
    allowed(wire, r, t, w.done);
    if (left.length > 0) w.calls.push(spoken(r));
    return left.shift();
  };
  for (;;) {
    const r = wire.prepare(t, w.done);
    if (r === null) break;
    const answer = ask(r);
    if (answer === undefined) return w;
    const said = wire.readPrepare(answer, t, w.done);
    w.last = said;
    if (!said.ok) return w;
    // Asked again after the wait, with the same `done`.
    if (said.value.kind === 'prepared') w.done = said.value;
  }
  const answer = ask(wire.publish(t, w.done, 'attempt-1'));
  if (answer === undefined) return w;
  const said = wire.readPublish(answer, t, w.done);
  w.last = said;
  if (!said.ok) return w;
  w.published = said.value;
  t = { ...t, sentAt: t.now, externalId: said.value.externalId };
  let step: string | null = null;
  for (;;) {
    const seen = ask(wire.look(t, w.done, step));
    if (seen === undefined) return w;
    const looked = wire.readLook(seen, t, w.done, step);
    w.last = looked;
    if (!looked.ok) return w;
    w.look = looked.value;
    if (looked.value.state === 'more') {
      w.isPublic ||= looked.value.isPublic;
      step = looked.value.step;
    } else step = null;
  }
}
