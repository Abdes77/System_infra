// The stage for the shared cases: the wire under test, by names, before a fresh small LinkedIn.

import type { PostForm, PostWire, SendMedia, SendPlan } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import type { PretendedAccount } from '@erp/posts/stand-in';
import type { WireStage } from '@erp/posts/stand-in/contract';
import { mediaOf, planOf } from '../../../posts/test/walk/run.ts';
import { linkedin } from '../../src/index.ts';
import { type FrontOptions, type SmallLinkedIn, smallLinkedIn } from './front.ts';
import { named } from './named.ts';
import { urnOf } from './names.ts';

export const ACCOUNT = '1000001';
export const TOKEN = 'token-1';
const SECRET = 'app-secret-1';

/** 51: one more than the wire asks for at once, so that the names of accounts have a second page. */
export const ACCOUNTS: readonly PretendedAccount[] = Array.from({ length: 51 }, (_, i) => ({
  externalId: `${1_000_001 + i}`,
  parentExternalId: null,
  name: `Page ${i + 1}`,
  token: TOKEN,
  facts: NO_ACCOUNT_FACTS,
}));

const picture = (n: number): SendMedia =>
  mediaOf({ mediaId: `p${n}`, alt: `Boat (${n})`, width: 1_000 + n });
/** Three parts, the last one shorter. */
const FILM = mediaOf({
  mediaId: 'v1',
  kind: 'video',
  format: 'mp4',
  width: 1_080,
  height: 1_920,
  bytes: 11_000_000,
  seconds: 20,
  alt: 'A film of a boat',
});
export const MEDIA: Readonly<Record<PostForm, readonly SendMedia[]>> = {
  text: [],
  picture: [picture(1)],
  pictures: [picture(1), picture(2), picture(3)],
  video: [FILM],
};
export const FORMS: readonly PostForm[] = ['text', 'picture', 'pictures', 'video'];

export const planFor = (form: PostForm, more: Partial<SendPlan> = {}): SendPlan =>
  planOf(ACCOUNT, { media: MEDIA[form], ...more });

export const frontOf = (more: Partial<FrontOptions> = {}): SmallLinkedIn =>
  smallLinkedIn({
    accounts: ACCOUNTS,
    files: [...MEDIA.pictures, ...MEDIA.video],
    worksForMs: 90_000,
    picturesTakeMs: 3_000,
    secret: SECRET,
    ...more,
  });

export type RestStage = WireStage & { network: SmallLinkedIn };
export function stageOf(more: Partial<FrontOptions> = {}, wire: PostWire = linkedin): RestStage {
  const front = frontOf(more);
  // The authors of the shared cases have names; at LinkedIn they are persons and organisations.
  const network: SmallLinkedIn = {
    ...front,
    comment: (post, { author, ...said }) =>
      front.comment(post, { ...said, author: { ...author, ref: urnOf(author.ref) } }),
  };
  return {
    wire: named(wire),
    network,
    account: ACCOUNT,
    token: TOKEN,
    accounts: ACCOUNTS.map(({ externalId }) => externalId),
    secret: SECRET,
    plan: (form) => planFor(form),
  };
}
