// What one member made for themselves (autobuild/SPEC.md Q47.210): every part of the personal layer
// as it is stored, for a person who asks. On the staff side alone (`personalData.export` of
// packages/server-admin), on the database that `staffTenantDb` opened, which has told the workspace's
// log by then. The one importer of `exportUser`: whoever calls `exportPersonal` reads a member's own
// things, so a new caller needs an independent review.
//
// A page is one read. Its place is `<part>:<the part's own place>`, ids alone; the member comes from
// the caller each time, so a place of another member only begins elsewhere in what was asked for.
import type { Json, TenantDb } from '@erp/db';
import {
  invalidPersonalCursor,
  PERSONAL_PAGE_BYTES,
  PERSONAL_PAGE_FRAME,
  PERSONAL_PAGE_ROWS,
  personalJsonBytes,
} from '@erp/records';
import type { PersonalCallPart } from './caller.ts';
import { exportUser } from './makers.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from './parts.ts';

/** What each part has on this page, null without a row on it; `next` is null at the end. */
export type PersonalExport = Record<PersonalCallPart, Json | null> & { next: string | null };

/** Where a page begins: the part, and the part's own place, null at its beginning. */
function placeOf(
  cursor: string | null,
  parts: readonly PersonalPartEntry[],
): { index: number; own: string | null } {
  if (cursor === null) return { index: 0, own: null };
  const at = cursor.indexOf(':');
  const index = parts.findIndex((part) => part.key === cursor.slice(0, at));
  if (at < 0 || index < 0) throw invalidPersonalCursor();
  return { index, own: cursor.slice(at + 1) || null };
}

/**
 * A page of everything `userId` made for themselves in the tenant of `db`. A user who made nothing
 * and one who never was are one answer. `options.parts` is for tests only.
 */
export async function exportPersonal(
  db: TenantDb,
  userId: string,
  { cursor }: { cursor: string | null },
  { parts = PERSONAL_PARTS }: { parts?: readonly PersonalPartEntry[] } = {},
): Promise<PersonalExport> {
  const who = exportUser(db.tenantId, userId);
  const given = parts.filter((part) => part.export !== undefined);
  const { index, own } = placeOf(cursor, given);
  return db.read(async (tx) => {
    const answer: PersonalExport = {
      layout: null,
      fields: null,
      pages: null,
      share: null,
      next: null,
    };
    let left = PERSONAL_PAGE_BYTES - PERSONAL_PAGE_FRAME;
    let filled = false;
    for (const [i, part] of given.slice(index).entries()) {
      const from = i === 0 ? own : null;
      const page = { cursor: from, rows: PERSONAL_PAGE_ROWS, bytes: left };
      const got = await part.export?.(tx, who, page);
      if (!got) continue;
      if (got.data !== null) {
        const size = personalJsonBytes(got.data);
        // Its one row is too large for what is left: it begins the next page.
        if (filled && size > left) return { ...answer, next: `${part.key}:${from ?? ''}` };
        answer[part.key] = got.data;
        left -= size;
        filled = true;
      }
      if (got.next !== null) return { ...answer, next: `${part.key}:${got.next}` };
    }
    return answer;
  });
}
