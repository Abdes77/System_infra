// The reads that are no records and that a block names in its definition (`BlockDefinition.ahead`),
// started when its page is about to open: `nav/prefetch.ts` calls them by name, and the part of the
// data layer that owns their keys offers them. Read only at the first drawing, such an answer comes
// late: React holds the content back for 300 ms after a block's second loading state.
import type { QueryClient } from '@tanstack/react-query';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

export interface AheadInput {
  api: RuntimeApi;
  client: QueryClient;
  tenantId: string;
  userId: string;
  /** The tenant's feature keys. */
  features: readonly string[];
}

/** An answer this fresh is not asked for again by a prefetch. */
export const PREFETCH_STALE_MS = 10_000;

/**
 * For the query of such a read: without a connection it fails at once. It would wait for one else,
 * and with it the click, which waits for this read.
 */
export const AHEAD = { networkMode: 'always' } as const;

/**
 * Asks what the hooks of the block ask first, under their keys, unless an answer is younger than
 * `staleTime`. Resolves once there is an answer to draw.
 */
type Ahead = (input: AheadInput, staleTime: number) => Promise<unknown>;

const offered = new Map<string, Ahead>();

/** Offers the read `name`. */
export function offerAhead(name: string, read: Ahead): void {
  offered.set(name, read);
}

/** Starts the read `name`; nothing for an unknown one. Never rejects: the block asks again. */
export async function readAhead(name: string, input: AheadInput, staleTime: number): Promise<void> {
  try {
    await offered.get(name)?.(input, staleTime);
  } catch {
    // The block says what does not load or is refused.
  }
}
