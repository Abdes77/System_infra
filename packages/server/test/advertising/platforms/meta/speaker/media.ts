// A picture, a video and how far the video is. Written from docs/research/advertising-wire-meta.md,
// sections `uploadImage`, `uploadVideo` and `videoState`.
import { cannotSay, jsonAnswer } from './answer.ts';
import { made } from './creates.ts';
import type { Look, Sayer, Understood } from './look.ts';
import {
  accountOf,
  idOf,
  isId,
  meaningOf,
  members,
  type Parts,
  refuse,
  textOf,
} from './request.ts';
import type { Json } from './types.ts';

const MIMES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

function imageHeard({ name, bytes }: Readonly<Record<string, Json>>): Json {
  const called = textOf('name', name);
  if (called.length > 100) refuse(`a name of ${called.length} characters`);
  const [, ending = ''] = /\.([^.]+)$/.exec(called) ?? [];
  const text = textOf('bytes', bytes);
  // `Buffer` skips what is no base64, so it is written again and compared.
  if (Buffer.from(text, 'base64').toString('base64') !== text) refuse('bytes is no base64');
  return {
    name: called,
    mime: meaningOf('the ending of the name', ending.toLowerCase(), MIMES),
    bytes: { $bytes: text },
    // Meta takes a picture only as bytes.
    url: null,
    uploadUrl: null,
  };
}

function videoHeard({ name, file_url }: Readonly<Record<string, Json>>): Json {
  const url = textOf('file_url', file_url);
  if (!/^https?:\/\/[^\s]+$/.test(url)) refuse(`the link ${url}`);
  return { name: textOf('name', name), url };
}

export function hearMedia(parts: Parts, look: Look): Understood | null {
  const { method, path, query, headers, body } = parts;
  const [on = '', edge, ...more] = path;
  if (more.length > 0) return null;
  if (method === 'GET') {
    if (edge !== undefined || query.get('fields') !== 'status') return null;
    members(query.keys(), { required: ['fields'] });
    members(headers.keys(), {});
    const id = idOf(on);
    const accountId = look.owner(id)?.accountId ?? null;
    return { operation: 'videoState', accountId, managerId: null, objectIds: [id], input: { id } };
  }
  const image = edge === 'adimages';
  const accountId = image || edge === 'advideos' ? accountOf(on) : null;
  if (accountId === null || body === null) return null;
  members(query.keys(), {});
  members(headers.keys(), {});
  members(Object.keys(body), { required: ['name', image ? 'bytes' : 'file_url'] });
  return {
    operation: image ? 'uploadImage' : 'uploadVideo',
    accountId,
    managerId: null,
    objectIds: [],
    input: image ? imageHeard(body) : videoHeard(body),
  };
}

/** Meta's words: the state of the whole, then of working on it, then of showing it. */
const STATES = {
  running: ['processing', 'in_progress', 'not_started'],
  ready: ['ready', 'complete', 'complete'],
  failed: ['error', 'error', 'not_started'],
} as const;

export const mediaAnswers: Readonly<Record<string, Sayer>> = {
  uploadImage({ input }, value) {
    const { name } = input as { name: string };
    const { id: hash } = value as { id: string };
    if (!/^[0-9a-f]{32}$/.test(hash)) cannotSay(`the image ${hash}`);
    // Nobody tells the speaker the size of the picture, so the one of the fixtures is said.
    const image = { hash, url: 'https://example.com/i', name, width: 1200, height: 628 };
    return jsonAnswer({ images: { [name]: image } });
  },
  uploadVideo(heard, value, look) {
    const { id } = value as { id: string };
    // Meta's page lists `id` and `video_id` and does not say when which one comes, so both come.
    const isOther = isId(id) && Number(id.at(-1)) % 2 === 0;
    return isOther ? jsonAnswer({ video_id: id, success: true }) : made(heard, value, look);
  },
  videoState({ objectIds: [id = ''] }, value) {
    const { state } = value as { state: keyof typeof STATES };
    const [whole, processing, publishing] = STATES[state] ?? cannotSay(`the state ${state}`);
    return jsonAnswer({
      status: {
        video_status: whole,
        uploading_phase: { status: 'complete' },
        processing_phase: { status: processing },
        publishing_phase: { status: publishing },
      },
      id,
    });
  },
};
