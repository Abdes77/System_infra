// `siteVisitors`: how a website is used, and forgetting a person's visits (track TWS3, step S12;
// autobuild/SPEC.md Q45.312, Q45.316). The request path has checked the feature `sites.tracking` and
// the grant `customize` before a handler runs. What the figures tell, and of which days, is decided in
// `../sites/visits/figures.ts`; who is forgotten in `../sites/consent/forget.ts`.
//
// `forget` reads the record with the caller's own store before anything else of it is asked: one that
// is not there and one the caller may not read are the same `NOT_FOUND`.
import { commitChange, ForbiddenError, ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { forgetVisitorsOf } from '../sites/consent/forget.ts';
import { readSite } from '../sites/store.ts';
import { dayOf } from '../sites/visits/days.ts';
import { siteFigures } from '../sites/visits/figures.ts';
import { impl } from './base.ts';
import { onlyThePerson, siteAnswer } from './sites.ts';

registerShellEntries({
  key: 'website-visitors',
  place: 'menu',
  group: 'admin',
  labelKey: 'sites:visitors.menu',
  icon: 'globe',
  opens: { route: '/websites/visitors' },
  feature: 'sites.tracking',
  // The page lists the websites, which `sites.tracking` alone does not.
  needs: 'sites.core',
  right: 'customize',
  order: 60,
});

/** The most days one question is about. */
const DAYS_MOST = 366;
const DAY_MS = 86_400_000;

function assertSpan({ from, to }: { from: string; to: string }, now: Date): void {
  const refuse = (code: string) => {
    throw new ValidationError([{ path: 'to', code }]);
  };
  if (to > dayOf(now.getTime())) refuse('in_future');
  if (to < from) refuse('invalid_range');
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS >= DAYS_MOST) refuse('too_long');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The ids of a record the caller may read, in lower case; anything else is not there. */
async function readableRecord(
  t: TenantContext,
  input: { typeId: string; recordId: string },
): Promise<{ typeId: string; recordId: string }> {
  if (!UUID.test(input.typeId) || !UUID.test(input.recordId)) throw new NotFoundError();
  const [typeId, recordId] = [input.typeId.toLowerCase(), input.recordId.toLowerCase()];
  const row = await t.store.get(typeId, recordId).catch((error: unknown) => {
    // A type the caller may read nothing of.
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!row) throw new NotFoundError();
  return { typeId, recordId };
}

export const siteVisitors = {
  figures: impl.siteVisitors.figures.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const now = new Date();
      assertSpan(input, now);
      await readSite(t.db, input.siteId);
      return siteFigures(t.db, input, now);
    }),
  ),

  forget: impl.siteVisitors.forget.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      onlyThePerson(t);
      const { typeId, recordId } = await readableRecord(t, input);
      const visitors = await commitChange(t.db, {
        actor: t.actor,
        action: 'site.visitors.forget',
        object: { kind: 'record', id: recordId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => forgetVisitorsOf(tx, typeId, recordId),
        audit: (forgotten) => ({ typeId, visitors: forgotten }),
        events: () => [{ topic: 'site.visitors.forgotten', payload: { typeId, id: recordId } }],
      });
      return { visitors };
    }),
  ),
};
