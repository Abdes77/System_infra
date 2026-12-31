// Instagram (a container, asked for its state, then made public) and Facebook (photos nobody sees, then the
// post; and a Reel in three phases). Both take files by our signed address.
import type { LookAnswer, Prepared, SendPlan, WireResponse } from '../../src/wire.ts';
import {
  accountIn,
  at,
  failed,
  first,
  get,
  inHours,
  keep,
  plainError,
  read,
  type Sample,
  send,
  unclear,
  value,
  word,
} from './frame.ts';

const G = 'https://graph.facebook.com/v27.0';
const errorOf = (r: WireResponse) =>
  plainError(r, (body) => (at(body, 'error', 'code') === undefined ? null : 'not_taken'));
const idOf = (r: WireResponse) => word(at(read(r), 'id'));

/** The first picture of a row that has no container yet, or -1. */
const childOf = (t: SendPlan, done: Prepared) =>
  t.media.length > 1 ? t.media.findIndex((_, i) => done.values[`child.${i}`] === undefined) : -1;

export const instagram: Sample = {
  network: 'instagram',
  hosts: ['graph.facebook.com'],
  uploadHosts: [],
  errorOf,
  accountOf: (r) => accountIn(r, /^\/v27\.0\/([0-9]+)\/(?:media|media_publish)$/),
  prepare(t, done) {
    const me = t.account.externalId;
    const child = childOf(t, done);
    if (child >= 0) {
      const m = t.media[child];
      return send(`${G}/${me}/media`, {
        image_url: m?.url,
        alt_text: m?.alt,
        is_carousel_item: true,
      });
    }
    if (done.draftId === null) {
      const row = t.media.map((_, i) => done.values[`child.${i}`]);
      const m = first(t);
      const what =
        t.media.length > 1
          ? { media_type: 'CAROUSEL', children: row }
          : m.kind === 'video'
            ? { media_type: 'REELS', video_url: m.url }
            : { image_url: m.url, alt_text: m.alt };
      const ai = t.media.some((one) => one.ai);
      return send(`${G}/${me}/media`, { ...what, caption: t.text, is_ai_generated: ai });
    }
    if (done.values.ready === undefined) return get(`${G}/${done.draftId}?fields=status_code`, me);
    return null;
  },
  readPrepare(r, t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const child = childOf(t, done);
    if (child >= 0 || done.draftId === null) {
      const id = idOf(r);
      if (id === null) return unclear;
      if (child >= 0) return keep(done, { values: { [`child.${child}`]: id } });
      return keep(done, { draftId: id, keptUntil: inHours(t.now, 24) });
    }
    switch (at(read(r), 'status_code')) {
      case 'FINISHED':
        return keep(done, { values: { ready: '1' } });
      case 'IN_PROGRESS':
        return value({ kind: 'wait', ms: 60_000, most: 5 });
      case 'ERROR':
        return failed('refused', 'media');
      case 'EXPIRED':
        return failed('not_found', 'draft_gone');
      default:
        return unclear;
    }
  },
  publish: (t, done) =>
    send(`${G}/${t.account.externalId}/media_publish`, { creation_id: done.draftId }),
  readPublish(r) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const id = idOf(r);
    return id === null ? unclear : value({ state: 'published', externalId: id, url: null });
  },
  look: (t, done, step) =>
    step === null
      ? get(`${G}/${done.draftId}?fields=status_code`, t.account.externalId)
      : get(`${G}/${t.account.externalId}/media?fields=id,caption,permalink,timestamp`),
  readLook(r, _t, _done, step) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    if (step === null) {
      const states: Record<string, LookAnswer> = {
        // The container never names the post: that stands in the list of the newest media.
        PUBLISHED: { state: 'more', step: 'media', isPublic: true },
        FINISHED: { state: 'not_public' },
        IN_PROGRESS: { state: 'not_yet' },
        EXPIRED: { state: 'draft_gone' },
        ERROR: { state: 'refused', code: 'media' },
      };
      const said = word(at(read(r), 'status_code'));
      return said !== null && Object.hasOwn(states, said)
        ? value(states[said] as LookAnswer)
        : unclear;
    }
    const list = at(read(r), 'data');
    if (!Array.isArray(list)) return unclear;
    const posts = list.flatMap((one) => {
      const externalId = word(at(one, 'id'));
      if (externalId === null) return [];
      const text = word(at(one, 'caption'));
      const url = word(at(one, 'permalink'));
      const when = word(at(one, 'timestamp'));
      return [
        { externalId, state: 'public' as const, url, text, link: null, at: when, ours: null },
      ];
    });
    return value({ state: 'candidates', posts, next: null });
  },
};

const isReel = (t: SendPlan) => t.media[0]?.kind === 'video';
const photoOf = (t: SendPlan, done: Prepared) =>
  t.media.findIndex((_, i) => done.values[`photo.${i}`] === undefined);

export const facebook: Sample = {
  network: 'facebook',
  hosts: ['graph.facebook.com'],
  uploadHosts: ['rupload.facebook.com'],
  errorOf,
  accountOf: (r) => accountIn(r, /^\/v27\.0\/([0-9]+)(?:_[0-9]+$|\/(?:photos|feed|video_reels)$)/),
  prepare(t, done) {
    const me = t.account.externalId;
    if (!isReel(t)) {
      const i = photoOf(t, done);
      const m = t.media[i];
      return m === undefined
        ? null
        : send(`${G}/${me}/photos`, { url: m.url, published: false, alt_text_custom: m.alt });
    }
    if (done.draftId === null) return send(`${G}/${me}/video_reels`, { upload_phase: 'start' });
    if (done.values.sent !== undefined) return null;
    // The network fetches the file: no bytes, our signed address in a header, theirs in `url`.
    const {
      bodyOf: _none,
      maxRequestBytes: _no,
      ...r
    } = {
      ...send(done.addresses.reel ?? '', {}),
      headers: {
        authorization: 'OAuth {{secret:oauthAccessToken}}',
        file_url: first(t).url ?? '',
      },
      uploadOf: 'reel',
    };
    return r;
  },
  readPrepare(r, t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    if (!isReel(t)) {
      const id = idOf(r);
      const photo = { values: { [`photo.${photoOf(t, done)}`]: id ?? '' } };
      // Kept for 24 hours from the first one on.
      return id === null
        ? unclear
        : keep(done, { ...photo, keptUntil: done.keptUntil ?? inHours(t.now, 24) });
    }
    if (done.draftId === null) {
      const id = word(at(read(r), 'video_id'));
      const address = word(at(read(r), 'upload_url'));
      return id === null || address === null
        ? unclear
        : keep(done, { draftId: id, addresses: { reel: address } });
    }
    return at(read(r), 'success') === true ? keep(done, { values: { sent: '1' } }) : unclear;
  },
  publish(t, done) {
    const me = t.account.externalId;
    if (isReel(t)) {
      return send(`${G}/${me}/video_reels`, {
        upload_phase: 'finish',
        video_id: done.draftId,
        video_state: 'PUBLISHED',
        description: t.text,
        is_ai_generated: first(t).ai,
      });
    }
    const attached = t.media.map((_, i) => ({ media_fbid: done.values[`photo.${i}`] }));
    return send(`${G}/${me}/feed`, {
      message: t.text,
      ...(t.link === null ? {} : { link: t.link.url }),
      ...(attached.length === 0 ? {} : { attached_media: attached }),
    });
  },
  readPublish(r, t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    if (isReel(t)) {
      if (at(read(r), 'success') !== true) return unclear;
      return value({ state: 'accepted', externalId: done.draftId });
    }
    const id = idOf(r);
    if (id === null) return unclear;
    return value({ state: 'published', externalId: id, url: `https://www.facebook.com/${id}` });
  },
  look: (t, done, step) =>
    isReel(t)
      ? get(`${G}/${done.draftId}?fields=status`, t.account.externalId)
      : get(
          `${G}/${t.account.externalId}/feed?fields=id,message,created_time,application${step === null ? '' : `&after=${encodeURIComponent(step)}`}`,
        ),
  readLook(r, t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const body = read(r);
    if (isReel(t)) {
      const url = `https://www.facebook.com/reel/${done.draftId}`;
      const states: Record<string, LookAnswer> = {
        complete: { state: 'published', externalId: done.draftId, url },
        in_progress: { state: 'not_yet' },
        not_started: { state: 'not_public' },
        error: { state: 'refused', code: 'media' },
      };
      const said = word(at(body, 'status', 'publishing_phase', 'status'));
      return said !== null && Object.hasOwn(states, said)
        ? value(states[said] as LookAnswer)
        : unclear;
    }
    const list = at(body, 'data');
    if (!Array.isArray(list)) return unclear;
    const posts = list.flatMap((one) => {
      const externalId = word(at(one, 'id'));
      if (externalId === null) return [];
      const text = word(at(one, 'message'));
      return [
        {
          externalId,
          state: 'public' as const,
          url: `https://www.facebook.com/${externalId}`,
          text,
          link: /https:\/\/\S+/.exec(text ?? '')?.[0] ?? null,
          at: word(at(one, 'created_time')),
          ours: t.appId === null ? null : at(one, 'application', 'id') === t.appId,
        },
      ];
    });
    // `paging.next` is a whole address with the token in it: only its cursor is taken.
    const more = at(body, 'paging', 'next') !== undefined;
    const next = more ? word(at(body, 'paging', 'cursors', 'after')) : null;
    return value({ state: 'candidates', posts, next });
  },
};
