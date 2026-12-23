// `screens.shared*`: a member's own shared screens (docs/design/part-46.md 4.6, step TAS5S05). The
// request path has already checked the feature `assistant.share` (else NOT_FOUND). Every statement
// of the store names the caller as the owner, so another person's share, another tenant's and an
// unknown id are the same NOT_FOUND. What a share and its mails are called to the sender is
// `publicState`; the row's code, notes and mail ids are not answered.
import { NotFoundError } from '@erp/records';
import { shareTitle } from '../emails/screen-share-title.tsx';
import { tenantContext } from '../middleware/context.ts';
import { isPreviewRequest } from '../print/outputs.ts';
import { listShares, publicState, revokeShare, type ShareRow } from '../share/store.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

const sharedScreen = (row: ShareRow, now: Date) => ({
  id: row.id,
  kind: row.kind,
  title: shareTitle(row.title, row.lang),
  path: row.kind === 'link' ? `/shared/${row.id}` : null,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  revokedAt: row.revokedAt,
  ...publicState(row, { now }),
});

export const sharedScreens = {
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
