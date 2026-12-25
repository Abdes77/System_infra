// `publicApi`: what a program with an API key may learn about itself (docs/design/part-09.md 2.13,
// 4.2): who it is and which record types and fields it may use. Both answer a key at `/api/v1`
// only: any session on `/api/rpc` gets `NOT_FOUND`. Neither takes input, so nothing a caller
// sends is in an answer. Needs the feature `api.keys`; no grant, as a key holds none.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema, resolvedRecordTypeSchema } from '../schemas/config.ts';

const call = { feature: 'api.keys', scope: 'tenant', effect: 'read', publicApi: true } as const;

export const publicApiSelfSchema = z.object({
  /** The key of the request; `expiresAt` is null for a key without an end. */
  key: z.object({ id: z.string(), name: z.string(), expiresAt: z.string().nullable() }),
  /** The role the key acts as, as published now. */
  role: z.object({ id: z.string(), name: localizedTextSchema }),
  tenant: z.object({ id: z.string(), name: z.string() }),
});

export const publicApi = {
  /** The key, its role and its workspace. */
  self: procedure(call).output(publicApiSelfSchema),
  /**
   * The record types and fields the key's role may see in the published configuration, in the
   * shape of `config.resolved` (configuration.md §5.8).
   */
  schema: procedure(call).output(z.object({ recordTypes: z.array(resolvedRecordTypeSchema) })),
};
