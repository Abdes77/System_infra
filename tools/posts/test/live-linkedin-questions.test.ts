// @vitest-environment node
// The ways and the questions of the live tool against the made-up LinkedIn of `linkedin-net.ts`. The rule:
// "yes" and "no" only where an answer proves them. What keeps the page clean is tested in
// `live-linkedin.test.ts`.
import { afterAll, describe, expect, it } from 'vitest';
import type { WireResponse } from '../../../packages/posts/src/index.ts';
import { QUESTIONS } from '../live-linkedin.mjs';
import { answersOf, callsOf, stepsOf, TABLE } from '../live-linkedin-questions.mjs';
import {
  BYTES,
  bodyOf,
  type Call,
  CODE,
  envOf,
  files,
  type Hook,
  isCounted,
  isDelete,
  isList,
  isLook,
  isNewComment,
  isPublish,
  isRoles,
  isSpoken,
  isUpload,
  type Json,
  json,
  nth,
  type Options,
  PAGE,
  PERSON,
  pretended,
  problem,
  removeFiles,
  TOKEN,
} from './linkedin-net.ts';

const ENV = envOf(files());
afterAll(removeFiles);
const fake = (options?: Options) => pretended(ENV, options);
const ofPart = (part: 1 | 2) => QUESTIONS.filter((key) => (TABLE as Json)[key].part === part);
type Part = 1 | 2;

/** The good answer of `test`, with another body. */
const changed =
  (test: (c: Call) => boolean, change: (body: Json, call: Call) => Json | undefined): Hook =>
  (call, act) => {
    if (!test(call)) return undefined;
    const told = act();
    return told.status >= 300 ? told : json(told.status, change(bodyOf(told), call), told.headers);
  };
const instead =
  (test: (c: Call) => boolean, told: WireResponse | 'throw'): Hook =>
  (call) =>
    test(call) ? told : undefined;
const count1 = (c: Call) => /[?&]count=1(&|$)/.test(c.query);
const isImages = (c: Call) => c.method === 'GET' && c.path === '/rest/images';
const isVideoStart = (c: Call) => c.path === '/rest/videos' && c.query.includes('initialize');
const isComments = (c: Call) => c.method === 'GET' && c.path.endsWith('/comments');
const isUnder = (c: Call) => isComments(c) && c.path.includes('urn:li:comment:');
const isOfPost = (c: Call) => isComments(c) && !isUnder(c);
const isOneComment = (c: Call) => /\/comments\/\d+$/.test(c.path);
const isAnswer = (c: Call) => isSpoken(c) && !isNewComment(c);
const isNotices = (c: Call) => c.path.endsWith('Notifications');
const isPeople = (c: Call) => c.path === '/v2/people';
const isUnknown = (c: Call) => c.query.includes('999999999999999');
const isFigures = (c: Call) => c.path.endsWith('ShareStatistics');
const sharesIn = (c: Call) => (c.query.match(/urn%3Ali%3Ashare%3A/g) ?? []).length;
const ugcIn = (c: Call) => (c.query.match(/urn%3Ali%3AugcPost%3A/g) ?? []).length;
const isTen = (c: Call) => isFigures(c) && sharesIn(c) === 10;
const isEleven = (c: Call) => isFigures(c) && sharesIn(c) === 11;
const isUgc = (c: Call) => isFigures(c) && sharesIn(c) === 0 && ugcIn(c) > 0;
const isBoth = (c: Call) => isFigures(c) && sharesIn(c) > 0 && ugcIn(c) > 0;
const isRight = (c: Call) => isFigures(c) && sharesIn(c) === 1 && ugcIn(c) === 0;
const nthLook = (n: number) => nth(isLook, n);
const withText = (row: Json, change: (text: string) => string) => ({
  ...row,
  commentary: change(row.commentary),
});

describe('a good run', () => {
  it('[both parts] each question has exactly one line, all is deleted, at most 100 calls', async () => {
    const lines: string[] = [];
    for (const part of [1, 2] as const) {
      const g = fake();
      expect(await g.part(part)).toBe(0);
      expect(g.mine()).toEqual([]);
      expect(g.counted()).toBeLessThanOrEqual(100);
      const own = g.lines.filter((line) => line.startsWith('question '));
      expect(own.map((line) => line.split(/[ :]/)[1])).toEqual(ofPart(part));
      const others = QUESTIONS.length - own.length;
      expect(g.lines.at(-1)).toBe(`${others} questions more are asked by --part=${3 - part}`);
      lines.push(...own);
    }
    expect(lines.map((line) => line.split(/[ :]/)[1])).toEqual(QUESTIONS);
    for (const line of lines) {
      expect(line).toMatch(
        /^question [a-z0-9_]+: (yes|no|unclear \([a-z0-9_]+\))(, \d+ of \d+ came|, status \d+)?$/,
      );
    }
  });

  it('[part 1] answers with yes what this LinkedIn does right, with no what it does not', async () => {
    const g = fake();
    await g.part(1);
    const no = {
      picture_not_available: 'no, status 400',
      last_byte_is_end: 'no',
      state_after_201_video: 'no',
    };
    for (const key of ofPart(1)) {
      expect(g.answered(key), key).toBe((no as Json)[key] ?? 'yes');
    }
  });

  it('[part 2] the same', async () => {
    const g = fake();
    await g.part(2);
    const other = {
      no_answers_404: 'no, status 200',
      names_people: 'yes, 1 of 1 came',
      roles_page_count: 'unclear (no_such_page)',
    };
    for (const key of ofPart(2)) {
      expect(g.answered(key), key).toBe((other as Json)[key] ?? 'yes');
    }
  });

  it('[part 1] sends every form of a post, with what the questions need', async () => {
    const g = fake();
    await g.part(1);
    const posts = g.calls.filter(isPublish).map((c) => c.body);
    const [words, again] = posts;
    for (const sign of '\\|{}@[]()<>#*_~') expect(words.commentary).toContain(`\\${sign}`);
    expect(words.commentary).toContain('{hashtag|\\#|testing}');
    expect(words.commentary).toContain(`https://example.com/test?c=${CODE}`);
    expect(again).toEqual(words);
    const contents = posts.map(({ content }) => content).filter(Boolean);
    const [article, picture, pictures, video, early] = contents;
    expect(article.article).toMatchObject({
      source: expect.stringContaining(CODE),
      title: 'Test, please ignore',
      thumbnail: expect.stringMatching(/^urn:li:image:/),
    });
    expect(picture.media.id).toMatch(/^urn:li:image:/);
    expect(pictures.multiImage.images).toHaveLength(3);
    expect(video.media).toMatchObject({ id: expect.stringMatching(/^urn:li:video:/) });
    expect(early.media.id).toMatch(/^urn:li:image:/);
    const long = posts.map((post) => post.commentary).find((text) => text.length > 2_999);
    expect(long.length).toBeGreaterThan(3_000);
    expect(long.replace(/\\(.)/g, '$1')).toHaveLength(3_000);
    const parts = g.calls.filter((c) => isUpload(c) && c.path.includes('uploadedVideo'));
    expect(parts.map(({ request }) => request.bodyOf?.to)).toEqual([
      4_194_304,
      8_388_608,
      BYTES.video,
    ]);
  });

  it('[part 2] the first comment is a request of the tool, and comments lie a minute apart', async () => {
    const g = fake();
    await g.part(2);
    const spoken = g.calls.filter(isSpoken);
    const post = g.calls.find(isLook)?.path.split('/')[3];
    expect(spoken[0]?.path).toBe(`/rest/socialActions/${post}/comments`);
    expect(spoken[0]?.body).toEqual({
      actor: `urn:li:organization:${PAGE}`,
      object: post,
      message: { text: `Test, please ignore. Code ${CODE}, comment 1.` },
    });
    for (const [i, call] of spoken.slice(1).entries()) {
      expect(call.at - (spoken[i] as Call).at).toBeGreaterThan(60_000);
    }
    // Read back by the list and by its id, under the post and under the activity LinkedIn names.
    const ones = g.calls.filter(isOneComment).map((c) => c.path.split('/')[3]);
    expect(ones).toEqual([
      post,
      ...ones.slice(1).map(() => expect.stringMatching(/^urn:li:activity:/)),
    ]);
    expect(ones).toHaveLength(3);
    const objects = spoken.filter(isAnswer).map((c) => c.body.object);
    expect(objects).toEqual([post, expect.stringMatching(/^urn:li:activity:/), post]);
  });

  it('[plan] the calls of the ways, their posts and the end stay below 100 for part 2', () => {
    const steps = stepsOf(null, '2');
    const calls = steps.reduce((sum, step) => sum + callsOf(step), 0);
    const posts = steps.reduce((sum, step) => sum + step.posts, 0);
    expect(3 + calls + 2 * posts + 10).toBeLessThanOrEqual(100);
    // The own calls of every question are counted by exactly one way.
    const asked = ['1', '2'].flatMap((part) => stepsOf(null, part).flatMap((step) => step.asks));
    const needy = QUESTIONS.filter((key) => (TABLE as Json)[key].calls > 0);
    expect(asked.toSorted()).toEqual(needy.toSorted());
  });

  it('[plan] no way makes more calls or posts than it says', async () => {
    for (const part of [1, 2] as const) {
      const g = fake();
      // Everything at work for ever, so that each way waits as long as it may.
      g.state.hook = changed(isLook, (body) => ({ ...body, lifecycleState: 'PUBLISH_REQUESTED' }));
      await g.part(part);
      const steps = stepsOf(null, `${part}`);
      const most = steps.reduce((sum, step) => sum + callsOf(step), 0);
      const making = g.calls.slice(0, g.calls.findLastIndex((c) => !isDelete(c) && !isList(c)) + 1);
      expect(making.filter(isCounted).length).toBeLessThanOrEqual(3 + most);
    }
  });
});

describe('a judgment is proven by an answer', () => {
  const run = async (part: Part, hook: Hook, options?: Options) => {
    const g = fake(options);
    g.state.hook = hook;
    const code = await g.part(part);
    return { g, code };
  };
  type Case = [key: string, hook: () => Hook, expected: string, options?: Options];
  const each = (part: Part, cases: Case[]) => async () => {
    for (const [key, hook, expected, options] of cases) {
      const { g } = await run(part, hook(), options);
      expect(g.answered(key), `${key} ${hook}`).toBe(expected);
      expect(g.mine(), key).toEqual([]);
    }
  };
  const commentary = (change: (text: string) => string): Hook => {
    const inList = changed(isList, (body) => ({
      ...body,
      elements: body.elements.map((row: Json) => withText(row, change)),
    }));
    const byId = changed(isLook, (body) => withText(body, change));
    return (call, act) => inList(call, act) ?? byId(call, act);
  };

  it(
    '[part 1] a wrong answer gives no',
    each(1, [
      [
        'error_body_readable',
        () => instead((c) => c.path.endsWith('urn:li:image:0'), json(400, {})),
        'no',
      ],
      [
        'error_name_in_code',
        () => instead((c) => c.path.endsWith('urn:li:image:0'), problem(400)),
        'no',
      ],
      [
        'hashtag_template',
        () => commentary((t) => t.replace('{hashtag|\\#|testing}', '\\#testing')),
        'no',
      ],
      [
        'hashtag_underscore',
        () => commentary((t) => t.replace('test\\_tag}', 'test}\\_tag')),
        'no',
      ],
      ['hashtag_accent', () => commentary((t) => t.replace('café}', 'caf}é')), 'no'],
      ['hashtag_digits', () => commentary((t) => t.replace('test2026}', 'test}2026')), 'no'],
      [
        'escapes_not_counted',
        () =>
          instead(
            (c) => isPublish(c) && c.body.commentary.length > 3_000,
            problem(400, 'FIELD_LENGTH_TOO_LONG'),
          ),
        'no, status 400, serviceErrorCode 65600',
      ],
      ['escapes_not_counted', () => commentary((t) => t.slice(0, 3_000)), 'no (cut)'],
      ['text_as_sent', () => commentary((t) => t.replace('Signs: ', 'Signs:')), 'no'],
      [
        'link_unshortened',
        () => commentary((t) => t.replace(/https:\S+/, 'https://lnkd.in/abc')),
        'no',
      ],
      [
        'picture_upload_put',
        () => instead((c) => isUpload(c) && c.path.includes('uploaded-image'), problem(405)),
        'no, status 405, serviceErrorCode 65600',
      ],
      [
        'etag_without_marks',
        () => (call, act) =>
          isUpload(call) && call.path.includes('uploadedVideo')
            ? json(200, '', { etag: `"${act().headers.etag}"` })
            : undefined,
        'no',
      ],
    ]),
  );

  it(
    '[part 1] a state that is not public at once gives no, for each form',
    each(1, [
      ...['text', 'article', 'picture', 'pictures'].map((form, i): Case => {
        // The looks: words, hashtags, long, after the delete, then one for each form.
        const at = [1, 5, 6, 7][i] as number;
        return [
          `state_after_201_${form}`,
          () => {
            const isIt = nthLook(at);
            return changed(isIt, (body) => ({ ...body, lifecycleState: 'PROCESSING' }));
          },
          'no',
        ];
      }),
      [
        'state_after_201_text',
        () => instead(nthLook(1), problem(404)),
        'no, status 404, serviceErrorCode 65600',
      ],
    ]),
  );

  it(
    '[part 1] a yes where the made-up LinkedIn says no',
    each(1, [
      [
        'last_byte_is_end',
        () =>
          changed(isVideoStart, (body) => {
            body.value.uploadInstructions.at(-1).lastByte = BYTES.video - 1;
            return body;
          }),
        'yes',
      ],
      [
        'picture_not_available',
        () => (call, act) => {
          // Taken while the picture is at work: the post is made without it here.
          if (!isPublish(call) || !call.body.commentary.includes('Early.')) return undefined;
          return act().status === 400
            ? json(201, '', { 'x-restli-id': 'urn:li:share:6999999999999999999' })
            : undefined;
        },
        'yes',
        { picturesTakeMs: 9_000 },
      ],
    ]),
  );

  it(
    '[part 1] an unreadable or another answer gives unclear',
    each(1, [
      [
        'hashtag_template',
        () => instead(nth(isPublish, 1), problem(400, 'INVALID_VALUE')),
        'unclear (invalid), status 400, serviceErrorCode 65600',
      ],
      ['hashtag_template', () => instead(nthLook(1), problem(500)), 'yes'],
      [
        'escapes_not_counted',
        () => instead((c) => isPublish(c) && c.body.commentary.length > 3_000, problem(422)),
        'unclear (maybe_there), status 422, serviceErrorCode 65600',
      ],
      [
        'escapes_not_counted',
        () => commentary((t) => t.replace('text', 'TEXT')),
        'unclear (other_text)',
      ],
      ['text_as_sent', () => instead(isList, problem(500)), 'unclear (not_in_list)'],
      [
        'picture_upload_put',
        () =>
          instead((c) => isUpload(c) && c.path.includes('uploaded-image'), json(403, 'no error')),
        'unclear (unclear), status 403',
      ],
      ['picture_upload_put', () => instead(isUpload, 'throw'), 'unclear (lost)'],
      [
        'picture_not_available',
        () => () => undefined,
        'unclear (was_ready)',
        { picturesTakeMs: 0 },
      ],
      [
        'etag_without_marks',
        () => instead((c) => isUpload(c) && c.path.includes('uploadedVideo'), json(200, '')),
        'unclear (no_etag)',
      ],
      ['last_byte_is_end', () => instead(isVideoStart, json(200, {})), 'unclear (other_answer)'],
      [
        'state_after_201_text',
        () => instead(nthLook(1), problem(500)),
        'unclear (unclear), status 500, serviceErrorCode 65600',
      ],
      [
        'state_after_201_text',
        () => instead(nthLook(1), json(404, 'no error')),
        'unclear (unclear), status 404',
      ],
      [
        'state_after_201_picture',
        () => instead((c) => isImages(c), problem(500)),
        'unclear (unclear)',
      ],
      [
        'same_words_again',
        () => instead(nth(isPublish, 2), problem(403)),
        'unclear (no_right), status 403, serviceErrorCode 65600',
      ],
      [
        'deleted_look_404',
        () => instead(nthLook(4), json(404, 'no error')),
        'unclear (unclear), status 404',
      ],
      ['delete_again_204', () => instead(nth(isDelete, 2), 'throw'), 'unclear (lost)'],
    ]),
  );

  it('[deleted twice] another answer to the second delete is no, and no trouble for the end', async () => {
    // For good: the end must not ask again for what is gone and take that answer for a refusal.
    let id = '';
    const { g, code } = await run(1, (call) => {
      if (!isDelete(call)) return undefined;
      if (id === call.path) return problem(404, 'NOT_FOUND');
      id ||= call.path;
      return undefined;
    });
    expect(g.answered('delete_again_204')).toBe('no, status 404, serviceErrorCode 65600');
    expect(code).toBe(0);
  });

  it('[deleted twice] a first delete that is refused: no further post is made', async () => {
    const { g, code } = await run(1, instead(nth(isDelete, 1), problem(403)));
    expect(g.answered('delete_again_204')).toBe('unclear (not_tried)');
    expect(g.count(isPublish)).toBe(4);
    expect(g.mine()).toEqual([]);
    expect(code).toBe(0);
  });

  it('[lost answer] of a post that only a list showed says nothing of its state after a 201', async () => {
    const isLost = nth((c) => isPublish(c) && c.body.commentary.includes('With a link.'), 1);
    const { g, code } = await run(1, (call, act) => {
      if (!isLost(call)) return undefined;
      act();
      return 'throw';
    });
    expect(code).toBe(0);
    expect(g.answered('state_after_201_article')).toBe('unclear (lost)');
    expect(g.answered('state_after_201_picture')).toBe('yes');
  });

  it('[odd hashtags] refused together they are asked one by one', async () => {
    const { g, code } = await run(1, (call) =>
      isPublish(call) && call.body.commentary.includes('test2026')
        ? problem(400, 'INVALID_VALUE')
        : undefined,
    );
    expect(code).toBe(0);
    expect(g.answered('hashtag_underscore')).toBe('yes');
    expect(g.answered('hashtag_accent')).toBe('yes');
    expect(g.answered('hashtag_digits')).toBe('no, status 400, serviceErrorCode 65600');
    expect(g.counted()).toBeLessThanOrEqual(100);
    expect(g.mine()).toEqual([]);
  });

  it('[odd hashtags] refused together, and no calls left to ask them alone: not_tried', async () => {
    const { g } = await run(1, (call, act) => {
      if (isPublish(call) && call.body.commentary.includes('test2026')) {
        return problem(400, 'INVALID_VALUE');
      }
      return changed(isLook, (body) => ({ ...body, lifecycleState: 'PROCESSING' }))(call, act);
    });
    expect(g.said()).toContain('nothing more is made (calls)');
    for (const kind of ['underscore', 'accent', 'digits']) {
      expect(g.answered(`hashtag_${kind}`)).toBe('unclear (not_tried)');
    }
    expect(g.mine()).toEqual([]);
  });

  it('[same words] a second post that no answer named is found and deleted: no', async () => {
    for (const told of [json(201, ''), problem(500), problem(422), 'throw'] as const) {
      const isAgain = nth(isPublish, 2);
      const g = fake({ refusesDuplicates: false });
      let id = '';
      g.state.hook = (call, act) => {
        if (!isAgain(call)) return undefined;
        id = act().headers['x-restli-id'] as string;
        return told;
      };
      expect(await g.part(1)).toBe(0);
      expect(id).toMatch(/^urn:li:share:/);
      expect(g.answered('same_words_again')).toMatch(/^no/);
      expect(g.calls.filter(isDelete).map((c) => c.path)).toContain(`/rest/posts/${id}`);
      expect(g.mine()).toEqual([]);
    }
  });

  it(
    '[part 2] a wrong answer gives no',
    each(2, [
      [
        'no_comments_404',
        () => instead(nth(isOfPost, 1), json(200, { elements: [] })),
        'no, status 200',
      ],
      [
        'comments_newest_first',
        () =>
          changed(
            (c) => isOfPost(c) && !count1(c),
            (body) => ({ ...body, elements: body.elements.toReversed() }),
          ),
        'no',
      ],
      [
        'comments_start_count',
        () => (call, act) => {
          const whole = changed(count1, (body) => ({
            ...body,
            elements: [body.elements[0], body.elements[0]],
          }));
          return isOfPost(call) ? whole(call, act) : undefined;
        },
        'no',
      ],
      [
        'comments_next_link',
        () =>
          changed(
            (c) => isOfPost(c) && count1(c),
            (body) => ({ ...body, paging: { start: 1, count: 1, links: [] } }),
          ),
        'no',
      ],
      [
        'comment_one_activity',
        () => instead((c) => isOneComment(c) && c.path.includes('activity'), problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'answer_status_201',
        () => (call, act) => (isAnswer(call) ? json(200, bodyOf(act())) : undefined),
        'no, status 200',
      ],
      [
        'answer_has_comment_urn',
        () => changed(isAnswer, (body) => ({ ...body, commentUrn: undefined })),
        'no',
      ],
      [
        'answer_object_activity',
        () => instead((c) => isAnswer(c) && c.body.object.includes('activity'), problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'answer_to_answer',
        () => instead(nth(isAnswer, 3), problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'notices_time_range',
        () => instead((c) => isNotices(c) && c.query.includes('timeRange'), problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'notices_start_count',
        () => instead((c) => isNotices(c) && count1(c), json(200, { elements: [] })),
        'no',
      ],
      [
        'notices_comment_row',
        () =>
          changed(isNotices, (body) => ({
            ...body,
            elements: body.elements.map((row: Json) => ({
              ...row,
              generatedActivity: 'urn:li:activity:1',
            })),
          })),
        'no',
      ],
      [
        'lookup_unknown_404',
        () => instead(isUnknown, json(200, { results: {}, statuses: {}, errors: {} })),
        'no',
      ],
      [
        'lookup_unknown_404',
        () => instead(isUnknown, problem(404)),
        'no, status 404, serviceErrorCode 65600',
      ],
      [
        'names_people',
        () => instead(isPeople, problem(403)),
        'no, status 403, serviceErrorCode 65600',
      ],
      [
        'names_people_key',
        () =>
          changed(isPeople, () => ({
            results: { one: { id: 'other', localizedFirstName: PERSON } },
          })),
        'no',
      ],
      [
        'figures_ugc_list',
        () => instead(isUgc, problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'figures_both_lists',
        () => instead(isBoth, problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'figures_both_lists',
        () => changed(isBoth, (body) => ({ ...body, elements: body.elements.slice(1) })),
        'no',
      ],
      [
        'figures_more_than_ten',
        () => instead(isEleven, problem(400)),
        'no, status 400, serviceErrorCode 65600',
      ],
      [
        'figures_none_left_out',
        () =>
          changed(isRight, (_body, call) => ({
            elements: [
              {
                share: decodeURIComponent(/shares=List\(([^)]*)\)/.exec(call.query)?.[1] ?? ''),
                totalShareStatistics: { clickCount: 0 },
              },
            ],
          })),
        'no',
      ],
      [
        'figures_right_after',
        () => instead(isRight, problem(404)),
        'no, status 404, serviceErrorCode 65600',
      ],
    ]),
  );

  it(
    '[part 2] a yes where the made-up LinkedIn says no',
    each(2, [['no_answers_404', () => instead(nth(isUnder, 1), problem(404)), 'yes']]),
  );

  it(
    '[part 2] an answer that proves nothing gives unclear',
    each(2, [
      [
        'no_comments_404',
        () => instead(nth(isOfPost, 1), json(404, 'no error')),
        'unclear (unclear), status 404',
      ],
      [
        'no_comments_404',
        () => changed(isLook, (body) => ({ ...body, lifecycleState: 'PROCESSING' })),
        'unclear (not_public)',
      ],
      [
        'no_answers_404',
        () => instead(nth(isUnder, 1), problem(500)),
        'unclear (unclear), status 500, serviceErrorCode 65600',
      ],
      // The list never shows the answer either: the address may be what LinkedIn does not know.
      ['no_answers_404', () => instead(isUnder, problem(404)), 'unclear (no_control)'],
      [
        'comments_newest_first',
        () => changed(isOfPost, (body) => ({ ...body, elements: body.elements.slice(0, 1) })),
        'unclear (too_few)',
      ],
      [
        'comments_newest_first',
        () =>
          changed(isOfPost, (body) => ({
            ...body,
            elements: body.elements.map((one: Json) => ({
              ...one,
              created: { ...one.created, time: 1_800_000_000_000 },
            })),
          })),
        'unclear (no_times)',
      ],
      [
        'comments_start_count',
        () => instead((c) => isOfPost(c) && count1(c), json(200, { elements: [{ id: '1' }] })),
        'unclear (other_entry)',
      ],
      [
        'comments_next_link',
        () => instead((c) => isOfPost(c) && count1(c), json(200, {})),
        'unclear (whole_list)',
      ],
      [
        'comment_one_activity',
        () => instead((c) => isOneComment(c) && c.path.includes('activity'), json(200, {})),
        'unclear (other_answer)',
      ],
      [
        'comment_one_activity',
        () => instead(isOneComment, problem(404)),
        'unclear (gone), status 404, serviceErrorCode 65600',
      ],
      [
        'answer_status_201',
        () => instead(isAnswer, problem(500)),
        'unclear (unclear), status 500, serviceErrorCode 65600',
      ],
      [
        'answer_has_comment_urn',
        () => instead(isAnswer, json(201, 'half')),
        'unclear (unreadable)',
      ],
      [
        'answer_object_activity',
        () => instead(isAnswer, problem(400)),
        'unclear (invalid), status 400, serviceErrorCode 65600',
      ],
      [
        'answer_to_answer',
        () => (call, act) => (nthAnswer(call) ? json(201, bodyOf(act()).id) : undefined),
        'unclear (unreadable)',
      ],
      [
        'notices_time_range',
        () => instead(isNotices, problem(400)),
        'unclear (invalid), status 400, serviceErrorCode 65600',
      ],
      [
        'notices_time_range',
        () => instead(isNotices, json(200, { elements: [] })),
        'unclear (no_row)',
      ],
      [
        'notices_comment_row',
        () => instead(isNotices, json(200, { elements: [] })),
        'unclear (no_row)',
      ],
      [
        'notices_start_count',
        () => {
          // A notice comes after the first list, so the second place is that of the first one before.
          let newest: Json | undefined;
          return (call, act) => {
            if (!isNotices(call)) return undefined;
            if (count1(call)) return json(200, { elements: [newest] });
            const { elements } = bodyOf(act());
            if (newest !== undefined) return json(200, { elements: [{ action: 'LIKE' }] });
            newest = elements[0];
            return undefined;
          };
        },
        'unclear (new_row)',
      ],
      ['lookup_unknown_404', () => instead(isUnknown, json(200, 'half')), 'unclear (unreadable)'],
      [
        'names_people',
        () => instead(isPeople, json(200, { results: {} })),
        'unclear (none_came), 0 of 1 came',
      ],
      ['names_people', () => instead(isPeople, 'throw'), 'unclear (lost)'],
      [
        'names_people_key',
        () => instead(isPeople, json(200, { results: {} })),
        'unclear (none_came)',
      ],
      [
        'figures_ugc_list',
        () => instead((c) => isTen(c) || isUgc(c), problem(400)),
        'unclear (invalid), status 400, serviceErrorCode 65600',
      ],
      [
        'figures_more_than_ten',
        () => instead((c) => isTen(c) || isEleven(c), problem(400)),
        'unclear (invalid), status 400, serviceErrorCode 65600',
      ],
      [
        'figures_both_lists',
        () => changed(isFigures, (body) => ({ ...body, elements: [] })),
        'unclear (no_figures)',
      ],
      [
        'figures_none_left_out',
        () => instead(isRight, json(200, {})),
        'unclear (other_answer), status 200',
      ],
      [
        'figures_right_after',
        () => instead(isRight, problem(500)),
        'unclear (unclear), status 500, serviceErrorCode 65600',
      ],
    ]),
  );
  const nthAnswer = (c: Call) => isAnswer(c) && c.body.message.text.includes('comment 4.');

  it('[no proof] a file of whole parts, a post nobody had seen, notices from before the start', async () => {
    const start = json(200, { value: { uploadInstructions: [{ lastByte: 4_194_303 }] } });
    const judge = (video: number) =>
      TABLE.last_byte_is_end.judge({ videoStart: start, sizes: { video } } as never);
    expect([judge(4_194_304), judge(4_194_303), judge(4_194_305)]).toEqual([
      'unclear (whole_parts)',
      'no',
      'no',
    ]);
    const unseen = await run(1, (call) =>
      isLook(call) && call.path.endsWith('002') && !unseenDeleted(call) ? problem(500) : undefined,
    );
    expect(unseen.g.answered('deleted_look_404')).toBe('unclear (not_seen_before)');
    const old = await run(
      2,
      changed(isNotices, (body) => ({
        ...body,
        elements: body.elements.map((row: Json) => ({ ...row, lastModifiedAt: 1 })),
      })),
    );
    expect(old.g.answered('notices_time_range')).toBe('no (ignored)');
    // Also when the second question about it has no answer.
    let asked = 0;
    const alone = await run(2, (call, act) => {
      if (!isNotices(call)) return undefined;
      asked += 1;
      if (asked > 1) return problem(500);
      const { elements } = bodyOf(act());
      return json(200, { elements: elements.map((row: Json) => ({ ...row, lastModifiedAt: 1 })) });
    });
    expect(alone.g.answered('notices_time_range')).toBe('no (ignored)');
  });
  let looks = 0;
  /** The three looks at the post are over; the next one is that after its delete. */
  const unseenDeleted = (_call: Call) => ++looks > 3;

  it('[ignored] a list that passes over the time range is no', async () => {
    // Every notice there is, whatever start is asked for.
    const { g } = await run(2, (call, act) => {
      if (!isNotices(call) || !call.query.includes('count=50')) return undefined;
      const { elements } = bodyOf(act());
      first ??= elements;
      return json(200, { elements: first });
    });
    expect(g.answered('notices_time_range')).toBe('no (ignored)');
  });
  let first: Json[] | undefined;

  it('[roles] a page with fewer rows and a link to the next one', async () => {
    for (const [start, expected] of [
      [1, 'yes'],
      [50, 'no'],
    ] as const) {
      const { g } = await run(2, (call, act) => {
        if (!isRoles(call)) return undefined;
        const { elements } = bodyOf(act());
        if (!call.query.includes('start=0')) return json(200, { elements: elements.slice(0, 1) });
        const links = [{ rel: 'next', href: `/rest/organizationAcls?count=50&start=${start}` }];
        return json(200, { elements: elements.slice(0, 1), paging: { start: 0, count: 1, links } });
      });
      expect(g.answered('roles_page_count')).toBe(expected);
    }
  });

  it('[tool] a judgment that throws is unclear, and the others stand', () => {
    const lines = answersOf({ errors: null, rolePages: [], persons: new Set() }, '1');
    expect(lines[0]).toBe('question error_body_readable: unclear (tool_error)');
    expect(lines).toContain('question delete_again_204: unclear (not_tried)');
  });
});

describe('a run that ends early', () => {
  it('[calls] that run out: the rest is not_tried, all is deleted', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (isCounted(call) && g.counted() > 100) return problem(429);
      return changed(isLook, (body) => ({ ...body, lifecycleState: 'PROCESSING' }))(call, act);
    };
    expect(await g.part(1)).toBe(0);
    expect(g.said()).toContain('nothing more is made (calls)');
    expect(g.answered('picture_not_available')).toBe('unclear (not_tried)');
    expect(g.lines.filter((line) => line.startsWith('question '))).toHaveLength(ofPart(1).length);
    expect(g.counted()).toBeLessThanOrEqual(100);
    expect(g.mine()).toEqual([]);
  });

  it('[429] in the middle of part 2: nothing more is made, all is deleted', async () => {
    const isIt = nth(isAnswer, 1);
    const g = fake();
    g.state.hook = (call) => (isIt(call) ? problem(429) : undefined);
    expect(await g.part(2)).toBe(0);
    expect(g.said()).toContain('nothing more is made (rate)');
    expect(g.answered('no_comments_404')).toBe('yes');
    expect(g.answered('answer_status_201')).toBe(
      'unclear (rate), status 429, serviceErrorCode 65600',
    );
    for (const key of ['answer_to_answer', 'comments_next_link', 'figures_ugc_list']) {
      expect(g.answered(key), key).toBe('unclear (not_tried)');
    }
    expect(g.count(isPublish)).toBe(1);
    expect(g.mine()).toEqual([]);
  });

  it('[first comment] refused: what hangs on it is unclear, the rest is asked', async () => {
    const g = fake();
    g.state.hook = instead(nth(isNewComment, 1), problem(403));
    expect(await g.part(2)).toBe(0);
    expect(g.said()).toContain('the first comment: refused (no_right), status 403');
    const keys = QUESTIONS.filter((key) => /^(no_answers|comments?_|answer_)/.test(key));
    expect(keys).toHaveLength(9);
    for (const key of keys) expect(g.answered(key), key).toBe('unclear (no_comment)');
    expect(g.answered('no_comments_404')).toBe('yes');
    expect(g.answered('names_people')).toBe('yes, 1 of 1 came');
    expect(g.answered('figures_right_after')).toBe('yes');
    expect(g.mine()).toEqual([]);
  });

  it('[first comment] a lost answer to it: the list shows the comment, and it goes on', async () => {
    const isFirst = nth(isNewComment, 1);
    const g = fake();
    g.state.hook = (call, act) => {
      if (!isFirst(call)) return undefined;
      act();
      return 'throw';
    };
    expect(await g.part(2)).toBe(0);
    expect(g.answered('answer_status_201')).toBe('yes');
  });

  it('[nothing secret] planted in every answer: token, address, name, text of a comment', async () => {
    const secrets = [
      TOKEN,
      'planted',
      'Paula',
      'Plantedname',
      'dms-uploads',
      'https://',
      'Hello from',
    ];
    const plant = (body: Json): Json => ({
      ...body,
      planted: `${TOKEN} ${PERSON} https://www.linkedin.com/dms-uploads/planted`,
      ...(Array.isArray(body.elements)
        ? {
            elements: [
              ...body.elements,
              ...body.elements.slice(0, 1).map((one: Json) =>
                one.message === undefined
                  ? { ...one, note: TOKEN }
                  : {
                      ...one,
                      id: '7200000000000000999',
                      commentUrn: undefined,
                      message: { text: `Hello from ${PERSON}` },
                    },
              ),
            ],
          }
        : {}),
    });
    for (const part of [1, 2] as const) {
      const g = fake();
      g.state.hook = (call, act) => {
        const told = act();
        if (told.status >= 400) return problem(told.status);
        // A list with a row twice is none of the figures.
        if (told.body.length < 3 || isFigures(call)) return told;
        const body = bodyOf(told);
        return typeof body === 'object' ? json(told.status, plant(body), told.headers) : told;
      };
      await g.part(part);
      expect(g.mine()).toEqual([]);
      expect(g.lines.filter((line) => line.startsWith('question '))).toHaveLength(
        ofPart(part).length,
      );
      for (const secret of secrets) expect(g.said()).not.toContain(secret);
    }
  });
});
