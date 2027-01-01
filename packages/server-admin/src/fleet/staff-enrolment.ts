// The alert `staff_not_enrolled` (keeper repairs 16, docs/design/part-12.md 2.4): a staff user who may
// sign in has had no confirmed authenticator for a day. Until there is one, their mailbox alone
// opens the enrolment; after `STAFF_ENROL_DAYS` nothing does and a manager opens it again. What to
// do: docs/RUNBOOK.md, "A staff member without an authenticator".
//
// One alert per person, named by the staff id: an alert carries no names or addresses (`alerts.ts`);
// the page Users shows who it is. It ends when they enrol, are disabled or get their days anew.
import { authDb } from '@erp/db';
import { staffWithoutAuthenticator } from '../auth/index.ts';
import { type AlertRule, defineAlertRule } from './alerts.ts';

const CODE = 'staff_not_enrolled';

export const staffNotEnrolledRule = (look: () => Promise<string[]>): AlertRule =>
  defineAlertRule({
    code: CODE,
    severity: 'warning',
    subjectKind: 'platform',
    everySeconds: 3600,
    params: { staffId: 'uuid' },
    async evaluate() {
      return (await look()).map((staffId) => ({
        key: `${CODE}:${staffId}`,
        subjectId: null,
        params: { staffId },
      }));
    },
  });

export const STAFF_NOT_ENROLLED_RULE = staffNotEnrolledRule(() =>
  staffWithoutAuthenticator(authDb('admin')),
);
