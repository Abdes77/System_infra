// `screens.share` and `screens.shared*` (docs/design/part-46.md 4.6, track TAS5).
// The request path has already checked the feature `assistant.share` (else NOT_FOUND), but for
// `sharedRevoke`, which is there without it and in a read-only or shut workspace.
//
// `share` stores what `checkScreen` made of the screen for the caller, never the input: so nothing
// the sender may not see and nothing unpublished gets into a row. It acts for one member, so it
// reads `tenantContext`, which no API key has.
//
// `sharedGet` opens a link for any member: `openableShare` says whether it opens, `openShared` what
// of the screen this person gets. Whatever stands in the way is one NOT_FOUND.
//
// `sharedList` and `sharedRevoke` are a member's own shares. Every statement of the store names the
// caller as the owner, so another person's share, another tenant's and an unknown id are the same
// NOT_FOUND. What a share and its mails are called to the sender is `publicState`; the row's code,
// notes and mail ids are not answered.
import type { ScreenDoc } from '@erp/api-contract/screen';
import { type Json, ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { pdfRendererMode } from '../adapters/pdf.ts';
import { checkScreen } from '../assistant/screens.ts';
import { permissionsVersion } from '../context.ts';
import { shareTitle } from '../emails/screen-share-title.tsx';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import { listPeople } from '../notifications/people.ts';
import { exportAccess } from '../print/access.ts';
import { isPreviewRequest } from '../print/outputs.ts';
import { mayExport, mayExportTypes } from '../reports/may-export.ts';
import { shareAddresses } from '../share/addresses.ts';
import { openShared } from '../share/open.ts';
import { hasSomethingToSee } from '../share/plain-line.ts';
import { jsonbHolds, screenTypeIds } from '../share/screen-types.ts';
import {
  createShare,
  listShares,
  noteOpen,
  openableShare,
  publicState,
  revokeShare,
  type ShareFacts,
  type ShareKind,
} from '../share/store.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { catalogLang, refuse, zoneOf } from './print.ts';
import { mapped } from './records.ts';

// Every member with the feature has shares of their own.
registerShellEntries({
  key: 'shared',
  place: 'settings',
  labelKey: 'sharing:own.title',
  icon: 'share-2',
  opens: { route: '/settings/shared' },
  feature: 'assistant.share',
  order: 99,
});

/**
 * Every `VALIDATION` refusal of `screens.share`; `*` stands for a place in the list or the screen.
 * Each has a text (`records:share.error.<path>.<code>`). The other codes of `checkScreen` and
 * `shareAddresses` cannot come: the schema of the input refuses those first.
 */
export const SCREENS_SHARE_REFUSALS: readonly { path: string; code: string }[] = [
  { path: 'screen', code: 'share_preview' },
  { path: 'kind', code: 'invalid' },
  { path: 'emails', code: 'not_allowed' },
  { path: 'note', code: 'not_allowed' },
  { path: 'emails', code: 'required' },
  { path: 'emails.*', code: 'invalid' },
  { path: 'timeZone', code: 'invalid' },
  { path: 'kind', code: 'share_no_export' },
  { path: 'kind', code: 'share_unavailable' },
  { path: 'screen', code: 'too_large' },
  { path: 'screen.*', code: 'block' },
  { path: 'screen.*', code: 'slots' },
  { path: 'screen.*', code: 'settings' },
  { path: 'screen.*', code: 'filter' },
  { path: 'screen.*', code: 'field_type' },
  { path: 'screen.*', code: 'not_available' },
  { path: 'screen', code: 'shape' },
  { path: 'commandId', code: 'invalid_format' },
  { path: 'commandId', code: 'key_reused' },
  { path: 'screen', code: 'share_day' },
];

/** The addresses to mail to, none for `to: 'link'`; refuses members that do not go together. */
function addressesOf(input: {
  to: 'link' | 'email';
  kind: ShareKind;
  emails?: string[] | undefined;
  note?: string | undefined;
}): string[] {
  if (input.to === 'link') {
    const issues: { path: string; code: string }[] = [];
    // A copy is only ever mailed.
    if (input.kind === 'copy') issues.push({ path: 'kind', code: 'invalid' });
    for (const path of ['emails', 'note'] as const) {
      if (input[path] !== undefined) issues.push({ path, code: 'not_allowed' });
    }
    if (issues.length > 0) throw new ValidationError(issues);
    return [];
  }
  const checked = shareAddresses(input.emails ?? []);
  if ('issues' in checked) throw new ValidationError(checked.issues);
  return checked.addresses;
}

/** The screen as it is stored: checked for the caller, with ids made here and without its title. */
function storedScreen(t: TenantContext, input: ScreenDoc): ScreenDoc {
  const checked = checkScreen(t, input);
  if ('issues' in checked) {
    throw new ValidationError(
      checked.issues.map(({ path, code }) => ({ path: path ? `screen.${path}` : 'screen', code })),
    );
  }
  const screen = { ...checked.screen, title: '' };
  if (!jsonbHolds(screen)) throw refuse('screen', 'shape');
  return screen;
}

/** Control characters, those that turn the direction of text, and halves of a surrogate pair. */
const UNSEEN = /[\p{Cc}\p{Bidi_Control}\p{Cs}]/gu;

/** A typed text that shows something; else null. */
const seen = (text: string | undefined): string | null =>
  text !== undefined && hasSomethingToSee(text) ? text : null;

/** A typed text without what cannot be seen or stored; null when nothing is left to see. */
function typedText(text: string | undefined): string | null {
  return seen(text?.replace(UNSEEN, '').trim());
}

/** As `typedText`, line by line: the line breaks stay. */
function typedLines(text: string | undefined): string | null {
  const lines = text?.split(/\r\n?|\n/).map((line) => line.replace(UNSEEN, ''));
  return seen(lines?.join('\n').trim());
}

const sharedPath = (kind: ShareKind, id: string) => (kind === 'link' ? `/shared/${id}` : null);

const sharedScreen = (row: ShareFacts, now: Date) => ({
  id: row.id,
  kind: row.kind,
  title: shareTitle(row.title, row.lang),
  path: sharedPath(row.kind, row.id),
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  revokedAt: row.revokedAt,
  ...publicState(row, { now }),
});

/**
 * `noteOpen` for the caller, awaited. Refused because the workspace moves, the screen is not shown:
 * its audit row would be missing for good, and the caller comes again. Whoever has an opening of the
 * day needs no write and sees it. Any other failure is logged by its code and not thrown, because
 * the answer is made by then and right without the note.
 */
async function noteOpening(t: TenantContext, shareId: string): Promise<void> {
  try {
    await noteOpen(t.db, t.actor, shareId, t.user.id);
  } catch (error) {
    if (hostingRefusal(error) !== null) throw error;
    const { code, name } = error as { code?: unknown; name?: unknown };
    console.error('screens.share_open_not_noted', { shareId, error: code ?? name ?? 'unknown' });
  }
}

export const sharedScreens = {
  share: impl.screens.share.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const { kind, commandId } = input;
      if (t.actor.staffId) throw errors.FORBIDDEN();
      if (!t.features.includes('assistant.screens')) throw new NotFoundError('no screens');
      // What is kept comes only from the published configuration and rights.
      if (isPreviewRequest(t)) throw refuse('screen', 'share_preview');

      const addresses = addressesOf(input);
      const timeZone = zoneOf(input.timeZone);
      const lang = catalogLang(input.lang);

      if (kind === 'copy') {
        if (!mayExport(t)) throw refuse('kind', 'share_no_export');
        if (pdfRendererMode() === null) throw refuse('kind', 'share_unavailable');
      }
      const screen = storedScreen(t, input.screen);
      const typeIds = screenTypeIds(screen);
      // A copy of which the sender may export nothing; one of which they may export a part leaves
      // out the rest (`makeScreenCopy`). A link holds no record, so it asks for no right to export.
      if (kind === 'copy' && !(await mayExportTypes(exportAccess(t.db, t, t.actor), typeIds))) {
        throw refuse('kind', 'share_no_export');
      }

      const share = await createShare(t.db, t.actor, {
        kind,
        title: typedText(input.title),
        note: typedLines(input.note),
        screen: screen as unknown as Json,
        typeIds,
        permissionsVersion:
          kind === 'copy'
            ? permissionsVersion(t.config.heldRoleIds, t.configVersion, t.attributesHash)
            : null,
        lang,
        timeZone,
        addresses,
        commandId,
      });
      // A repeat is answered as the first call was, wherever the mails are by now.
      const state = share.state === 'ready' ? 'ready' : 'queued';
      return { id: share.id, path: sharedPath(share.kind, share.id), state };
    }),
  ),

  sharedGet: impl.screens.sharedGet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (!t.features.includes('assistant.screens')) throw new NotFoundError('no screens');
      const share = await openableShare(t.db, input.id);
      if (share === null) throw new NotFoundError('unknown share');
      const { ownerId } = share;
      const mine = ownerId === t.user.id;
      const { screen, removed } = await openShared(t, share.screen, mine);
      const [owner] = await listPeople(t.tenant.id, { ids: [ownerId] });
      // Under a preview too: else a holder of a builder's grant could open links without a trace. And
      // of a link taken back since the row was read: this answer stands, the next is refused.
      if (!mine) await noteOpening(t, share.id);
      return {
        title: shareTitle(share.title, share.lang),
        owner: { id: ownerId, name: owner?.name ?? '' },
        mine,
        screen,
        removed,
        expiresAt: share.expiresAt,
      };
    }),
  ),

  sharedList: impl.screens.sharedList.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // The list holds the addresses the member wrote to.
      if (t.actor.staffId) throw errors.FORBIDDEN();
      const { items, nextCursor } = await listShares(t.db, t.user.id, input ?? {});
      const now = new Date();
      return { items: items.map((row) => sharedScreen(row, now)), nextCursor };
    }),
  ),

  sharedRevoke: impl.screens.sharedRevoke.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      if (t.actor.staffId || isPreviewRequest(t)) throw errors.FORBIDDEN();
      const revoked = await revokeShare(t.db, t.actor, t.user.id, input.id);
      if (revoked === null) throw new NotFoundError('unknown share');
      return revoked;
    }),
  ),
};
