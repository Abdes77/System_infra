// The staff API as `posts.*` is asked in the tests of this folder: a session of one staff member, the
// audit rows they left, and what a refusal says.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { type AdminTestOptions, adminTestApp } from '../../src/testing.ts';

export type Json = Record<string, unknown>;

export const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** One staff member of the role `owner` at the staff API; `staffId` goes along with every change. */
export function person(deps: Omit<AdminTestOptions, 'session'> = {}) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey: 'owner', secondFactor: true },
    reportError: () => {},
    ...deps,
  });
  return {
    staffId,
    app,
    async ok<T = Json>(path: string, input?: unknown): Promise<T> {
      const { status, data } = await app.call(path, input);
      expect(status, `${path}: ${JSON.stringify(data)}`).toBe(200);
      return data as T;
    },
    /** What a refusal says: its code, then its reason or its issues as `path code`. */
    async refused(path: string, input: unknown): Promise<string[]> {
      const { status, data } = await app.call(path, input);
      expect(status, `${path} was not refused`).toBeGreaterThanOrEqual(400);
      const { code, data: more } = data as {
        code: string;
        data?: { reason?: string; issues?: { path: string; code: string }[] };
      };
      return [
        code,
        ...(more?.reason ? [more.reason] : []),
        ...(more?.issues ?? []).map((i) => `${i.path} ${i.code}`),
      ];
    },
    audit: () =>
      sql<{ action: string; target: string; detail: Json }>(
        'select action, target, detail from platform.staff_audit where staff_id = $1::uuid order by id',
        [staffId],
      ),
  };
}
export type Person = ReturnType<typeof person>;
