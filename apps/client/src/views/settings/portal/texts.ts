// The text of ours for a refusal of `portalSettings.*` and `portalUsers.*`, chosen by the action,
// then by the path and the code: one code can mean two things (`rate_limited` of an invitation and
// of a sign-in code). The server's message is never shown. Keys are of the namespace
// `portalSettings` unless they name another one.
import { errorCode } from '../../../api';
import { issuesOf } from '../parts/problem';

/** The refusals of an invitation and of a change; `roleIds.*` stands for the path of one role. */
const PERSON = {
  'email:invalid_email': 'people.form.errors.invalid_email',
  'email:taken': 'people.form.errors.taken',
  'name:required': 'people.form.errors.name_required',
  'name:too_long': 'people.form.errors.name_too_long',
  'record:unknown_record': 'people.form.errors.unknown_record',
  'roleIds:not_portal_role': 'people.form.errors.not_portal_role',
  'roleIds:out_of_range': 'people.form.errors.out_of_range',
  'roleIds.*:exceeds_own_rights': 'people.form.errors.exceeds_own_rights',
} as const;

/** `<path>:<code>` of a `VALIDATION` answer, for each action. */
const ISSUES = {
  save: {
    'title:required': 'values.errors.title_required',
    'title:too_long': 'values.errors.title_too_long',
  },
  list: {},
  invite: PERSON,
  change: PERSON,
  resend: {
    'id:not_invited': 'people.actions.errors.not_invited',
    'id:rate_limited': 'people.actions.errors.resend_limited',
  },
  reset: { 'id:rate_limited': 'people.actions.errors.reset_limited' },
  sessions: {},
  disable: {},
  enable: {},
  remove: {},
} as const satisfies Record<string, Record<string, string>>;

export type Action = keyof typeof ISSUES;

/** The refusals without a path, for each action; `general` for every other one. */
const personCodes = {
  FORBIDDEN: 'people.form.errors.forbidden',
  NOT_FOUND: 'people.form.errors.gone',
  TENANT_READ_ONLY: 'billing:readOnly.refused',
  RATE_LIMITED: 'people.form.errors.busy',
  TENANT_BUSY: 'people.form.errors.busy',
  QUOTA_EXCEEDED: 'people.form.errors.quota',
  general: 'people.form.errors.general',
};
const actionCodes = {
  FORBIDDEN: 'people.actions.errors.forbidden',
  NOT_FOUND: 'people.actions.errors.not_found',
  TENANT_READ_ONLY: 'billing:readOnly.refused',
  RATE_LIMITED: 'people.actions.errors.busy',
  TENANT_BUSY: 'people.actions.errors.busy',
  general: 'people.actions.errors.general',
};

const CODES: Record<Action, Record<string, string> & { general: string }> = {
  invite: personCodes,
  change: personCodes,
  resend: actionCodes,
  reset: actionCodes,
  sessions: actionCodes,
  disable: actionCodes,
  enable: actionCodes,
  remove: actionCodes,
  save: {
    FORBIDDEN: 'values.errors.forbidden',
    NOT_FOUND: 'values.errors.not_found',
    TENANT_READ_ONLY: 'billing:readOnly.refused',
    RATE_LIMITED: 'values.errors.busy',
    TENANT_BUSY: 'values.errors.busy',
    general: 'values.errors.general',
  },
  list: {
    FORBIDDEN: 'people.errors.forbidden',
    NOT_FOUND: 'people.errors.not_found',
    general: 'people.errors.general',
  },
};

export type Refusal = {
  /** The key of the text at each path that has a field. */
  fields: Record<string, string>;
  /** The keys of the texts no field shows. */
  general: string[];
};

/** Where the texts of a refused call of `action` stand; empty when there is no error. */
export function refusalOf(action: Action, error: unknown): Refusal {
  const refusal: Refusal = { fields: {}, general: [] };
  if (error === null || error === undefined) return refusal;
  const known: Record<string, string> = ISSUES[action];
  for (const { path, code } of issuesOf(error)) {
    const key = known[`${path.startsWith('roleIds.') ? 'roleIds.*' : path}:${code}`];
    if (key !== undefined) refusal.fields[path] ??= key;
  }
  if (Object.keys(refusal.fields).length === 0) {
    const texts = CODES[action];
    refusal.general.push(texts[errorCode(error) ?? ''] ?? texts.general);
  }
  return refusal;
}

/** The list ended at a person who is not there any more: it has to be read anew. */
export const isCursorGone = (error: unknown): boolean =>
  issuesOf(error).some(({ path, code }) => path === 'cursor' && code === 'invalid_cursor');
