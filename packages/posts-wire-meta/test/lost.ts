// Goes on where `walk` of `@erp/posts` stops: at a publishing whose answer was lost. As the caller of TPO2
// does, it looks step for step, and never sends anything itself.
import type {
  LookAnswer,
  PostWire,
  Prepared,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { bare, walk } from '../../posts/test/walk/run.ts';

/** No answer that says anything: Meta may have acted, or not. */
export const LOST = bare(500);

/** When it looks, in minutes after the sending; a look of several steps is one look. */
const LOOKS = [1, 5, 15, 60];

/** `GET /3001/feed?limit=50`, with what a Reel's body says it is for, and `account` where it is set. */
export function spoken(r: WireRequest): string {
  const said = r.url
    .replace(/^https:\/\/[^/]+(?:\/v27\.0(?=\/))?/, '')
    .replace(/[?&]appsecret_proof=.*$/, '');
  const phase = /"upload_phase":"(\w+)"/.exec(String(r.body))?.[1];
  const beside = [phase, r.account && `account ${r.account}`].filter(Boolean);
  return [`${r.method} ${decodeURIComponent(said)}`, ...beside].join(', ');
}

export interface Looked {
  /** Every call from the first one on. */
  calls: string[];
  done: Prepared;
  /** What each look said, step for step. */
  said: WireAnswer<LookAnswer>[];
  /** True once an answer said that the post is certainly public. */
  isPublic: boolean;
}

/** `told`: the answers before the publishing, which itself is answered by `LOST`; `looks`: those after it. */
export function lost(
  wire: PostWire,
  plan: SendPlan,
  told: readonly WireResponse[],
  looks: readonly WireResponse[],
): Looked {
  const calls: string[] = [];
  const keep = <T extends WireRequest | null>(r: T): T => {
    if (r !== null) calls.push(spoken(r));
    return r;
  };
  let publishings = 0;
  const kept: PostWire = {
    ...wire,
    prepare: (t, done) => keep(wire.prepare(t, done)),
    publish: (t, done, key) => {
      publishings += 1;
      return keep(wire.publish(t, done, key));
    },
  };
  const w = walk(kept, plan, [...told, LOST]);
  if (publishings !== 1 || w.last.ok || w.last.error.class !== 'unclear') {
    throw new Error(`the publishing was not lost: ${JSON.stringify(w.last)}`);
  }
  const all: Looked = { calls, done: w.done, said: [], isPublic: false };
  let step: string | null = null;
  let look = 0;
  for (const answer of looks) {
    const now = new Date(Date.parse(plan.now) + (LOOKS[look] as number) * 60_000).toISOString();
    const t: SendPlan = { ...plan, sentAt: plan.now, now };
    const r = keep(wire.look(t, w.done, step));
    if (!wire.hosts.includes(new URL(r.url).host)) throw new Error(`a strange host: ${r.url}`);
    if (wire.accountOf(r) !== t.account.externalId) throw new Error('not this account');
    const said = wire.readLook(answer, t, w.done, step);
    all.said.push(said);
    step = null;
    if (said.ok && said.value.state === 'more') {
      all.isPublic ||= said.value.isPublic;
      step = said.value.step;
    } else if (said.ok && said.value.state === 'candidates') step = said.value.next;
    // An error is no move: the same question at the next look.
    if (step === null) look += 1;
  }
  return all;
}
