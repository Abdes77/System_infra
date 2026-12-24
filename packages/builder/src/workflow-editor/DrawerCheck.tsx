// The check of the copy a drawer works on, so that a problem stands at its field while it is
// typed, and the note of a check that did not work.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import type { WorkflowBody } from '@erp/workflow';
import type { ReactNode } from 'react';
import { useCheck, useWorkflowCheck, WorkflowCheckProvider } from './use-workflow-check.ts';

export function DrawerCheck({
  id,
  body,
  children,
}: {
  id: string;
  body: WorkflowBody;
  children: ReactNode;
}) {
  const check = useWorkflowCheck(id, body);
  return <WorkflowCheckProvider value={check}>{children}</WorkflowCheckProvider>;
}

export function DrawerCheckNote() {
  const { t } = useTranslation('workflowEditor');
  const check = useCheck();
  if (check.state !== 'failed') return null;
  return (
    <Alert variant="destructive" data-slot="drawer-check-failed">
      <AlertDescription>
        <p className="m-0">{t('editor.check.failed')}</p>
        <Button type="button" variant="outline" size="sm" onClick={check.retry}>
          {t('editor.check.again')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
