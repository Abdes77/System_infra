// The one request that makes a post public (docs/research/posting-linkedin.md, `post.*`): words, an
// article with our own title and picture, one picture or several. Words and titles go out as the person
// wrote them; nothing is counted or cut here, and LinkedIn's refusal says what was too long.
import type { PostWire, Prepared, SendPlan } from '@erp/posts';
import { classify, failed } from './errors.ts';
import { isPostUrn, organizationUrn } from './ids.ts';
import { toLittle } from './little.ts';
import { imagesOf, picturesOf } from './picture.ts';
import { post } from './request.ts';

/** The member `content` of a post; undefined for words alone. */
function contentOf(t: SendPlan, done: Prepared): object | undefined {
  const pictures = picturesOf(t);
  if (pictures.length > 0 && done.values.ready !== '1') {
    throw new TypeError('the pictures are not ready');
  }
  const images = imagesOf(t, done).map((id, i) => {
    const alt = pictures[i]?.alt ?? '';
    return alt === '' ? { id } : { id, altText: alt };
  });
  const [first] = images;
  if (t.link !== null) {
    // `linkTitle.required`: LinkedIn fetches none from the address.
    if (!t.link.title) throw new TypeError('a link needs a title');
    const thumbnail = first && {
      thumbnail: first.id,
      ...(first.altText === undefined ? {} : { thumbnailAltText: first.altText }),
    };
    return { article: { source: t.link.url, title: t.link.title, ...thumbnail } };
  }
  if (first === undefined) return undefined;
  return images.length === 1 ? { media: first } : { multiImage: { images } };
}

export const publish: PostWire['publish'] = (t, done) => {
  const content = contentOf(t, done);
  return post(['rest', 'posts'], {
    author: organizationUrn(t.account.externalId),
    commentary: toLittle(t.text),
    visibility: 'PUBLIC',
    distribution: {
      feedDistribution: 'MAIN_FEED',
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
    ...(content === undefined ? {} : { content }),
  });
};

/** Every post is `accepted` at its 201: it can wait and fail later, and the look by its id settles it. */
export const readPublish: PostWire['readPublish'] = (r) => {
  const error = classify(r, 'post');
  if (error !== null) return { ok: false, error };
  const id = r.headers['x-restli-id'];
  return r.status === 201 && isPostUrn(id)
    ? { ok: true, value: { state: 'accepted', externalId: id } }
    : failed('unclear', 'unclear');
};
