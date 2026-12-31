// Whether a request is a preview that may change nothing (T08ES15, T08E merge-check L2): a click
// in the builder's preview canvas starts, decides, retries and cancels nothing. A read-only preview
// (`x-config-preview: 1`, or any preview of a member without `config.publish`) is one, and so is a
// preview as roles (`x-config-preview-roles` honoured by `previewRoles`), `live` included, since
// configuration.md §8.3 makes it read-only whatever `x-config-preview` says. `workflows.start`,
// `workflows.retry`, `workflows.cancel`, `approvals.decide` and the three changes of
// `workflowHooks` (`create`, `rotate`, `remove`; TUI04S17) answer `FORBIDDEN` for it
// (`workflows.start` only for a workflow the person could start, else `NOT_FOUND`).
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, previewOptions, previewRoles } from '../context.ts';
import type { TenantContext } from '../middleware/context.ts';

/** True when the request is a read-only preview or a preview as roles. */
export function readOnlyPreview(
  t: Pick<TenantContext, 'headers' | 'features' | 'grants'>,
): boolean {
  const preview = previewOptions(t.headers.get(PREVIEW_HEADER), t.features, t.grants);
  if (preview === null) return false;
  return (
    preview.readOnly ||
    previewRoles(t.headers.get(PREVIEW_ROLES_HEADER), preview, t.features) !== null
  );
}
