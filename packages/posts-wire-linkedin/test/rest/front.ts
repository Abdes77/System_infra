// A small LinkedIn of our own in front of the pretended network. It reads a request in LinkedIn's form, has
// the network do the same act in its form, and writes the answer as LinkedIn's pages show it. Written from
// docs/research/posting-linkedin.md and the recorded answers, never from `src/`: a mistake of the wire would
// else find its twin here. What it does not know it refuses, readably, so that nothing passes unseen.
//
//   restli.ts, asked.ts  the address and what every request has to bring     little.ts   the text format
//   turn.ts              one request, its calls behind, and its fault        answers.ts  LinkedIn's errors
//   uploads.ts, posts.ts, beside.ts   what it answers                        ids.ts      URNs

import type { CommentNotice, SendMedia, WireRequest } from '@erp/posts';
import { rulesOf } from '@erp/posts';
import {
  createPretendedNetwork,
  type PretendedAccount,
  type PretendedNetwork,
} from '@erp/posts/stand-in';
import { type Said, unknown } from './answers.ts';
import { askedOf, opsOf, UPLOADS } from './asked.ts';
import { besideOf } from './beside.ts';
import { idsOf } from './ids.ts';
import { type PostOptions, postsOf } from './posts.ts';
import { type Fault, Turn } from './turn.ts';
import { uploadsOf } from './uploads.ts';

export interface FrontOptions extends PostOptions {
  accounts: readonly PretendedAccount[];
  /** What LinkedIn would find in the bytes of each of our files; no byte is ever moved here. */
  files: readonly SendMedia[];
  /** So long a video, and a post with one, is at work. */
  worksForMs: number;
  /** So long a picture is `PROCESSING` once its bytes are there. */
  picturesTakeMs: number;
  /** What notices are signed with. */
  secret: string;
}
/** Outside of it every post and every comment has its URN. */
export type SmallLinkedIn = Pick<
  PretendedNetwork,
  'handle' | 'fault' | 'standing' | 'comment' | 'removeComment' | 'noticeOf' | 'setFigures'
>;

type Asked = Parameters<PretendedNetwork['fault']>[0];
/** `ahead`: how many requests that fit go by before it. */
type Kept = Pick<Asked, 'kind' | 'op' | 'ms'> & { ahead: number; times: number };

export function smallLinkedIn(options: FrontOptions): SmallLinkedIn {
  const { accounts, files, worksForMs, picturesTakeMs, secret } = options;
  const net = createPretendedNetwork(rulesOf('linkedin'), { accounts, worksForMs });
  const ids = idsOf(
    (post) => posts.kept(post)?.media.some(({ kind }) => kind === 'video') ?? false,
  );
  const uploads = uploadsOf(files, picturesTakeMs);
  const posts = postsOf(net, ids, uploads, options);
  const beside = besideOf(ids, posts, secret);
  let faults: Kept[] = [];

  /** Counted by the requests of the wire: the older one of two that fit is taken. */
  const faultFor = (r: WireRequest): Fault | null => {
    const ops = opsOf(r);
    let taken: Fault | null = null;
    for (const fault of faults) {
      if (fault.op !== undefined && !ops.includes(fault.op)) continue;
      if (fault.ahead > 0) fault.ahead -= 1;
      else if (taken === null) {
        fault.times -= 1;
        taken = { kind: fault.kind, ms: fault.ms };
      }
    }
    faults = faults.filter(({ times }) => times > 0);
    return taken;
  };

  const answerTo = (turn: Turn, r: WireRequest): Said => {
    if (r.body !== undefined && r.bodyOf !== undefined) throw unknown('two bodies');
    if (r.url.startsWith(`https://${UPLOADS}/`)) return uploads.take(turn, r);
    const asked = askedOf(r);
    const said =
      uploads.answer(turn, asked) ?? posts.answer(turn, asked) ?? beside.answer(turn, asked);
    if (said === null) throw unknown(asked.resource);
    return said;
  };

  const known = (urn: string, id: string | null): string => {
    if (id === null) throw new TypeError(`nothing of LinkedIn's: ${urn}`);
    return id;
  };
  const postOf = (urn: string) => known(urn, ids.postOf(urn));
  const commentOf = (urn: string) => known(urn, ids.commentOf(urn));
  const noticeOut = (one: CommentNotice): CommentNotice => {
    const post = one.postExternalId ?? '';
    const externalId = ids.commentUrn(one.externalId, post);
    return { ...one, externalId, postExternalId: ids.postUrn(post) };
  };

  return {
    handle(r, { now, token }) {
      const turn = new Turn(net, now, token, faultFor(r));
      return turn.delivered(() => answerTo(turn, r));
    },
    fault: ({ skip = 0, times = 1, ...fault }) =>
      void faults.push({ ...fault, ahead: skip, times }),
    standing: posts.standing,
    comment(post, { under, ...said }) {
      const answered = under === undefined ? {} : { under: commentOf(under) };
      const notice = net.comment(postOf(post), { ...said, ...answered });
      beside.heard(notice, said.text, said.author.ref);
      return noticeOut(notice);
    },
    removeComment: (comment, now) => noticeOut(net.removeComment(commentOf(comment), now)),
    noticeOf: (notice) =>
      beside.noticeOf({
        ...notice,
        externalId: commentOf(notice.externalId),
        postExternalId: postOf(notice.postExternalId ?? ''),
      }),
    setFigures: (post, values) => net.setFigures(postOf(post), values),
  };
}
