// The rollback of a tenant's newest template upgrade, in the configuration tab of the tenant. The
// API writes a new version with the pins and the document from before the upgrade.
import { useTranslation } from '@erp/i18n';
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

/** What the server says of modules and packs whose data a rollback would hide; '' without any. */
const hiddenData = (error: unknown): string =>
  issuesOf(error)
    .flatMap((issue) => (issue.code === 'layer_has_data' ? (issue.message ?? []) : []))
    .join(' ');

export function RollbackUpgrade({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'done' | 'failed'; text: string } | null>(null);

  const rollback = useMutation({
    mutationFn: () => api.upgrades.rollback({ tenantId }),
    onSuccess: async (done) => {
      setOpen(false);
      setNotice({ kind: 'done', text: t('rollback.done', { version: done.version }) });
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
      await queryClient.invalidateQueries({ queryKey: ['upgrades'] });
    },
    onError: (error) => {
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
      {notice ? (
        <p
          role={notice.kind === 'failed' ? 'alert' : 'status'}
          data-slot="rollback-notice"
          className={notice.kind === 'failed' ? 'm-0 text-sm text-destructive' : 'm-0 text-sm'}
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}
