// The words for a refused call about the company's own websites (`sites`, `siteImages`,
// `siteDomains`, `siteVisitors`): `siteReason(error)` is the key of a text, never the server's code.
// A code another page had a text for before keeps that text; the others are `sites:reasons.*`.
// packages/server/test/sites/reasons.test.ts holds every code of those procedures against this list.
import { conflictReason, errorCode, issuesOf } from '@erp/ui/problem';

/** For whatever has no text of its own, also when no answer came. */
const GENERIC = 'sites:reasons.generic';
/** For what is wrong inside a document that was to be saved: its problems name the places. */
const CONTENT = 'sites:reasons.content';

/** By code, or by `path:code` where a code means something else at each input. */
const TEXTS: ReadonlyMap<string, string> = new Map([
  ['site_changed', 'sites:reasons.site_changed'],
  ['site_other_content', 'sites:reasons.site_other_content'],
  ['site_stopped', 'sites:reasons.site_stopped'],
  ['site_waits_for_staff', 'sites:reasons.site_waits_for_staff'],
  ['site_check_missing', 'sites:reasons.site_check_missing'],
  ['site_version_live', 'sites:reasons.site_version_live'],
  ['site_no_previous', 'sites:reasons.site_no_previous'],
  ['site_no_version', 'sites:reasons.site_no_version'],
  ['site_limit', 'sites:reasons.site_limit'],
  ['site_image_gone', 'sites:reasons.site_image_gone'],
  ['rate_limited', 'common:websites.rate_limited'],
  ['look_unfinished', 'common:websites.look_unfinished'],
  ['files_not_configured', 'inbox:files.notConfigured'],
  ['hostname_taken', 'shell:domain.errors.taken'],
  ['hostname_proof', 'shell:domain.errors.proof'],
  ['hostname:invalid', 'shell:domain.errors.invalid'],
  ['hostname:reserved', 'shell:domain.errors.reserved'],
  ['hostname:too_many', 'sites:reasons.too_many_domains'],
  ['versionId:too_many', 'sites:reasons.too_many_links'],
  ['name:required', 'sites:reasons.text.required'],
  ['name:too_long', 'sites:reasons.text.too_long'],
  ['name:invalid_format', 'sites:reasons.text.invalid_format'],
  ['text:required', 'sites:reasons.text.required'],
  ['text:too_long', 'sites:reasons.text.too_long'],
  ['text:invalid_format', 'sites:reasons.text.invalid_format'],
  ['to:in_future', 'sites:reasons.days.in_future'],
  ['to:invalid_range', 'sites:reasons.days.invalid_range'],
  ['to:too_long', 'sites:reasons.days.too_long'],
  ['picture_empty', 'sites:reasons.picture.empty'],
  ['picture_bytes', 'sites:reasons.picture.bytes'],
  ['picture_kind', 'sites:reasons.picture.kind'],
  ['picture_animated', 'sites:reasons.picture.animated'],
  ['picture_sides', 'sites:reasons.picture.sides'],
  ['picture_pixels', 'sites:reasons.picture.sides'],
  ['picture_memory', 'sites:reasons.picture.sides'],
  ['picture_broken', 'sites:reasons.picture.broken'],
  ['picture_time', 'sites:reasons.picture.time'],
  ['picture_busy', 'sites:reasons.picture.busy'],
  ['picture_unavailable', 'sites:reasons.picture.unavailable'],
  ['storage.bytes', 'limits:quota.storage.bytes'],
]);

/** What a refusal is about: the reason of a conflict, a limit that is used up, or the issues. */
function refusalsOf(error: unknown): { path: string; code: string }[] {
  const reason = conflictReason(error);
  if (reason !== undefined) return [{ path: '', code: reason }];
  if (errorCode(error) === 'QUOTA_EXCEEDED') {
    const { data } = error as { data?: { key?: unknown } | null };
    return [{ path: '', code: String(data?.key) }];
  }
  return issuesOf(error);
}

/** The key of the text for a refused call: that of the first refusal that has one. */
export function siteReason(error: unknown): string {
  const refused = refusalsOf(error);
  for (const { path, code } of refused) {
    const key = TEXTS.get(`${path}:${code}`) ?? TEXTS.get(code);
    if (key !== undefined) return key;
  }
  return refused.some(({ path }) => /^doc(\.|$)/.test(path)) ? CONTENT : GENERIC;
}
