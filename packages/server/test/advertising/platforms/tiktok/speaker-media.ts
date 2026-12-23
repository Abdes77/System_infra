// The part of the stand-in for media: an image and a video by link, and the state of a video.
import type { WireResponse } from '../../../../../ads-wire-tiktok/src/wire.ts';
import type { Asked, SpeakerPart, SpeakerWorld } from './speaker.ts';
import type { Traits } from './speaker-change.ts';
import { fail, may, need, type PathRule } from './speaker-request.ts';
import type { Heard, Json } from './speaker-types.ts';

const upload = (link: string, more: PathRule = {}): PathRule => ({
  advertiser_id: need('id'),
  file_name: need('text'),
  upload_type: need({ one: ['UPLOAD_BY_URL'] }),
  [link]: need('text'),
  ...more,
});

const paths: Record<string, PathRule> = {
  'POST /file/image/ad/upload/': upload('image_url'),
  'POST /file/video/ad/upload/': upload('video_url', {
    flaw_detect: may('bool'),
    auto_fix_enabled: may('bool'),
  }),
  'GET /file/video/ad/info/': {
    advertiser_id: need('id'),
    video_ids: need({ list: 'text', max: 60 }),
  },
};

function hears(asked: Asked, world: SpeakerWorld): Heard {
  const { path, fields } = asked;
  const accountId = fields.advertiser_id as string;
  if (!world.account(accountId)) fail(`account ${accountId}`, 'does not exist');
  const heard = (operation: string, input: Json, objectIds: string[] = []): Heard => ({
    operation,
    accountId,
    managerId: null,
    asPage: null,
    objectIds,
    input,
  });
  if (path === '/file/video/ad/info/') {
    const [id, ...more] = fields.video_ids as string[];
    if (more.length) fail(path, 'one video at a time is asked here');
    return heard('videoState', { id: id! }, [id!]);
  }
  const name = fields.file_name as string;
  if (name.length > 100) fail(path, 'a file name of more than 100 characters');
  const image = path === '/file/image/ad/upload/';
  const url = fields[image ? 'image_url' : 'video_url'] as string;
  if (!/^https:\/\/[^/\s]+\/\S*$/.test(url)) fail(path, 'no https link');
  // A fixed video gets another id, which the wire cannot read.
  if (fields.flaw_detect === true || fields.auto_fix_enabled === true) {
    fail(path, 'TikTok would answer with a task to fix the video');
  }
  if (!image) return heard('uploadVideo', { name, url });
  return heard('uploadImage', { name, mime: null, bytes: null, url, uploadUrl: null });
}

/** An answer of TikTok with a code of its own. */
function refusal(code: number, message: string, world: SpeakerWorld): WireResponse {
  const requestId = world.now().replace(/\D/g, '').padEnd(32, '0').slice(0, 32);
  const body = { code, message, request_id: requestId, data: {} };
  return {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: new TextEncoder().encode(JSON.stringify(body)),
  };
}

export function mediaPart(traits: Traits = {}): SpeakerPart {
  /** How often the state of each video was asked. */
  const asked = new Map<string, number>();
  const uploaded = (heard: Heard, world: SpeakerWorld): WireResponse | null => {
    const { name } = heard.input as { name: string };
    if (!traits.nameTaken?.includes(name)) return null;
    return refusal(40911, "The material's name has a duplicate.", world);
  };
  return {
    operations: ['uploadImage', 'uploadVideo', 'videoState'],
    paths,
    hears,
    says: {
      uploadImage: (heard, value, world) => {
        const { id } = value as { id: string };
        const { name } = heard.input as { name: string };
        return uploaded(heard, world) ?? { data: { image_id: id, file_name: name } };
      },
      uploadVideo: (heard, value, world) => {
        const { id } = value as { id: string };
        const { name } = heard.input as { name: string };
        return uploaded(heard, world) ?? { data: [{ video_id: id, file_name: name }] };
      },
      videoState: (heard, value) => {
        const { id } = heard.input as { id: string };
        const times = (asked.get(id) ?? 0) + 1;
        asked.set(id, times);
        let { state } = value as { state: string };
        if (times <= (traits.videoRuns ?? 0)) state = 'running';
        else if (traits.videoFails) state = 'failed';
        // A video that is still worked on is not listed yet.
        const list = state === 'running' ? [] : [{ video_id: id, displayable: state === 'ready' }];
        return { data: { list } };
      },
    },
    unheard: { uploadImage: { mime: 'TikTok reads the type from the file it fetches' } },
  };
}
