// Names in SQL text. Imports nothing, so a module needs no import of the migrator (a command with a
// top-level await) for it: a circle through that module makes a bundled worker wait for itself.

/** A plain lower-case identifier in quotes; anything else is refused. */
export function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a plain identifier: ${name}`);
  return `"${name}"`;
}
