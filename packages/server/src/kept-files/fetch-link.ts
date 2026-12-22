// The one way to fetch a file from an address in a platform's answer: from a fixed host, through
// the gate for outgoing calls (docs/design/part-40-settings.md 4.2). The address may hold a
// signature: it is in no answer, error or log line.

/** A host files may come from: no `*`; `pathPrefix` starts and ends with `/`. */
export interface LinkHost {
  host: string;
  pathPrefix?: string;
}

export type LinkRefusal = 'not_allowed' | 'refused' | 'too_large' | 'timeout' | 'unreachable';

/** The bytes behind `q.url`, when it is an address on one of `q.hosts` that answers with a file. */
export async function fetchLink(_q: {
  url: string;
  hosts: readonly LinkHost[];
  maxBytes: number;
  timeoutMs: number;
}): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: LinkRefusal }> {
  throw new Error('kept-files: not built (TIMPFBS05)');
}
