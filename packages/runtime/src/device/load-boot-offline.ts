// Not in `index.ts`: a file of re-exports with code of its own is part of the start, and with it
// everything it re-exports, also what only a later chunk uses.

/** Loads `bootOffline`: a start asks for it only without a connection, so the shell lacks it. */
export async function loadBootOffline(): Promise<typeof import('./boot-offline.ts').bootOffline> {
  return (await import('./boot-offline.ts')).bootOffline;
}
