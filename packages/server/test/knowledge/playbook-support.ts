// Playbooks for the tests of TKNW2S07: a row of `platform.knowledge_playbooks` as staff would
// leave it (`staff.playbooks.*` belongs to the staff packages), for a segment no other test file
// uses, and its removal. Written as the admin role, the only one that may write the table.
import { withConn } from '@erp/db/testing';
import type { PlaybookDocument } from '@erp/knowledge/playbooks';
import { unique } from '../inbox/support.ts';

// One published document for every test: the roofing playbook of the knowledge package's tests.
export { ROOFING_PLAYBOOK } from '../../../knowledge/test/playbooks/fixtures.ts';

const segments: string[] = [];

/** A segment (and a trade that names it) no other test uses. */
export function newSegment(prefix = 'trade'): string {
  const segment = unique(prefix).toLowerCase();
  segments.push(segment);
  return segment;
}

/** Stores one version of the segment's playbook; `document` null is a JSON `null`. */
export async function storePlaybook(
  segment: string,
  document: PlaybookDocument | null,
  { version = 1, status = 'published' }: { version?: number; status?: string } = {},
): Promise<void> {
  await withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.knowledge_playbooks
         (segment, version, status, origin, document, published_at)
       values ($1, $2, $3, 'edited', $4::text::jsonb,
               case when $3 in ('published', 'retired') then now() end)`,
      [segment, version, status, JSON.stringify(document)],
    ),
  );
}

/** Removes the playbooks of every segment of `newSegment`. */
export async function removePlaybooks(): Promise<void> {
  await withConn('admin', 'platform', (c) =>
    c.query('delete from platform.knowledge_playbooks where segment = any($1::text[])', [segments]),
  );
}
