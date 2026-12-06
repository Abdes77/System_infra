// @erp/server-admin/testing: the staff API without a network and without sign-in. A test gives
// the staff session the app should see; nothing outside tests imports this file.
import { type AdminDeps, createAdminApp } from './app.ts';
import type { StaffSession } from './gate.ts';

export const ADMIN_TEST_HOST = 'admin.erp.test';

export interface AdminTestOptions extends Omit<AdminDeps, 'getStaffSession'> {
  /** The fake staff session every request carries; `null` for nobody signed in. */
  session: StaffSession | null;
}
export interface AdminCallResult {
  /** The HTTP status. */
  status: number;
  /** The procedure's output, or the error body when the status is not 2xx. */
  data: unknown;
}
export interface AdminTestApp {
  fetch(request: Request): Promise<Response>;
  /** Calls a procedure of the staff API by its dotted name, for example `staff.me`. */
  call(procedure: string, input?: unknown): Promise<AdminCallResult>;
  /** `GET https://admin.erp.test<path>`. */
  get(path: string): Promise<Response>;
}

export function adminTestApp({ session, ...deps }: AdminTestOptions): AdminTestApp {
  const app = createAdminApp({ ...deps, getStaffSession: () => session });
  const fetch = async (request: Request): Promise<Response> => app.fetch(request);
  return {
    fetch,
    async call(procedure, input) {
      const path = procedure.split('.').join('/');
      const res = await fetch(
        new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ json: input }),
        }),
      );
      const text = await res.text();
      const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
      return { status: res.status, data: body.json };
    },
    get: (path) => fetch(new Request(`https://${ADMIN_TEST_HOST}${path}`)),
  };
}
