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
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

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

export const ERRORS = {
  UNAUTHENTICATED: { status: 401, message: 'Sign-in required' },
  FORBIDDEN: { status: 403, message: 'Not allowed' },
  NOT_FOUND: { status: 404, message: 'Not found' },
  VALIDATION: { status: 422, message: 'Invalid input', data: validationDataSchema },
  CONFLICT: { status: 409, message: 'Changed by someone else', data: conflictDataSchema },
  TENANT_LOCKED: { status: 402, message: 'The workspace is locked' },
  /** The workspace is read-only until its overdue payment is made: only reads answer. */
  TENANT_READ_ONLY: { status: 402, message: 'The workspace is read-only' },
  REFRESH_REQUIRED: { status: 409, message: 'Reload required', data: refreshRequiredDataSchema },
  SEAT_LIMIT: { status: 402, message: 'No seat left', data: seatLimitDataSchema },
} as const satisfies Record<ErrorCode, { status: number; message: string; data?: z.ZodType }>;

/** The HTTP status of each code. */
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = Object.fromEntries(
  ERROR_CODES.map((c) => [c, ERRORS[c].status]),
) as Record<ErrorCode, number>;

export type ValidationData = z.infer<typeof validationDataSchema>;
export type ConflictData = z.infer<typeof conflictDataSchema>;
export type RefreshRequiredData = z.infer<typeof refreshRequiredDataSchema>;
export type SeatLimitData = z.infer<typeof seatLimitDataSchema>;
