// A change the server refused, in our words, chosen by its code: never the server's text, a path
// or a code.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription } from '@erp/ui';
import { useBuilder } from '../context.tsx';
import type { DraftIssue } from '../source.ts';
import { isPublishRefusal } from './right-words.ts';

function reasonOf(code: string, issues: readonly DraftIssue[]): string {
  if (issues.some((i) => i.code === 'feature_off')) return 'featureOff';
  switch (code) {
    case 'draft_rev':
    case 'stale_base':
      return 'draftRev';
    case 'FORBIDDEN':
      return 'forbidden';
    case 'TENANT_READ_ONLY':
    case 'TENANT_LOCKED':
      return 'readOnly';
    case 'NETWORK':
    case 'SERVICE_UNAVAILABLE':
      return 'connection';
    case 'VALIDATION':
      return 'format';
    default:
      return 'general';
  }
}

export function RefusedNote() {
  const { t } = useTranslation('workflowEditor');
  const { store, errorSaid = false } = useBuilder();
  if (store.refusedCode === null && (store.error === null || errorSaid)) return null;
  // A refused publish is said by its cards and the builder's own line.
  if (isPublishRefusal(store.refused, store.objects)) return null;
  // An error without a refusal: the draft could not be loaded again, after a publish for example.
  const reason =
    store.refusedCode === null ? 'notLoaded' : reasonOf(store.refusedCode, store.refused);
  return (
    <Alert variant="destructive" data-slot="workflow-refused">
      <AlertDescription>{t(`refused.${reason}`)}</AlertDescription>
    </Alert>
  );
}
