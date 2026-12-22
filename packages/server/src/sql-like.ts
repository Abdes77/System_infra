// The pattern of a "contains" search with SQL `like` or `ilike`. The text is matched literally: its
// `\`, `%` and `_` are escaped with `\`, the escape character the statement names (`escape '\'`,
// also PostgreSQL's default). Older copies of the escape live in `auth/adapter.ts` and in
// `server-admin`; they are left as they are (docs/DECISIONS.md, T20AS12).

/** `%<text>%` with `\`, `%` and `_` of `text` escaped, for `<column> ilike $n escape '\'`. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
