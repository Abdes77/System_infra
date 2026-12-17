// Inbound media of Meta's channels: only what the platform lacks (autobuild/SPEC.md QINB.22).
// Ported from the owner's repository (`packages/channels/meta/src/media.ts` and the
// `cleanMimeType` of its `graph.ts`; see THIRD_PARTY.md): the plain media type, the check of the
// size Meta declares against the platform's attachment limit, and the `MediaInfo` answer of
// `GET /{media-id}`. The download, its host check and redirects are the connector's fixed hosts
// and the outgoing-call gate (TINB2S03); outbound media (upload) is out of scope.
import { z } from 'zod';
import { MAX_ATTACHMENT_BYTES } from '../../adapters/object-store.ts';
import { normalizeContentType } from '../../files/detect.ts';

export { MAX_ATTACHMENT_BYTES };

/** The type every malformed or missing media type becomes. */
export const UNKNOWN_MEDIA_TYPE = 'application/octet-stream';

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

/**
 * A media type as `type/subtype`, lower case, without parameters; anything else (empty,
 * malformed, a header full of junk) becomes `application/octet-stream`. The type is stored with
 * the file and decides how it is served later.
 */
export function cleanMimeType(raw: string | null | undefined): string {
  const value = normalizeContentType(raw ?? '');
  return MEDIA_TYPE.test(value) ? value : UNKNOWN_MEDIA_TYPE;
}

/** The answer of `GET /{media-id}`: a URL valid for five minutes and what Meta recorded. */
export const MediaInfo = z.object({
  url: z.string().min(1),
  mime_type: z.string().optional(),
  file_size: z.union([z.number(), z.string()]).optional(),
  sha256: z.string().optional(),
  id: z.string().optional(),
});
export type MediaInfo = z.infer<typeof MediaInfo>;

/** The size Meta declared, in bytes; null when it declared none or nothing readable. */
export function declaredBytes(info: Pick<MediaInfo, 'file_size'>): number | null {
  const raw = info.file_size;
  if (raw === undefined) return null;
  if (typeof raw === 'string' && !/^\d{1,15}$/.test(raw.trim())) return null;
  const value = Number(typeof raw === 'string' ? raw.trim() : raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export type DeclaredSizeCheck =
  | { readonly ok: true; readonly bytes: number | null }
  | {
      readonly ok: false;
      readonly code: 'inbox_media_too_large';
      readonly bytes: number;
    };

/**
 * Refuses media whose declared size is over the limit (`MAX_ATTACHMENT_BYTES`, 25 MiB) before
 * anything is downloaded; the download itself is bounded by the gate as well.
 */
export function checkDeclaredSize(
  info: Pick<MediaInfo, 'file_size'>,
  maxBytes: number = MAX_ATTACHMENT_BYTES,
): DeclaredSizeCheck {
  const bytes = declaredBytes(info);
  if (bytes !== null && bytes > maxBytes)
    return { ok: false, code: 'inbox_media_too_large', bytes };
  return { ok: true, bytes };
}

/**
 * The type of a downloaded file: the one Meta recorded for the media is more reliable than the
 * CDN's header, which counts only when Meta recorded none.
 */
export function mediaTypeOf(
  recorded: string | null | undefined,
  served: string | null | undefined,
): string {
  const fromInfo = cleanMimeType(recorded);
  return fromInfo !== UNKNOWN_MEDIA_TYPE ? fromInfo : cleanMimeType(served);
}
