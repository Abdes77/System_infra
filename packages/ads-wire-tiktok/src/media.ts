// Pictures and videos (Q41.916). TikTok fetches them from a link of ours; a file is not sent.
import { at, listAt, readAnswer, textAt } from './answer.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { get, post } from './request.ts';
import type { WireOperations } from './wire.ts';

type Input<K extends 'uploadImage' | 'uploadVideo' | 'videoState'> = Parameters<
  NonNullable<WireOperations[K]>['build']
>[1];

/** The ids of pictures and videos are text (`v0a00…`, `ad-site-…/2026…`), not digits. */
const MEDIA_ID = /^(?!0+$)\S+$/;

/** `id` when it can be the id of a picture or a video. */
export function checkMediaId(id: string, field: string): string {
  if (typeof id !== 'string' || !MEDIA_ID.test(id)) refuse('id_invalid', field);
  return id;
}

/** TikTok cuts a longer name without an error, and without one it takes the end of the link. */
function checkFileName(name: string): string {
  if (typeof name !== 'string' || name.trim() === '') refuse('text_not_supported', 'name');
  if (name.length > 100) refuse('too_long', 'name');
  return name;
}

/** `url` when it is an address of the web and nothing else that a browser would open. */
export function checkLink(url: string | null, field = 'url'): string {
  // A space must be written as %20.
  if (typeof url !== 'string' || !/^https?:\/\/\S+$/i.test(url)) refuse('not_supported', field);
  return url;
}

function idOf(row: unknown, key: string) {
  const id = textAt(row, key);
  if (id === undefined || !MEDIA_ID.test(id)) return { ok: false, error: missing(key) } as const;
  return { ok: true, value: { id } } as const;
}

export const uploadImage = operation<Input<'uploadImage'>, { id: string }>({
  effect: 'change',
  build(ctx, { name, mime, url }) {
    // Not sent: TikTok looks at the file itself.
    if (mime !== 'image/jpeg' && mime !== 'image/png') refuse('not_supported', 'mime');
    return post('/file/image/ad/upload/', {
      advertiser_id: checkId(ctx.accountId, 'accountId'),
      file_name: checkFileName(name),
      upload_type: 'UPLOAD_BY_URL',
      image_url: checkLink(url),
    });
  },
  parse(_ctx, _input, response) {
    const answer = readAnswer(response);
    return answer.ok ? idOf(answer.data, 'image_id') : answer;
  },
});

export const uploadVideo = operation<Input<'uploadVideo'>, { id: string }>({
  effect: 'change',
  build: (ctx, { name, url }) =>
    post('/file/video/ad/upload/', {
      advertiser_id: checkId(ctx.accountId, 'accountId'),
      file_name: checkFileName(name),
      upload_type: 'UPLOAD_BY_URL',
      video_url: checkLink(url),
      // Both together let TikTok change the resolution and the shape.
      flaw_detect: false,
      auto_fix_enabled: false,
    }),
  parse(_ctx, _input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    // "For compatibility reasons, an array […] is returned", with one entry.
    const rows = Array.isArray(answer.data) ? answer.data : [];
    return idOf(rows.length === 1 ? rows[0] : undefined, 'video_id');
  },
});

export const videoState = operation<Input<'videoState'>, { state: 'running' | 'ready' | 'failed' }>(
  {
    effect: 'read',
    build: (ctx, { id }) =>
      get('/file/video/ad/info/', {
        advertiser_id: checkId(ctx.accountId, 'accountId'),
        video_ids: [checkMediaId(id, 'id')],
      }),
    parse(_ctx, { id }, response) {
      const answer = readAnswer(response);
      if (!answer.ok) return answer;
      // `null` stands for an empty list.
      const rows = at(answer.data, 'list') === null ? [] : listAt(answer.data, 'list');
      if (rows === undefined) return { ok: false, error: missing('list') };
      // Left out, or without the field, it is not ready yet or never will be: TikTok does not tell
      // the two apart, so the caller's time limit ends the wait.
      const displayable = at(
        rows.find((row) => textAt(row, 'video_id') === id),
        'displayable',
      );
      if (displayable === true) return { ok: true, value: { state: 'ready' } };
      return { ok: true, value: { state: displayable === false ? 'failed' : 'running' } };
    },
  },
);
