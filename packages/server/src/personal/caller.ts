// Who may use which part of the personal layer (docs/design/part-47.md sections 6, 8 and 9): the
// rules behind `personalCaller` and `personalReader` of makers.ts, which alone make a
// `PersonalUser` of what is answered here. The user is always the one of the session; nothing of a
// request's input is read. `allowedParts` is the one judgement of what is switched on. A refusal
// is a plain error of the contract: no reason, no part, no id. What cannot be read is not allowed.
import { ERRORS, type ErrorCode } from '@erp/api-contract';
import { ORPCError } from '@orpc/server';
import { PREVIEW_HEADER, previewOptions } from '../context.ts';
import { type RequestContext, type TenantContext, tenantContext } from '../middleware/context.ts';
import { moduleSettingsFor } from '../settings-module/resolver.ts';
import {
  PERSONAL_FIELDS,
  PERSONAL_LAYOUT,
  PERSONAL_MODULE,
  PERSONAL_OFF_FOR,
  PERSONAL_PAGES,
  PERSONAL_SHARE,
  type PersonalShareMode,
} from './settings.ts';
import { personalSwitch } from './switch.ts';

/** The four parts of the personal layer; each has a feature key, a setting and a stop. */
export type PersonalCallPart = 'layout' | 'fields' | 'pages' | 'share';
/** Whether a procedure only answers, or changes something. */
export type PersonalCallKind = 'read' | 'change';

/** What a member may use: the member `can` of `config.resolved`. */
export interface AllowedParts {
  readonly layout: boolean;
  readonly fields: boolean;
  readonly pages: boolean;
  readonly share: PersonalShareMode;
}

const NOTHING: AllowedParts = Object.freeze({
  layout: false,
  fields: false,
  pages: false,
  share: 'off',
});

/** The parts of a member's context the judgement needs. */
type PartsContext = Pick<TenantContext, 'user' | 'features' | 'db' | 'runtime'>;

/**
 * What the member of `ctx` may use: a part is on when its feature key, the stop for all, the
 * tenant's setting and the list `off_for` all let it. With none of the four keys on nothing is
 * read. A read of the settings that fails is thrown, never taken for "allowed"; the switch is all
 * off when it cannot be read.
 */
export async function allowedParts(ctx: PartsContext): Promise<AllowedParts> {
  const has = {
    layout: ctx.features.includes('personal.layout'),
    fields: ctx.features.includes('personal.fields'),
    pages: ctx.features.includes('personal.pages'),
    share: ctx.features.includes('personal.share'),
  };
  if (!has.layout && !has.fields && !has.pages && !has.share) return NOTHING;
  const [works, { settings }] = await Promise.all([
    personalSwitch(),
    moduleSettingsFor(ctx).resolve(PERSONAL_MODULE),
  ]);
  // The registry compares ids without regard to case but stores them as they were sent.
  const userId = ctx.user.id.toLowerCase();
  const offFor = settings[PERSONAL_OFF_FOR]?.value as readonly string[];
  if (offFor.some((id) => id.toLowerCase() === userId)) return NOTHING;
  const on = (part: 'layout' | 'fields' | 'pages', key: string): boolean =>
    has[part] && works[part] && settings[key]?.value === true;
  const share = settings[PERSONAL_SHARE]?.value as PersonalShareMode;
  return {
    layout: on('layout', PERSONAL_LAYOUT),
    fields: on('fields', PERSONAL_FIELDS),
    pages: on('pages', PERSONAL_PAGES),
    share: has.share && works.share ? share : 'off',
  };
}

/** The contract's plain error `code`, for a function that has no handler's `errors`. */
function refusal(code: Extract<ErrorCode, 'FORBIDDEN' | 'NOT_FOUND'>): Error {
  const { status, message } = ERRORS[code];
  return new ORPCError(code, { defined: true, status, message });
}

/**
 * The context as a member's, or null for whoever is none: no tenant, user or session, an API key,
 * or a visitor of the portal. A portal visitor is told by the kind of session (a `PortalContext`
 * names its `portalUser`): their configuration, policy and store are filled like a member's.
 * A member's context without the access parts (a procedure with `access: 'lazy'` before
 * `buildAccess`) is a mistake of the caller and throws: its `grants` are all false, so a preview
 * could not be told from an ordinary request.
 */
function memberContext(ctx: RequestContext): TenantContext | null {
  if (!ctx.tenant || !ctx.user || !ctx.session || !ctx.db || !ctx.runtime) return null;
  if (ctx.apiKey || 'portalUser' in ctx) return null;
  return tenantContext(ctx);
}

/** Any preview: read-only, live, or as roles (which needs one of the two). */
const isPreview = (ctx: TenantContext): boolean =>
  previewOptions(ctx.headers.get(PREVIEW_HEADER), ctx.features, ctx.grants) !== null;

/** Whether a staff member acts as the member. */
const isSupport = (ctx: TenantContext): boolean =>
  Boolean(ctx.session.supportStaffId) || Boolean(ctx.actor.staffId);

/**
 * The member who may do `kind` with `part` in this request, or a throw, in this order: not a
 * member or a preview (`FORBIDDEN`), a change in a support session (`FORBIDDEN`), a part that is
 * not on (`NOT_FOUND`).
 */
export async function callingMember(
  ctx: RequestContext,
  kind: PersonalCallKind,
  part: PersonalCallPart,
): Promise<TenantContext> {
  const member = memberContext(ctx);
  if (member === null || isPreview(member)) throw refusal('FORBIDDEN');
  if (kind !== 'read' && isSupport(member)) throw refusal('FORBIDDEN');
  const can = await allowedParts(member);
  const on = part === 'share' ? can.share !== 'off' : can[part] === true;
  if (!on) throw refusal('NOT_FOUND');
  return member;
}

/**
 * The member a request may ask about themselves and change themselves, whatever parts are on; null
 * for whoever is no member, for every preview and in a support session: a staff member is not asked
 * for somebody's name and answers nothing in their place.
 */
export function selfMember(ctx: RequestContext): TenantContext | null {
  const member = memberContext(ctx);
  return member === null || isPreview(member) || isSupport(member) ? null : member;
}

/**
 * The member whose layer the loader may read and what of it is on; null for whoever is no member,
 * for a preview and when nothing is on (also for a member in `off_for`). A failed read is thrown.
 */
export async function readingMember(
  ctx: RequestContext,
): Promise<{ member: TenantContext; can: AllowedParts } | null> {
  const member = memberContext(ctx);
  if (member === null || isPreview(member)) return null;
  const can = await allowedParts(member);
  if (!can.layout && !can.fields && !can.pages && can.share === 'off') return null;
  return { member, can };
}

/** Logs that `personalReader` could not judge: the tenant and the error's name, nothing else. */
export function logReaderFailed(ctx: RequestContext, error: unknown): void {
  console.error('personal.reader_failed', {
    tenantId: ctx.tenant?.id ?? null,
    error: error instanceof Error ? error.name : 'unknown',
  });
}
