// The question before a change that workspaces get at once, or that publishes or retires a plan.
import { useTranslation } from '@erp/i18n';
import { ConfirmDialog } from '../../views/page-parts';

export type QuestionKind = 'change' | 'publish' | 'retire';

export function LiveQuestion({
  open,
  kind,
  count,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  kind: QuestionKind;
  /** The workspaces on the plan. */
  count: number;
  busy: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const what = kind === 'change' ? '' : t(`plansPage.ask.${kind}Text`);
  const who = count > 0 ? t('plansPage.ask.live', { count }) : '';
  return (
    <ConfirmDialog
      open={open}
      title={t(`plansPage.ask.${kind}Title`)}
      text={[what, who].filter(Boolean).join(' ')}
      confirm={t(`plansPage.ask.${kind}`)}
      busy={busy}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
