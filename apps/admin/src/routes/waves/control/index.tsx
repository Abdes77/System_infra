// The place for what staff do with one upgrade in waves. Here it only says the state in words;
// the actions and the progress (track TUI19, step S06) take this folder over.
import type { RolloutDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';

export function WaveControl({ rollout }: { rollout: RolloutDetail }) {
  const { t } = useTranslation('admin');
  return (
    // Announced when it changes: a page that is planning becomes ready by itself.
    <p role="status" data-slot="wave-state" className="m-0 text-base font-semibold">
      {t('wave.stateIs', { state: t(`waves.state.${rollout.state}`) })}
    </p>
  );
}
