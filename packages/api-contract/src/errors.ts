// The error codes of the tenant API (docs/ARCHITECTURE.md section 4 and 10): each with its HTTP
// status and the shape of its `data`. Every procedure of the contract declares all of them, so a
// client can tell them apart by `code` and read `data` typed. A procedure whose feature the
// tenant lacks answers `NOT_FOUND`, exactly like an unknown path.
import { z } from 'zod';
import { issueSchema } from './schemas/config.ts';
import { recordRowSchema } from './schemas/records.ts';

export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'TENANT_LOCKED',
  'TENANT_READ_ONLY',
  'REFRESH_REQUIRED',
  'SEAT_LIMIT',
  'QUERY_LIMIT',
  'SIGNIN_REQUIRED',
  'AI_DECLINED',
  'AI_UNAVAILABLE',
  'RATE_LIMITED',
  'TENANT_BUSY',
  'QUOTA_EXCEEDED',
  'NETWORK_NOT_ALLOWED',
  'TENANT_MOVING',
  'SERVICE_UNAVAILABLE',
  'RECORD_TYPE_MOVING',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * `FORBIDDEN`: optional; a refusal that says why carries `reason` (`offline.enroll` gives the
 * reason of `offline.policy`: `not_allowed`, `role`, `support`, `preview`). A bare `FORBIDDEN` (the
 * request path's grant check, every other handler) has no data.
 */
export const forbiddenDataSchema = z.object({ reason: z.string() }).optional();
/** `VALIDATION`: what was refused; the issues of a `ValidationError` or `ConfigFormatError`. */
export const validationDataSchema = z.object({ issues: z.array(issueSchema) });
/**
 * `CONFLICT`: a write based on an outdated state. A record write carries `current`, the stored row
 * as the caller may see it (records.md §6.11), and after a refused merge `fields`, the sorted ids
 * of the fields the caller sent that someone else changed meanwhile (records.md §6.9,
 * permissions.md §4.4); a configuration write carries the `reason` of its `ConfigConflictError`
 * (`draft_rev`, `stale_base`, `no_draft`, `not_provisioned`).
 */
export const conflictDataSchema = z.object({
  current: recordRowSchema.optional(),
  fields: z.array(z.string()).optional(),
  reason: z.string().optional(),
});
/** `REFRESH_REQUIRED`: the oldest client build the server still accepts. */
export const refreshRequiredDataSchema = z.object({ minBuild: z.string() });
/** `SEAT_LIMIT`: the seats in use (members and open invitations) and the tenant's limit. */
export const seatLimitDataSchema = z.object({ used: z.number().int(), limit: z.number().int() });
/**
 * `QUERY_LIMIT`: a list or total on a large record type that the guard refused or stopped
 * (records.md §6.13): `FILTER_NOT_INDEXED` (an administrator can flag `field`),
 * `FILTER_INDEX_FILLING` (`field` is flagged and its index is being prepared), `QUERY_TOO_SLOW`
 * (stopped after its time limit; `field` is absent when no index would help). Never a count.
 */
export const queryLimitDataSchema = z.object({
  code: z.enum(['FILTER_NOT_INDEXED', 'FILTER_INDEX_FILLING', 'QUERY_TOO_SLOW']),
  typeId: z.string(),
  field: z.string().optional(),
});
/**
 * `TENANT_MOVING`: the workspace's database refuses the request for a move or a restore (design
 * part 30, 4.1); the same request works again in `retryAfterSeconds` (also the `Retry-After`
 * header).
 */
export const tenantMovingDataSchema = z.object({ retryAfterSeconds: z.number().int() });

/**
 * `SIGNIN_REQUIRED` (docs/design/part-05.md 4.6): the session may not do this until the person
 * signs in again. `reason`: `second-factor` (the session lacks the second factor the tenant
 * requires), `fresh` (the sign-in is older than the step allows), `policy` (the sign-in does not
 * satisfy the tenant's policy); `methods` the accepted ones, `secondFactor` whether one is needed.
 */
export const signinRequiredDataSchema = z.object({
  reason: z.enum(['second-factor', 'fresh', 'policy']),
  methods: z.array(z.string()).optional(),
  secondFactor: z.boolean().optional(),
});
/** `AI_DECLINED`: the model declined the question, also after the fallback; `model` answered last. */
export const aiDeclinedDataSchema = z.object({ model: z.string() });
/**
 * `AI_UNAVAILABLE`: the AI cannot answer now: the workspace's route is not configured (`route`),
 * the provider is overloaded or out of reach (`provider`), or speech is not set up on this
 * platform (`config`).
 */
export const aiUnavailableDataSchema = z.object({
  reason: z.enum(['route', 'provider', 'config']),
});

/** `RATE_LIMITED`: the request rate of a `scope` is used up; the next try may come after the wait. */
export const rateLimitedDataSchema = z.object({
  scope: z.enum(['tenant', 'user', 'key', 'portal']),
  retryAfterSeconds: z.number(),
});
/** `TENANT_BUSY`: the tenant's transactions at once are all taken and the wait ran out. */
export const tenantBusyDataSchema = z.object({ retryAfterSeconds: z.number() });
/** `QUOTA_EXCEEDED`: the quota `key` is used up (`used` of `limit`). */
export const quotaExceededDataSchema = z.object({
  key: z.string(),
  used: z.number(),
  limit: z.number(),
});
/**
 * `RECORD_TYPE_MOVING`: a write of a record type that is being moved to its own table or back;
 * the refused record was not written, and the write may be sent again after the wait. A call that
 * writes several one by one keeps those before it; `records.importCsv` then answers 200 and names
 * the first rows it did not write (at most 100 errors) instead of this error. Reads go on.
 */
export const recordTypeMovingDataSchema = z.object({
  typeId: z.string(),
  retryAfterSeconds: z.number(),
});

/**
 * `SERVICE_UNAVAILABLE`: the database refused or lost the connection (a planned switch, the first
 * minutes of a disaster; docs/design/part-31.md 2.10); the answer also carries the header
 * `Retry-After` with the same number of seconds. Never the answer to a failure inside a
 * transaction that had started.
 */
export const serviceUnavailableDataSchema = z.object({ retryAfterSeconds: z.number().int() });

export const ERRORS = {
  UNAUTHENTICATED: { status: 401, message: 'Sign-in required' },
  FORBIDDEN: { status: 403, message: 'Not allowed', data: forbiddenDataSchema },
  NOT_FOUND: { status: 404, message: 'Not found' },
  VALIDATION: { status: 422, message: 'Invalid input', data: validationDataSchema },
  CONFLICT: { status: 409, message: 'Changed by someone else', data: conflictDataSchema },
  TENANT_LOCKED: { status: 402, message: 'The workspace is locked' },
  /** The workspace is read-only until its overdue payment is made: only reads answer. */
  TENANT_READ_ONLY: { status: 402, message: 'The workspace is read-only' },
  REFRESH_REQUIRED: { status: 409, message: 'Reload required', data: refreshRequiredDataSchema },
  SEAT_LIMIT: { status: 402, message: 'No seat left', data: seatLimitDataSchema },
  QUERY_LIMIT: { status: 422, message: 'The query needs an index', data: queryLimitDataSchema },
  SIGNIN_REQUIRED: { status: 403, message: 'Sign in again', data: signinRequiredDataSchema },
  AI_DECLINED: { status: 422, message: 'The assistant declined', data: aiDeclinedDataSchema },
  AI_UNAVAILABLE: {
    status: 503,
    message: 'The assistant is not available',
    data: aiUnavailableDataSchema,
  },
  RATE_LIMITED: { status: 429, message: 'Too many requests', data: rateLimitedDataSchema },
  TENANT_BUSY: { status: 429, message: 'The workspace is busy', data: tenantBusyDataSchema },
  QUOTA_EXCEEDED: { status: 402, message: 'Quota used up', data: quotaExceededDataSchema },
  /** The workspace may only be used from its own networks, and this request comes from another. */
  NETWORK_NOT_ALLOWED: { status: 403, message: 'Not allowed from this network' },
  TENANT_MOVING: {
    status: 503,
    message: 'The workspace is being moved',
    data: tenantMovingDataSchema,
  },
  SERVICE_UNAVAILABLE: {
    status: 503,
    message: 'Service briefly unavailable',
    data: serviceUnavailableDataSchema,
  },
  RECORD_TYPE_MOVING: {
    status: 503,
    message: 'Saving is paused for a few seconds',
    data: recordTypeMovingDataSchema,
  },
} as const satisfies Record<ErrorCode, { status: number; message: string; data?: z.ZodType }>;

/** The HTTP status of each code. */
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = Object.fromEntries(
  ERROR_CODES.map((c) => [c, ERRORS[c].status]),
) as Record<ErrorCode, number>;

export type ForbiddenData = z.infer<typeof forbiddenDataSchema>;
export type ValidationData = z.infer<typeof validationDataSchema>;
export type ConflictData = z.infer<typeof conflictDataSchema>;
export type RefreshRequiredData = z.infer<typeof refreshRequiredDataSchema>;
export type SeatLimitData = z.infer<typeof seatLimitDataSchema>;
export type QueryLimitData = z.infer<typeof queryLimitDataSchema>;
export type SigninRequiredData = z.infer<typeof signinRequiredDataSchema>;
export type AiDeclinedData = z.infer<typeof aiDeclinedDataSchema>;
export type AiUnavailableData = z.infer<typeof aiUnavailableDataSchema>;
export type RateLimitedData = z.infer<typeof rateLimitedDataSchema>;
export type TenantBusyData = z.infer<typeof tenantBusyDataSchema>;
export type QuotaExceededData = z.infer<typeof quotaExceededDataSchema>;
export type TenantMovingData = z.infer<typeof tenantMovingDataSchema>;
export type ServiceUnavailableData = z.infer<typeof serviceUnavailableDataSchema>;
export type RecordTypeMovingData = z.infer<typeof recordTypeMovingDataSchema>;
