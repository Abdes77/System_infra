// Reading a vendor's answer without ever throwing (V2 of docs/design/part-40-sources-review.md).
// An operation's `read` runs inside the shared call path, where an error would fail the job and
// bring it back to the same page without end. Only types are imported, so a connector file can use
// this without loading the sources.
import type { Json } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import type { SourceErrorCode } from './define.ts';

/** Levels of arrays and objects; the code that cleans an output calls itself for each one. */
const MAX_DEPTH = 64;

/** Whether arrays and objects are nested deeper than `MAX_DEPTH`, found level by level. */
function tooDeep(value: unknown): boolean {
  let level: unknown[] = [value];
  for (let depth = 0; depth <= MAX_DEPTH; depth += 1) {
    const next: unknown[] = [];
    let found = false;
    for (const item of level) {
      if (item === null || typeof item !== 'object') continue;
      found = true;
      for (const child of Object.values(item)) next.push(child);
    }
    if (!found) return false;
    level = next;
  }
  return true;
}

/**
 * The output of every `import_*` operation's `read`: the body as strict UTF-8 and JSON, at most 64
 * levels deep, then `pick(value)`. Anything that fails, `pick` included, is
 * `{ error: 'bad_answer' }`. An empty body with status 204 or 304 is `pick(null)`: no rows.
 */
export function readAnswer(
  res: Pick<EgressResponse, 'status' | 'body'>,
  pick: (value: Json) => Record<string, Json>,
): Record<string, Json> {
  try {
    if (res.body.length === 0 && (res.status === 204 || res.status === 304)) return pick(null);
    const value: Json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(res.body));
    if (!tooDeep(value)) return pick(value);
  } catch {
    // Fall through: the vendor's text is neither kept nor logged.
  }
  return { error: 'bad_answer' satisfies SourceErrorCode };
}
