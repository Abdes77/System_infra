// The TikTok identities an ad can be shown under, and the text that names one (Q41.909).
import { at, idAt, textAt } from './answer.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkPage, readRows } from './paging.ts';
import { checkId, refuse } from './refuse.ts';
import { get } from './request.ts';
import type { Page, Paged, WireContext, WireError, WireIdentity } from './wire.ts';

export type Identity =
  | { type: 'TT_USER' | 'CUSTOMIZED_USER'; id: string }
  | { type: 'BC_AUTH_TT'; id: string; bcId: string };

/** TikTok only says "string"; `:` separates the parts of our text. */
const IDENTITY_ID = /^[^\s:]+$/;

/** `<type>:<id>`, for `BC_AUTH_TT` `<type>:<id>:<bc id>`: an ad needs all of it, in one field. */
export function identityText(identity: Identity): string {
  const { type, id } = identity;
  if (!IDENTITY_ID.test(id)) refuse('identity_shape', 'identityId');
  if (type !== 'BC_AUTH_TT') return `${type}:${id}`;
  if (!/^\d+$/.test(identity.bcId)) refuse('identity_shape', 'identityId');
  return `${type}:${id}:${identity.bcId}`;
}

/** Reads a text of `identityText`, as it stands in `ctx.identityId`; refuses every other. */
export function readIdentity(text: string): Identity {
  if (typeof text !== 'string') refuse('identity_shape', 'identityId');
  const [type, id = '', bcId = '', ...more] = text.split(':');
  let identity: Identity;
  if (type === 'BC_AUTH_TT') identity = { type, id, bcId };
  else if (type === 'TT_USER' || type === 'CUSTOMIZED_USER') identity = { type, id };
  else return refuse('identity_shape', 'identityId');
  // Written again it differs when there was a part too many.
  if (more.length > 0 || identityText(identity) !== text) refuse('identity_shape', 'identityId');
  return identity;
}

const PAGE_SIZE = 100;
/** One stage per type: TikTok counts its pages right only when a type is asked for. */
const STAGES = { user: ['whole'], center: ['whole'], custom: ['whole'] } as const;
type Stage = keyof typeof STAGES;
const TYPES = { user: 'TT_USER', center: 'BC_AUTH_TT', custom: 'CUSTOMIZED_USER' } as const;

/** `BC_AUTH_TT` can be asked for only with a Business Center. */
const stagesOf = ({ managerId }: WireContext): Stage[] =>
  managerId === null ? ['user', 'custom'] : ['user', 'center', 'custom'];

function placeOf(ctx: WireContext, cursor: string | null): { stage: Stage; page: number } {
  if (cursor === null) return { stage: 'user', page: 1 };
  const { stage, values } = readCursor(cursor, STAGES);
  if (!stagesOf(ctx).includes(stage)) refuse('cursor', 'cursor');
  return { stage, page: checkPage(values[0]) };
}

/**
 * Whether an ad of ours can be shown under it. The status and `can_push_video` speak only of the
 * two linked types; for a custom one they say nothing.
 */
function canAdvertise(row: unknown, stage: Stage): boolean {
  if (at(row, 'is_gpppa') === true) return false;
  if (stage === 'custom') return true;
  const status = at(row, 'available_status') ?? 'AVAILABLE';
  return status === 'AVAILABLE' && at(row, 'can_push_video') !== false;
}

/**
 * One row of TikTok's list, asked for with the type of `stage`: its identity, null for a row that
 * is left out, or what it lacks.
 */
export function readIdentityRow(
  row: unknown,
  stage: Stage,
): { ok: true; item: WireIdentity | null } | { ok: false; error: WireError } {
  const type = textAt(row, 'identity_type');
  if (type === undefined) return { ok: false, error: missing('identity_type') };
  if (type !== TYPES[stage] || !canAdvertise(row, stage)) return { ok: true, item: null };
  const id = textAt(row, 'identity_id') ?? idAt(row, 'identity_id') ?? '';
  if (!IDENTITY_ID.test(id)) return { ok: false, error: missing('identity_id') };
  const name = textAt(row, 'display_name');
  if (name === undefined) return { ok: false, error: missing('display_name') };
  let identity: Identity;
  if (type === 'BC_AUTH_TT') {
    // Asked with one Business Center, TikTok may name others too, so ours is no stand-in.
    const bcId = idAt(row, 'identity_authorized_bc_id');
    if (bcId === undefined) return { ok: false, error: missing('identity_authorized_bc_id') };
    identity = { type, id, bcId };
  } else identity = { type: TYPES[stage] as 'TT_USER' | 'CUSTOMIZED_USER', id };
  return { ok: true, item: { id: identityText(identity), name, kind: 'identity' } };
}

export const listIdentities = operation<Page, Paged<WireIdentity>>({
  effect: 'read',
  build(ctx, { cursor }) {
    const { stage, page } = placeOf(ctx, cursor);
    const { accountId, managerId } = ctx;
    return get('/identity/get/', {
      advertiser_id: checkId(accountId, 'accountId'),
      identity_type: TYPES[stage],
      identity_authorized_bc_id:
        stage === 'center' ? checkId(managerId as string, 'managerId') : undefined,
      page,
      page_size: PAGE_SIZE,
    });
  },
  parse(ctx, { cursor }, response) {
    const { stage, page } = placeOf(ctx, cursor);
    const read = readRows(response, 'identity_list', page, PAGE_SIZE);
    if (!read.ok) return read;
    const items: WireIdentity[] = [];
    for (const row of read.rows) {
      const one = readIdentityRow(row, stage);
      if (!one.ok) return one;
      if (one.item !== null) items.push(one.item);
    }
    const following = stagesOf(ctx)[stagesOf(ctx).indexOf(stage) + 1];
    let nextCursor: string | null = null;
    if (read.nextPage !== null) nextCursor = cursorOf(stage, read.nextPage);
    else if (following !== undefined) nextCursor = cursorOf(following, 1);
    return { ok: true, value: { items, nextCursor } };
  },
});
