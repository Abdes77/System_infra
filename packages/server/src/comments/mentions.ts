// Mention tokens of a comment body (docs/design/part-07.md 4.5; autobuild/SPEC.md Q7.42): a
// mention is written `@[<user id>]` with the id a UUID in any case. Anything else, a malformed
// token included, is plain text. Which of the ids name members is decided by the comment store.

/** The most members one comment may mention. */
export const MENTION_MAX = 20;

const TOKEN = /@\[([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\]/g;

/** The ids of the tokens `@[<uuid>]` of `body`, lower case, each once, in order of first use. */
export function parseMentions(body: string): string[] {
  if (typeof body !== 'string') return [];
  const ids = new Set<string>();
  for (const match of body.matchAll(TOKEN)) {
    const id = match[1];
    if (id !== undefined) ids.add(id.toLowerCase());
  }
  return [...ids];
}
