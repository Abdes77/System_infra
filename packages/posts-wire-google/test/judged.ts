// What `checkPost` says of the plan of a wire test: the same question the sender asks before it sends.
import {
  type CheckContext,
  checkPost,
  NO_ACCOUNT_FACTS,
  type PostDoc,
  type PostIssue,
  rulesOf,
  type SendPlan,
} from '@erp/posts';

/** What the sender would ask: the channel of the document that holds the plan. */
export function judged(t: SendPlan): PostIssue[] {
  const doc: PostDoc = {
    format: 1,
    language: t.language,
    base: { text: t.text, link: null, hashtags: [], mediaIds: [], alt: {} },
    channels: {
      c: {
        text: t.text,
        title: null,
        link: t.link?.url ?? null,
        linkTitle: null,
        mediaIds: t.media.map((one) => one.mediaId),
        wishes: {},
        options: t.options,
      },
    },
    claims: [],
    ai: { text: false, pictures: false },
  };
  const ctx: CheckContext = {
    now: t.now,
    at: t.now,
    by: 'person',
    kind: null,
    asks: [],
    unit: null,
    channels: {
      c: { rules: rulesOf('google_business'), account: NO_ACCOUNT_FACTS, earlier: [] },
    },
    media: t.media.map((one) => ({
      id: one.mediaId,
      kind: one.kind,
      format: one.format,
      codec: null,
      width: one.width,
      height: one.height,
      bytes: one.bytes,
      seconds: one.seconds,
      ai: false,
      photographic: false,
      marked: false,
    })),
    claims: [],
    own: { hosts: ['shop.example.com'], phones: [], mails: [], names: [] },
    byPerson: [],
    aiLine: null,
    aiLineAlways: false,
  };
  return checkPost(doc, ctx).filter((issue) => issue.severity === 'error');
}
