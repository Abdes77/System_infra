// A post of words, with a link, or with pictures on a Page: `fb.photo` and `fb.post` of
// docs/research/posting-meta.md. Each picture is uploaded unseen; the one call that makes anything public is
// `publishPost`. A look comes from the network's list of posts (track step TPO10S08).
import type {
  Prepared,
  PublishAnswer,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
  WireWait,
} from '@erp/posts';
import { rulesOf } from '@erp/posts';
import { readAnswer } from '../errors.ts';
import { at, idOf, objectIdOf } from '../read.ts';
import { post } from '../request.ts';
import { instantOf, msOf } from '../time.ts';

/** How long Meta keeps a picture that is not published. */
const KEPT_MS = 24 * 60 * 60 * 1000;

/** The Page a plan is for; a TypeError for what is no id. */
export function pageOfPlan(t: SendPlan): string {
  const page = idOf(t.account.externalId);
  if (page === null) throw new TypeError('the account must be 1 to 20 digits');
  return page;
}

/** What no caller may give. */
function checkPictures(t: SendPlan): void {
  const rules = rulesOf('facebook').pictures;
  if (rules === null || t.media.length > rules.max) throw new TypeError('too many pictures');
  if (t.media.length > 0 && t.link !== null) {
    throw new TypeError('a post has pictures or a link, not both');
  }
  for (const m of t.media) {
    if (m.kind !== 'picture' || !(rules.formats as readonly string[]).includes(m.format)) {
      throw new TypeError('a picture of a kind or format that the network does not take');
    }
    if (typeof m.url !== 'string' || m.url === '') {
      throw new TypeError('a picture without an address');
    }
  }
}

/** The ids of the pictures already uploaded, in the order shown: `photo.0`, `photo.1` and so on. */
function photosOf(t: SendPlan, done: Prepared): string[] {
  const ids: string[] = [];
  while (Object.hasOwn(done.values, `photo.${ids.length}`)) {
    const id = idOf(done.values[`photo.${ids.length}`]);
    if (id === null) throw new TypeError('a picture id must be 1 to 20 digits');
    ids.push(id);
  }
  const kept = Object.keys(done.values).filter((name) => name.startsWith('photo.'));
  if (kept.length !== ids.length || ids.length > t.media.length) {
    throw new TypeError('the uploaded pictures do not form one row');
  }
  if (done.draftId !== null && idOf(done.draftId) === null) {
    throw new TypeError('a draft id must be 1 to 20 digits');
  }
  return ids;
}

/** The next picture to upload, unseen; null: all are there, and for a post without pictures. */
export function preparePost(t: SendPlan, done: Prepared): WireRequest | null {
  const page = pageOfPlan(t);
  checkPictures(t);
  const picture = t.media[photosOf(t, done).length];
  if (picture === undefined) return null;
  return post(`/${page}/photos`, {
    url: picture.url,
    published: false,
    ...(picture.alt === '' ? {} : { alt_text_custom: picture.alt }),
  });
}

/** The answer to exactly `preparePost(t, done)`. */
export function readPreparePost(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
): WireAnswer<Prepared | WireWait> {
  return readAnswer<Prepared>(r, (json) => {
    const ids = photosOf(t, done);
    const id = idOf(at(json, 'id'));
    if (id === null || id === pageOfPlan(t) || ids.includes(id)) return null;
    if (ids.length >= t.media.length) return null;
    return {
      ...done,
      values: { ...done.values, [`photo.${ids.length}`]: id },
      // Counted from the first upload: that picture is the first to go.
      keptUntil: done.keptUntil ?? instantOf(msOf(t.now) + KEPT_MS),
    };
  });
}

/**
 * The body of the post. Kept in one function: should the live check show that a post made with
 * `published: false` can be made public by `is_published`, only `publishPost` and the rule file change.
 * The text goes out as it is: `@[<page id>]` in it is a mention at Meta (for TPO2).
 */
function postBody(t: SendPlan, photos: readonly string[]): object {
  return {
    ...(t.text === '' ? {} : { message: t.text }),
    ...(t.link === null ? {} : { link: t.link.url }),
    ...(photos.length === 0 ? {} : { attached_media: photos.map((id) => ({ media_fbid: id })) }),
  };
}

export function publishPost(t: SendPlan, done: Prepared): WireRequest {
  const page = pageOfPlan(t);
  checkPictures(t);
  const photos = photosOf(t, done);
  if (photos.length !== t.media.length) throw new TypeError('not every picture is uploaded');
  return post(`/${page}/feed`, postBody(t, photos));
}

/**
 * The id of a post is `<number>_<number>`. The first number may differ from the Page's own at a Page of the
 * new kind: the post stands there all the same.
 */
export function readPublishPost(r: WireResponse): WireAnswer<PublishAnswer> {
  return readAnswer<PublishAnswer>(r, (json) => {
    const id = objectIdOf(at(json, 'id'));
    if (id === null || !id.includes('_')) return null;
    return { state: 'published', externalId: id, url: `https://www.facebook.com/${id}` };
  });
}
