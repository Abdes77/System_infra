// The words in use of a group of texts (Q43.603), for the client and the staff process alike: read
// through `platform_api.texts_in_use()`, which both may ask.
import type { PlatformApi } from '@erp/db';
import { type TextContent, textGroup, textVersion } from './text-rules.ts';

/**
 * The words in use of a group: the built-in ones without a stored version; made with `textVersion`,
 * so `builtIn` is always today's. Null: no such group.
 */
export async function textInUse(
  platform: PlatformApi,
  subject: string,
): Promise<{ ref: string; content: TextContent } | null> {
  const group = textGroup(subject);
  if (!group) return null;
  const inUse = (await platform.texts_in_use()).find(({ groupKey }) => groupKey === group.key);
  return textVersion(group, inUse?.texts ?? {});
}
