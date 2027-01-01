// The audit log of a workspace, for the page that shows it.
import { f } from '@erp/settings-registry';
import { defineModuleParts } from '../parts.ts';
import { defineView } from '../view.ts';

/**
 * Stands for `audit.list`. Its `detail` is no column: no field type holds free JSON, and what each
 * person may see of it is decided row by row (autobuild/SPEC.md, corrections, 6).
 */
export const auditEntries = defineView({
  module: 'audit',
  name: 'entries',
  kind: 'rows',
  labelKey: 'audit:entries.label',
  columns: {
    at: { type: 'dateTime', labelKey: 'audit:entries.columns.at', sort: true, filter: true },
    actorUserId: { type: 'user', labelKey: 'audit:entries.columns.actorUserId', filter: true },
    /** Who of the staff did it, when a staff member did; never an email. */
    staffName: { type: 'text', labelKey: 'audit:entries.columns.staffName' },
    action: { type: 'text', labelKey: 'audit:entries.columns.action', filter: true },
    objectKind: { type: 'text', labelKey: 'audit:entries.columns.objectKind', filter: true },
    objectId: { type: 'text', labelKey: 'audit:entries.columns.objectId' },
    requestId: { type: 'text', labelKey: 'audit:entries.columns.requestId' },
  },
  title: 'action',
  params: {
    staffOnly: {
      field: f.nullable(f.boolean(), 'audit:entries.params.everyone'),
      labelKey: 'audit:entries.params.staffOnly',
    },
  },
  defaultSort: { column: 'at', dir: 'desc' },
});

export const audit = defineModuleParts('audit', { views: [auditEntries], operations: [] });
