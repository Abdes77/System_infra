// The text of ours for a refusal of `portalLinks.*`, chosen by the action, then by the path and the
// code. The server's message is never shown. Keys are of the namespace `portalSettings`.
import { errorCode } from '../../../api';
import { issuesOf } from '../parts/problem';

/** The places of the drawer that say what is wrong with them. */
export type LinkField = 'record' | 'role' | 'page' | 'param' | 'end' | 'note';

/** `<path>:<code>` of a `VALIDATION` answer of `options` and `create`: its field and its text. */
const ISSUES: Record<string, [LinkField, string]> = {
  'recordId:unknown_record': ['record', 'links.form.errors.unknown_record'],
  'roleId:not_portal_role': ['role', 'links.faults.not_portal_role'],
  'roleId:role_cannot_read': ['role', 'links.faults.role_cannot_read'],
  'roleId:exceeds_own_rights': ['role', 'links.faults.exceeds_own_rights'],
  'pageId:unknown_page': ['page', 'links.form.errors.unknown_page'],
  'paramName:page_has_no_record_param': ['param', 'links.form.errors.no_param'],
  'expiresAt:expiry_out_of_range': ['end', 'links.form.errors.end_range'],
  'note:invalid': ['note', 'links.form.errors.note_invalid'],
  'note:too_long': ['note', 'links.form.errors.note_long'],
};

/** The refusals without a field; `general` for every other one. */
const CODES = {
  options: {
    NOT_FOUND: 'links.notThere',
    RATE_LIMITED: 'links.form.errors.options_busy',
    TENANT_BUSY: 'links.form.errors.options_busy',
    general: 'links.form.errors.options_general',
  },
  create: {
    NOT_FOUND: 'links.notThere',
    TENANT_READ_ONLY: 'billing:readOnly.refused',
    RATE_LIMITED: 'links.form.errors.busy',
    TENANT_LOCKED: 'links.form.errors.notNow',
    // Not `TENANT_BUSY` and `TENANT_MOVING`: the server reads the name of the record after the link is
    // stored, and that read can be refused with either. The link may be there then, so `general` says it.
    QUOTA_EXCEEDED: 'links.form.errors.quota',
    general: 'links.form.errors.general',
  },
  revoke: {
    NOT_FOUND: 'links.revoke.gone',
    RATE_LIMITED: 'links.revoke.busy',
    TENANT_BUSY: 'links.revoke.busy',
    general: 'links.revoke.general',
  },
} as const;

type Action = keyof typeof CODES;

export type Refusal = {
  /** The key of the text at each field. */
  fields: Partial<Record<LinkField, string>>;
  /** The key of a text no field shows. */
  general?: string;
  /** The portal was switched off: the drawer says it as `portalOn: false` does. */
  portalOff?: true;
};

/** Where the text of a refused call of `action` stands; empty when there is no error. */
export function refusalOf(action: Action, error: unknown): Refusal {
  const refusal: Refusal = { fields: {} };
  if (error === null || error === undefined) return refusal;
  if (action !== 'revoke') {
    // The member may not export the record, or this is a support session or a preview.
    if (errorCode(error) === 'FORBIDDEN') {
      return { fields: { record: 'links.form.errors.forbidden' } };
    }
    for (const { path, code } of issuesOf(error)) {
      if (path === 'portal' && code === 'portal_off') return { fields: {}, portalOff: true };
      const [field, key] = ISSUES[`${path}:${code}`] ?? [];
      if (field && key) refusal.fields[field] ??= key;
    }
    if (Object.keys(refusal.fields).length > 0) return refusal;
  }
  const texts: Record<string, string> = CODES[action];
  refusal.general = texts[errorCode(error) ?? ''] ?? CODES[action].general;
  return refusal;
}

/** Whether nobody knows if the refused `create` made a link: its answer may have been lost. */
export const maybeMade = (error: unknown): boolean =>
  refusalOf('create', error).general === CODES.create.general;
