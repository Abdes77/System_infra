// The name of an account at a platform (Q41.1223 step 3, Q41.1226): what our server sends and what
// staff type for an account made by hand. Its marker is the only proof whose account it is.

/** The shortest limit of the platforms, the marker included. */
const MAX_LENGTH = 90;

/** ` [<marker>]` behind the legal name; null: nothing of the name can be used. */
export function accountName(legalName: string, marker: string): string | null {
  const end = ` [${marker}]`;
  // A bracket in the name could look like a marker of another account.
  const name = legalName
    .replace(/[[\]]/g, '')
    .replace(/[\s\p{Cc}\p{Cs}]+/gu, ' ')
    .trim();
  const cut = [...name]
    .slice(0, MAX_LENGTH - end.length)
    .join('')
    .trimEnd();
  return cut === '' ? null : cut + end;
}
