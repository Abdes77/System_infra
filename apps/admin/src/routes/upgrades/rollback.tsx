// The rollback of a tenant's newest template upgrade, in the configuration tab of the tenant. The
// API writes a new version with the pins and the document from before the upgrade. When the
// tenant's workflow checks refuse the way back, the screen says which workflow, why, and what to do
// instead (TUI04S01d). What the rollback says and does not refuse stands under it (TUI04S01e).
import type { UpgradeNotice } from '@erp/api-contract-admin';
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { UpgradeNotices } from './upgrade-notices';
import {
  objectNamesOf,
  refusalTextKey,
  type WorkflowRefusal,
  workflowRefusals,
} from './workflow-refusal';

type Names = ReturnType<typeof objectNamesOf>;
type Notice =
  | { kind: 'done' | 'failed'; text: string; notices?: UpgradeNotice[] }
  | { kind: 'refused'; refusals: WorkflowRefusal[]; names: Names };

/** What the server says of modules and packs whose data a rollback would hide; '' without any. */
const hiddenData = (error: unknown): string =>
  issuesOf(error)
    .flatMap((issue) => (issue.code === 'layer_has_data' ? (issue.message ?? []) : []))
    .join(' ');

/** `canEdit`: the staff member may read the tenant's configuration, which holds the names. */
export function RollbackUpgrade({ tenantId, canEdit }: { tenantId: string; canEdit: boolean }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  /** The names of the tenant's workflows; without them the notice shows the ids. */
  const readNames = async (): Promise<Names> => {
    if (!canEdit) return new Map();
    try {
      return objectNamesOf(await api.tenantConfig.draftGet({ tenantId }));
    } catch {
      return new Map();
    }
  };

  const rollback = useMutation({
    mutationFn: () => api.upgrades.rollback({ tenantId }),
    onSuccess: async (done) => {
      setOpen(false);
      setNotice({
        kind: 'done',
        text: t('rollback.done', { version: done.version }),
        ...(done.notices ? { notices: done.notices } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
      await queryClient.invalidateQueries({ queryKey: ['upgrades'] });
    },
    onError: async (error) => {
      const refusals = workflowRefusals(error);
      if (refusals.length > 0) {
        const names = await readNames();
        setOpen(false);
        setNotice({ kind: 'refused', refusals, names });
        return;
      }
      setOpen(false);
      const other = errorCode(error) === 'CONFLICT' ? t('rollback.nothing') : t('rollback.failed');
      setNotice({ kind: 'failed', text: hiddenData(error) || other });
    },
  });

  return (
    <div className="flex flex-col gap-3" data-slot="upgrade-rollback">
      <h2 className="m-0 text-lg font-semibold">{t('rollback.title')}</h2>
      <p className="m-0 text-sm text-muted-foreground">{t('rollback.description')}</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" className="w-fit">
            {t('rollback.open')}
          </Button>
        </DialogTrigger>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('rollback.confirmTitle')}</DialogTitle>
            <DialogDescription>{t('rollback.confirmDescription')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('rollback.cancel')}
            </Button>
            <Button disabled={rollback.isPending} onClick={() => rollback.mutate()}>
              {t('rollback.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {notice?.kind === 'refused' ? <Refused {...notice} /> : null}
      {notice && notice.kind !== 'refused' ? (
        <p
          role={notice.kind === 'failed' ? 'alert' : 'status'}
          data-slot="rollback-notice"
          className={notice.kind === 'failed' ? 'm-0 text-sm text-destructive' : 'm-0 text-sm'}
        >
          {notice.text}
        </p>
      ) : null}
      {notice?.kind === 'done' ? (
        <UpgradeNotices
          tenantId={tenantId}
          notices={notice.notices}
          about="rolledBack"
          canEdit={canEdit}
        />
      ) : null}
    </div>
  );
}

/** A rollback the tenant's workflows refuse: each with its reasons, and the way instead. */
function Refused({ refusals, names }: { refusals: WorkflowRefusal[]; names: Names }) {
  const { t, i18n } = useTranslation('admin');
  return (
    <div role="alert" data-slot="rollback-refused" className="flex flex-col gap-2 text-sm">
      <p className="m-0 font-medium text-destructive">{t('rollback.refused.title')}</p>
      <ul className="m-0 flex flex-col gap-2 ps-5">
        {refusals.map(({ workflowId, codes }) => (
          <li key={workflowId ?? 'workspace'} data-slot="rollback-refusal">
            <span className="break-words font-medium">
              {workflowId === null
                ? t('rollback.refused.workspace')
                : text(names.get(workflowId), i18n.language) || workflowId}
            </span>
            <ul className="m-0 ps-5">
              {codes.map((code) => (
                <li key={code}>
                  {t(`rollback.refused.code.${refusalTextKey(code)}`)} <code>{code}</code>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="m-0">{t('rollback.refused.instead')}</p>
    </div>
  );
}
