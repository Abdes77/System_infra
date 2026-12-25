// The hash by which a proposed version is known again (track TAB4). It stands here because
// `packages/server-admin` may not import `@erp/workflow`.
import { createHash } from 'node:crypto';
import type { Json } from '@erp/experiments';
import { canonicalJson } from '@erp/workflow/canonical';

/** The sha256 of a version's content, whatever the order of its members. */
export function proposalHash(content: Json): string {
  return createHash('sha256').update(canonicalJson(content)).digest('hex');
}
