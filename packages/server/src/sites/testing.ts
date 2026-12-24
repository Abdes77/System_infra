// For tests only, imported by its path: no product file loads it (test/workflows/integrate.test.ts).
// `fakeVisitors()` stands in for the visitor's row of TWS3, so that every track that writes down a
// visitor can prove what happens when consent is taken back.
import { commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { refusalApplies } from '../domain.ts';
import { registerSites } from './register.ts';
import {
  consentTakenBack,
  cutLanding,
  setVisitorNow,
  setVisitorReader,
  visitorSeams,
} from './visitor.ts';

/** The header the stand-in reads a request's visitor from; the real reader takes a cookie. */
export const FAKE_VISITOR_HEADER = 'x-fake-visitor';

/**
 * Sets a reader and a check of visitors kept in memory. The lock is a real one, on the row of the
 * visitor's site: `visitorNow` takes it for share, `takeBack` for update, as TWS3 does on the
 * visitor's row. `add` makes a visitor who said yes to everything. `takeBack` is the withdrawal in
 * one change with the whole list of `onConsentBack`; when it fails the visitor is as before.
 * `restore` puts back what was set. Throws in production.
 */
export function fakeVisitors(): {
  add(siteId: string, visitorId: string): Promise<void>;
  takeBack(db: TenantDb, who: { siteId: string; visitorId: string; all: boolean }): Promise<void>;
  restore(): void;
} {
  if (refusalApplies()) throw new Error('fakeVisitors: not in production');
  // First the lines and readers of the product: registered later, they would replace this.
  registerSites();
  const before = visitorSeams();
  const visitors = new Map<string, { marketing: boolean }>();
  const nameOf = (siteId: string, visitorId: string): string =>
    `${siteId}/${visitorId}`.toLowerCase();
  const lockSite = (tx: TenantWriteTx, siteId: string, how: 'share' | 'update') =>
    tx.query(`select 1 from tenant.sites where tenant_id = $1::uuid and id = $2::uuid for ${how}`, [
      tx.tenantId,
      siteId,
    ]);

  setVisitorReader(async (request, site) => {
    const id = request.headers.get(FAKE_VISITOR_HEADER);
    const visitor = id === null ? undefined : visitors.get(nameOf(site.siteId, id));
    return id === null || visitor === undefined
      ? null
      : { id, marketing: visitor.marketing, landingUrl: null };
  });
  setVisitorNow(async (tx, siteId, trace) => {
    const { visitorId } = trace;
    if (visitorId === null) return trace;
    // Read only once the lock is held: a withdrawal under way has then ended.
    const locked = await lockSite(tx, siteId, 'share');
    const visitor = locked.length > 0 ? visitors.get(nameOf(siteId, visitorId)) : undefined;
    if (visitor === undefined) return { visitorId: null, landingUrl: null, consent: 'denied' };
    if (visitor.marketing) return trace;
    return { visitorId, landingUrl: cutLanding(trace.landingUrl), consent: 'denied' };
  });

  return {
    async add(siteId, visitorId) {
      visitors.set(nameOf(siteId, visitorId), { marketing: true });
    },
    async takeBack(db, who) {
      const name = nameOf(who.siteId, who.visitorId);
      let undo = (): void => {};
      try {
        await commitChange(db, {
          actor: { userId: null, staffId: null, requestId: 'fake-visitors' },
          action: 'site.consent.back',
          object: { kind: 'site', id: who.siteId },
          authorize: async () => {},
          validate: async () => {},
          apply: async (tx) => {
            await lockSite(tx, who.siteId, 'update');
            const visitor = visitors.get(name);
            if (visitor !== undefined) {
              undo = () => visitors.set(name, visitor);
              if (who.all) visitors.delete(name);
              else visitors.set(name, { marketing: false });
            }
            try {
              await consentTakenBack(tx, who);
            } catch (error) {
              undo(); // while the lock is still held
              throw error;
            }
          },
          audit: () => ({ all: who.all }),
          events: () => [{ topic: 'site.consent.back', payload: { siteId: who.siteId } }],
        });
      } catch (error) {
        undo();
        throw error;
      }
    },
    restore() {
      setVisitorReader(before.read);
      setVisitorNow(before.now);
    },
  };
}
