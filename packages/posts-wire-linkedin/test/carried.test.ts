// @vitest-environment node
// Nothing of a post is lost on the way. The shared contract compares the text, the link with its title and
// the files with their order; it still passes when a wire drops an alternative text. Whoever adds a form of
// a post adds it to the table here.
import type { Prepared, SendPlan, WireRequest, WireResponse } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, mediaOf, planOf } from '../../posts/test/walk/run.ts';
import { prepare, readPrepare } from '../src/picture.ts';
import { publish } from '../src/post.ts';

type Publish = typeof publish;

const image = (n: number) => `urn:li:image:C${n}`;
const link = { url: 'https://example.com/carried?x=1#y', title: 'A title of its own' };
const picture = (n: number) =>
  mediaOf({ mediaId: `file-${n}`, alt: `Alternative text number ${n}`, bytes: 500 + n });
const pictures = (count: number) => Array.from({ length: count }, (_, i) => picture(i + 1));

/** The table of the forms. */
const FORMS: Readonly<Record<string, Partial<SendPlan>>> = {
  'a link': { link },
  'an article with a picture': { link, media: pictures(1) },
  'one picture': { media: pictures(1) },
  'two pictures': { media: pictures(2) },
  'ten pictures': { media: pictures(10) },
};

/** Every request of the post, from the plan to the post itself. */
function requestsOf(t: SendPlan, make: Publish): WireRequest[] {
  let done: Prepared = {
    kind: 'prepared',
    values: {},
    draftId: null,
    addresses: {},
    keptUntil: null,
  };
  const all: WireRequest[] = [];
  let started = 0;
  for (let r = prepare(t, done); r !== null; r = prepare(t, done)) {
    all.push(r);
    let answer: WireResponse = bare(201);
    if (r.url.endsWith('initializeUpload')) {
      started += 1;
      const uploadUrl = `https://www.linkedin.com/dms-uploads/C${started}`;
      answer = json(200, { value: { uploadUrl, image: image(started) } });
    } else if (r.method === 'GET') {
      const ids = t.media.map((_, i) => [image(i + 1), { id: image(i + 1), status: 'AVAILABLE' }]);
      answer = json(200, { results: Object.fromEntries(ids) });
    }
    const said = readPrepare(answer, t, done);
    if (!said.ok || said.value.kind !== 'prepared') throw new Error('the post got stuck');
    done = said.value;
  }
  return [...all, make(t, done, 'attempt-1')];
}

/** What of the plan is not in the requests, or stands there wrongly; empty when nothing is lost. */
function lost(t: SendPlan, requests: readonly WireRequest[]): string[] {
  const problems: string[] = [];
  const post = JSON.parse(requests.at(-1)?.body as string);
  const content = post.content ?? {};
  if (t.link !== null) {
    if (content.article?.source !== t.link.url) problems.push('link');
    if (content.article?.title !== t.link.title) problems.push('title');
  }
  const { article, media, multiImage } = content;
  const shown: { id?: string; alt?: string }[] = article?.thumbnail
    ? [{ id: article.thumbnail, alt: article.thumbnailAltText }]
    : (multiImage?.images ?? (media ? [media] : [])).map((x: { id: string; altText?: string }) => ({
        id: x.id,
        alt: x.altText,
      }));
  if (shown.length !== t.media.length) problems.push('number of pictures');
  const uploads = requests.flatMap((r) => (r.bodyOf ? [r] : []));
  if (uploads.length !== t.media.length) problems.push('number of uploads');
  for (const [i, m] of t.media.entries()) {
    const own = uploads.filter((r) => r.bodyOf?.mediaId === m.mediaId);
    const [upload] = own;
    if (own.length !== 1 || upload?.bodyOf?.from !== 0 || upload.bodyOf.to !== m.bytes) {
      problems.push(`upload of ${m.mediaId}`);
    }
    // The address of the n-th start carries the n-th file, and its URN stands at the n-th place.
    if (!upload?.url.endsWith(`/C${i + 1}`)) problems.push(`order of upload ${m.mediaId}`);
    if (shown[i]?.id !== image(i + 1)) problems.push(`picture ${i + 1}`);
    if (shown[i]?.alt !== m.alt) problems.push(`alternative text ${i + 1}`);
  }
  return problems;
}

describe.each(Object.entries(FORMS))('%s', (_name, more) => {
  const t = planOf('1000001', more);

  it('carries everything', () => {
    expect(lost(t, requestsOf(t, publish))).toStrictEqual([]);
  });

  it('fails for a wire that drops something', () => {
    const planted: [string, (content: Content) => void][] = [];
    if (t.link !== null) {
      planted.push(['link', (c) => delete c.article?.source]);
      planted.push(['title', (c) => delete c.article?.title]);
    }
    if (t.media.length > 0) {
      planted.push([
        'alternative text 1',
        (c) => {
          delete c.article?.thumbnailAltText;
          delete c.media?.altText;
          delete c.multiImage?.images[0]?.altText;
        },
      ]);
      planted.push([
        'picture 1',
        (c) => {
          delete c.article?.thumbnail;
          delete c.media;
          c.multiImage?.images.shift();
        },
      ]);
    }
    if (t.media.length > 1) {
      planted.push(['picture 1', (c) => c.multiImage?.images.reverse()]);
    }
    expect(planted.length).toBeGreaterThan(0);
    for (const [what, drop] of planted) {
      const wrong: Publish = (plan, done, key) => {
        const r = publish(plan, done, key);
        const made = JSON.parse(r.body as string);
        drop(made.content);
        return { ...r, body: JSON.stringify(made) };
      };
      expect(lost(t, requestsOf(t, wrong)), what).toContain(what);
    }
  });
});

describe('a wire that sends a file twice or not at all', () => {
  const t = planOf('1000001', { media: pictures(2) });
  it('fails', () => {
    const requests = requestsOf(t, publish);
    const upload = requests.find((r) => r.bodyOf) as WireRequest;
    expect(lost(t, [upload, ...requests])).toContain('upload of file-1');
    expect(
      lost(
        t,
        requests.filter((r) => r !== upload),
      ),
    ).toContain('upload of file-1');
  });
});

interface Content {
  article?: { source?: string; title?: string; thumbnail?: string; thumbnailAltText?: string };
  media?: { altText?: string };
  multiImage?: { images: { altText?: string }[] };
}
