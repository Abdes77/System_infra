// A workspace that is read-only (an unpaid bill, an ended trial) sees everything and changes nothing:
// its change buttons are off (`ActionButton`'s `offBecause`) and this sentence, by its id, says why.
import { useTranslation } from '@erp/i18n';
import type { PageMe } from '../../../../page-chunk';

export const isReadOnly = (me: PageMe): boolean => me.stage === 'restricted';

export function ReadOnlyNote({ id }: { id: string }) {
  const { t } = useTranslation('channels');
  return (
    <p id={id} data-slot="read-only-note" className="m-0 text-[13px] text-muted-foreground">
      {t('readOnly')}
    </p>
  );
}
