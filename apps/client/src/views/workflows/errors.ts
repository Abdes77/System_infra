// The text of a refused call of the workflows and their approvals: a key of
// `workflows:callErrors.*`, chosen by the code (and reason). The server's own words are never shown.
import { errorCode } from '../../api';
import { conflictReason, issuesOf } from '../settings/parts/problem';

const BY_REASON = [
  'limit_runs',
  'command_used',
  'not_failed',
  'not_open',
  'decided',
  'too_long',
  'id_taken',
  'secrets_unavailable',
  'too_many_active',
  'run_as_exceeds',
  'missing_ref',
  'invalid_formula',
  'run_as_required',
  'trigger_needs_type',
] as const;

const BY_CODE = {
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  TENANT_READ_ONLY: 'tenant_read_only',
  VALIDATION: 'invalid',
} as const;

export type WorkflowProblem =
  | (typeof BY_REASON)[number]
  | (typeof BY_CODE)[keyof typeof BY_CODE]
  | 'generic';

const isReason = (value: string): value is (typeof BY_REASON)[number] =>
  (BY_REASON as readonly string[]).includes(value);

export function workflowProblem(error: unknown): WorkflowProblem {
  const reasons = [conflictReason(error) ?? '', ...issuesOf(error).map((issue) => issue.code)];
  const reason = reasons.find(isReason);
  if (reason) return reason;
  const code = errorCode(error) ?? '';
  return Object.hasOwn(BY_CODE, code) ? BY_CODE[code as keyof typeof BY_CODE] : 'generic';
}
