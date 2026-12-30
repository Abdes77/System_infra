// Posts at the small LinkedIn (docs/research/posting-linkedin.md, "post.*", "look.*", "edit", "remove" and
// "States and answers of a post"). The pretended network keeps them and judges them by the rule file; here
// stands what LinkedIn's form has besides: `little` text, alternative texts, the states and their times.
import type { PretendedNetwork, StandingPost } from '@erp/posts/stand-in';
import {
  badField,
  badPath,
  badQuery,
  badUrn,
  missing,
  no,
  noPost,
  Refused,
  type Said,
  tooLong,
  unknown,
} from './answers.ts';
import { type Asked, bodyOf, cut, idOf, isBag, only, wordIn } from './asked.ts';
import type { Ids } from './ids.ts';
import { type Piece, plainOf, readLittle, writeLittle } from './little.ts';
import type { Bag, Turn } from './turn.ts';
import type { Uploads } from './uploads.ts';

/** Everything that is or will be there: only looked at, for the network's own answer is asked besides. */
const FAR = '2100-01-01T00:00:00.000Z';
const BEGINNING = '2000-01-01T00:00:00.000Z';
const TEN_MINUTES = 600_000;

export interface PostOptions {
  /** Every post is taken with 201, never stands there and fails so much later. Not together with a fault. */
  failsAfterMs?: number | undefined;
  /** "Content is a duplicate of …": the ugc page, for ten minutes; the posts page knows nothing of it. */
  refusesDuplicates?: boolean | undefined;
}
/** A post that was taken and never stood there. */
interface Failed {
  post: StandingPost;
  since: number;
}
interface Told {
  id: string;
  state: string;
  text: string;
  at: string;
}
interface Content {
  /** URNs of the files, in their order, with the alternative text of each. */
  files: { urn: string; alt: string }[];
  link: StandingPost['link'];
  /** The title of a video. */
  title: string | null;
}

export interface Posts {
  answer(turn: Turn, asked: Asked): Said | null;
  /** A post that is there, will be or was, by its name at the network, which alone knows what is there now. */
  kept(post: string): StandingPost | undefined;
  all(): readonly StandingPost[];
  /** What the network says stands there, with our files and all that came in LinkedIn's form. */
  standing: PretendedNetwork['standing'];
}

/** `x` has all of `needed`, and nothing but these and `more`. */
function membersOf(x: unknown, field: string, needed: string[], more: string[] = []): Bag {
  if (!isBag(x)) throw badField(field);
  for (const key of needed) if (x[key] === undefined) throw missing(`${field}.${key}`);
  for (const key of Object.keys(x)) {
    if (!needed.includes(key) && !more.includes(key)) throw badField(`${field}.${key}`);
  }
  return x;
}
function textIn(x: unknown, field: string, most: number): string {
  if (x === undefined) return '';
  if (typeof x !== 'string') throw badField(field);
  if (x.length > most) throw tooLong(field);
  return x;
}
function fileIn(x: unknown, alt: unknown, field: string, most: number) {
  if (typeof x !== 'string') throw badUrn(field, 'image');
  return { urn: x, alt: textIn(alt, `${field}.altText`, most) };
}

function contentOf(x: unknown): Content {
  const none: Content = { files: [], link: null, title: null };
  if (x === undefined) return none;
  const content = membersOf(x, 'content', [], ['article', 'media', 'multiImage']);
  if (Object.keys(content).length !== 1) throw badField('content');
  if (content.article !== undefined) {
    const one = membersOf(
      content.article,
      'article',
      ['source', 'title'],
      ['description', 'thumbnail', 'thumbnailAltText'],
    );
    const { source, thumbnail } = one;
    if (typeof source !== 'string') throw badField('article.source');
    // "The length must be less than 400 characters", "less than 4,086 characters".
    const title = textIn(one.title, 'article.title', 399);
    if (title === '') throw no(400, 'title cannot be blank.', 'INVALID_VALUE_BLANK_FIELD');
    textIn(one.description, 'article.description', 4_085);
    if (thumbnail === undefined && one.thumbnailAltText !== undefined) throw badField('thumbnail');
    if (thumbnail !== undefined && idOf(thumbnail, 'image') === null) {
      throw badUrn('article.thumbnail', 'image');
    }
    const files =
      thumbnail === undefined
        ? []
        : [fileIn(thumbnail, one.thumbnailAltText, 'article.thumbnail', 4_085)];
    return { files, link: { url: source, title }, title: null };
  }
  if (content.media !== undefined) {
    const one = membersOf(content.media, 'media', ['id'], ['altText', 'title']);
    if (idOf(one.id, 'image') === null && idOf(one.id, 'video') === null) {
      throw badUrn('content.media.id', 'image or video');
    }
    const title = one.title === undefined ? null : textIn(one.title, 'media.title', 4_086);
    return { files: [fileIn(one.id, one.altText, 'media', 4_086)], link: null, title };
  }
  const { images } = membersOf(content.multiImage, 'multiImage', ['images']);
  // "Minimum of 2 images and maximum of 20 images."
  if (!Array.isArray(images) || images.length < 2 || images.length > 20) throw badField('images');
  const files = images.map((image) => {
    const one = membersOf(image, 'images', ['id'], ['altText']);
    if (idOf(one.id, 'image') === null) throw badUrn('images.id', 'image');
    return fileIn(one.id, one.altText, 'images', 4_086);
  });
  return { ...none, files };
}

export function postsOf(
  net: PretendedNetwork,
  ids: Ids,
  uploads: Uploads,
  { failsAfterMs, refusesDuplicates = false }: PostOptions,
): Posts {
  /** By the words a reader sees: how they were put together, hashtags apart from bare signs. */
  const pieces = new Map<string, Piece[]>();
  /** By the URN of a file: what a post said of it. */
  const alts = new Map<string, string>();
  const titles = new Map<string, string | null>();
  const changed = new Map<string, number>();
  const removed = new Set<string>();
  const failed = new Map<string, Failed>();
  const sent: { body: string; at: number }[] = [];

  /** Every post there ever was: its account and its form, and with it the kind of its URN, outlive it. */
  const known = new Map<string, StandingPost>();

  // As it will be once all that is under way has happened, so a removal that comes late is in it already.
  const all = () => {
    const posts = net.standing(FAR);
    for (const post of posts) known.set(post.id, post);
    return posts;
  };
  const kept = (post: string) => all().find(({ id }) => id === post) ?? known.get(post);

  const wordsOf = (x: unknown): string => {
    if (typeof x !== 'string') throw missing('commentary');
    const read = readLittle(x);
    if (read === null) throw badField('commentary');
    const plain = plainOf(read);
    pieces.set(plain, read);
    return plain;
  };

  const create = (turn: Turn, asked: Asked): Said => {
    only(asked, []);
    const told = membersOf(
      bodyOf(asked),
      'post',
      ['author', 'commentary', 'visibility', 'distribution', 'lifecycleState'],
      ['isReshareDisabledByAuthor', 'content'],
    );
    const { feedDistribution } = membersOf(
      told.distribution,
      'distribution',
      ['feedDistribution'],
      ['targetEntities', 'thirdPartyDistributionChannels'],
    );
    // "PUBLISHED is the only accepted field during creation." The rest is what makes a post public.
    if (told.lifecycleState !== 'PUBLISHED') throw badField('lifecycleState');
    if (told.visibility !== 'PUBLIC') throw badField('visibility');
    if (feedDistribution !== 'MAIN_FEED') throw badField('feedDistribution');
    const account = idOf(told.author, 'organization');
    if (account === null) throw badUrn('author', 'organization');
    const text = wordsOf(told.commentary);
    const { files, link, title } = contentOf(told.content);
    turn.ask('GET', 'facts', { account });
    const fileIds = files.map(({ urn }) => uploads.fileFor(turn, urn, account));
    for (const { urn, alt } of files) {
      alts.set(urn, alt);
      titles.set(urn, title);
    }
    const body = JSON.stringify(told);
    if (refusesDuplicates) {
      const isTwice = sent.some((one) => one.body === body && turn.now < one.at + TEN_MINUTES);
      if (isTwice) throw no(422, 'Content is a duplicate of urn:li:share:7000000000000000001');
      turn.own((at) => sent.push({ body, at }));
    }
    const post = { text, title: null, link, options: {}, files: [], ids: fileIds };
    const made = turn.act('POST', 'posts', { account }, post);
    const id = String(made.id);
    if (failsAfterMs !== undefined) {
      const own = kept(id);
      if (own !== undefined) failed.set(id, { post: own, since: turn.now });
      turn.ask('DELETE', `posts/${id}`, { account });
    }
    // Nothing is promised of what follows: "PUBLISH_REQUESTED" can stand for every form.
    return { status: 201, headers: { 'x-restli-id': ids.postUrn(id) } };
  };

  const contentShown = ({ link, media }: StandingPost): Bag => {
    const [first] = media;
    const altOf = (urn: string) => (alts.get(urn) ? { altText: alts.get(urn) } : {});
    if (link !== null) {
      const thumbnail = first === undefined ? {} : { thumbnail: first.mediaId };
      return { article: { source: link.url, title: link.title, ...thumbnail } };
    }
    if (first === undefined) return {};
    if (media.length === 1) return { media: { id: first.mediaId, ...altOf(first.mediaId) } };
    const images = media.map(({ mediaId: id }) => ({ id, ...altOf(id) }));
    return { multiImage: { images } };
  };
  /** `isPublic`: only then was it ever published, and only then does it say since when. */
  const shown = (post: StandingPost, lifecycleState: string, at: string): Bag => {
    const createdAt = Date.parse(at);
    const isPublic = lifecycleState === 'PUBLISHED';
    const content = contentShown(post);
    // The sample of the images page reads its author back in the older form of the same number.
    const type = 'media' in content ? 'company' : 'organization';
    return {
      id: ids.postUrn(post.id),
      author: `urn:li:${type}:${post.account}`,
      commentary: writeLittle(pieces.get(post.text) ?? [{ words: post.text }]),
      visibility: 'PUBLIC',
      lifecycleState,
      createdAt,
      lastModifiedAt: changed.get(post.id) ?? createdAt,
      ...(isPublic ? { publishedAt: Date.parse(post.at) } : {}),
      content,
      distribution: { feedDistribution: 'MAIN_FEED', thirdPartyDistributionChannels: [] },
      lifecycleStateInfo: { isEditedByAuthor: isPublic && changed.has(post.id) },
      isReshareDisabledByAuthor: false,
    };
  };
  const failedShown = (turn: Turn, { post, since }: Failed): Bag => {
    const isOver = turn.now >= since + (failsAfterMs ?? 0);
    const state = isOver ? 'PUBLISH_FAILED' : 'PUBLISH_REQUESTED';
    return shown(post, state, new Date(since).toISOString());
  };
  /** The words are those of now: `kept` has a change already that comes late. */
  const toldShown = ({ id, state, text, at }: Told): Bag => {
    const post = kept(id);
    if (post === undefined) throw new Error(`the network told of ${id}, which it does not have`);
    return shown({ ...post, text }, state === 'public' ? 'PUBLISHED' : 'PUBLISH_REQUESTED', at);
  };

  /** "By default, viewContext is READER", who sees only what was published. */
  const isSeen = (asked: Asked): ((post: Bag) => boolean) => {
    const context = wordIn(asked, 'viewContext') ?? 'READER';
    if (context !== 'READER' && context !== 'AUTHOR') throw badQuery();
    return (post) => context === 'AUTHOR' || post.lifecycleState === 'PUBLISHED';
  };

  const list = (turn: Turn, asked: Asked): Said => {
    only(asked, ['q', 'author'], ['start', 'count', 'sortBy', 'viewContext']);
    if (asked.header('x-restli-method') !== 'FINDER' || wordIn(asked, 'q') !== 'author') {
      throw badQuery();
    }
    const account = idOf(wordIn(asked, 'author'), 'organization');
    const sortBy = wordIn(asked, 'sortBy') ?? 'LAST_MODIFIED';
    if (account === null) throw badUrn('author', 'organization');
    if (sortBy !== 'LAST_MODIFIED' && sortBy !== 'CREATED') throw badQuery();
    const seen = isSeen(asked);
    const rows: Bag[] = [];
    for (let before: unknown = null; ; ) {
      const more = before === null ? {} : { before };
      const page = turn.act('GET', 'posts', { account, since: BEGINNING, ...more });
      rows.push(...(page.posts as Told[]).map(toldShown));
      before = page.next;
      if (before === null) break;
    }
    const never = [...failed.values()].filter(({ post }) => post.account === account);
    rows.push(...never.map((one) => failedShown(turn, one)));
    const key = sortBy === 'CREATED' ? 'createdAt' : 'lastModifiedAt';
    rows.sort((a, b) => Number(b[key]) - Number(a[key]));
    return { status: 200, body: cut(asked, rows.filter(seen), 100) };
  };

  const one = (turn: Turn, asked: Asked, post: string): Said => {
    only(asked, [], ['viewContext']);
    const seen = isSeen(asked);
    const never = failed.get(post);
    const account = (never?.post ?? kept(post))?.account;
    if (account === undefined) throw noPost();
    let body: Bag;
    if (never !== undefined) {
      turn.ask('GET', 'facts', { account });
      body = failedShown(turn, never);
    } else {
      const told = turn.act('GET', `posts/${post}`, { account });
      body = toldShown(told as unknown as Told);
    }
    if (!seen(body)) throw noPost();
    return { status: 200, body };
  };

  const edit = (turn: Turn, asked: Asked, post: string): Said => {
    only(asked, []);
    if (asked.header('x-restli-method') !== 'PARTIAL_UPDATE') throw no(400, 'Bad Request');
    const { patch } = membersOf(bodyOf(asked), 'body', ['patch']);
    const { $set } = membersOf(patch, 'patch', ['$set']);
    const { commentary } = membersOf($set, '$set', ['commentary']);
    const text = wordsOf(commentary);
    const account = kept(post)?.account;
    if (account === undefined) throw noPost();
    turn.act('POST', `posts/${post}/edit`, { account }, { text });
    changed.set(post, turn.now);
    return { status: 204 };
  };

  const remove = (turn: Turn, asked: Asked, post: string): Said => {
    only(asked, []);
    if (asked.header('x-restli-method') !== 'DELETE') throw no(400, 'Bad Request');
    const account = kept(post)?.account;
    if (account === undefined) throw noPost();
    const isAgain = removed.has(post);
    turn.own(() => removed.add(post));
    if (failed.delete(post)) return { status: 204 };
    try {
      turn.act('DELETE', `posts/${post}`, { account });
    } catch (error) {
      // "Deletion requests for a previously deleted UGC Post will return a 204 code".
      const isGone = error instanceof Refused && error.said.status === 404;
      if (!isAgain || !isGone) throw error;
    }
    return { status: 204 };
  };

  return {
    all,
    kept,
    answer(turn, asked) {
      const { method, resource, keys } = asked;
      if (resource !== 'posts') return null;
      const [urn, ...rest] = keys;
      if (urn === undefined) {
        if (method === 'POST') return create(turn, asked);
        if (method === 'GET') return list(turn, asked);
      }
      if (urn === undefined || rest.length > 0) throw unknown(`${method} posts`);
      if (idOf(urn, 'share') === null && idOf(urn, 'ugcPost') === null) throw badPath();
      // Whoever is not signed in learns nothing, not even that there is no such post.
      turn.ask('GET', 'accounts', {});
      const post = ids.postOf(urn);
      if (post === null) throw noPost();
      if (method === 'GET') return one(turn, asked, post);
      if (method === 'POST') return edit(turn, asked, post);
      if (method === 'DELETE') return remove(turn, asked, post);
      throw unknown(`${method} posts`);
    },
    standing: (now, account) =>
      net.standing(now, account).map((post) => ({
        ...post,
        id: ids.postUrn(post.id),
        title: titles.get(post.media[0]?.mediaId ?? '') ?? post.title,
        media: post.media.map((file) => ({
          ...file,
          mediaId: uploads.mediaIdOf(file.mediaId) ?? file.mediaId,
          alt: alts.get(file.mediaId) ?? file.alt,
        })),
      })),
  };
}
