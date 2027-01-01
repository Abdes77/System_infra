// `sites.entries`: what strangers sent to a tenant's website (track TWS8, step S04). The request path has
// checked the feature `sites.forms`, and for all but `forRecord` the grant `customize`, before a handler
// runs. What the caller may see of an entry is decided in `../sites/entries/read.ts` by the caller's
// own record store, and what may be done with one in `../sites/entries/decide.ts`.
//
// A support session may accept and discard: both only begin or end work of ours, and the audit names
// the staff member.
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { acceptEntry, discardEntry, EntryKeptError } from '../sites/entries/decide.ts';
import { type EntryReader, entriesOfRecord, getEntry, listEntries } from '../sites/entries/read.ts';
import { readSite } from '../sites/store.ts';
import { impl } from './base.ts';
import { siteAnswer } from './sites.ts';

const readerOf = ({ db, store, schema, policy }: TenantContext): EntryReader => ({
  db,
  store,
  schema,
  policy,
});

export const siteEntries = {
  list: impl.sites.entries.list.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      // A site of another tenant is not there, and is not a site without entries.
      if (input.siteId !== undefined) await readSite(t.db, input.siteId);
      return listEntries(readerOf(t), input);
    }),
  ),

  get: impl.sites.entries.get.handler(({ context, input, errors }) =>
    siteAnswer(errors, () => getEntry(readerOf(tenantContext(context)), input.entryId)),
  ),

  forRecord: impl.sites.entries.forRecord.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => ({
      entries: await entriesOfRecord(
        readerOf(tenantContext(context)),
        input.typeId,
        input.recordId,
      ),
    })),
  ),

  accept: impl.sites.entries.accept.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      return { queued: await acceptEntry(t.db, t.actor, input.entryId) };
    }),
  ),

  discard: impl.sites.entries.discard.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      try {
        await discardEntry(t.db, t.actor, input.entryId);
      } catch (error) {
        if (error instanceof EntryKeptError) {
          throw errors.CONFLICT({ data: { reason: error.code } });
        }
        throw error;
      }
      return { ok: true as const };
    }),
  ),
};
