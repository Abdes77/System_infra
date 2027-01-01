// What the server says about an upgrade in waves, as phases for `PhaseProgress` (QU19.11). Pure:
// it says only what stands in the answer of `rollouts.get`. A wave is done when the server gives
// its `doneAt`; nothing is estimated.
import type { RolloutDetail } from '@erp/api-contract-admin';
import type { Phase, PhaseProgressProps, PhaseState } from '@erp/blocks-staff/progress';
import type { useTranslation } from '@erp/i18n';
import { waveName } from '../wave/words';

type Wave = RolloutDetail['waves'][number];

/** How the page speaks: its texts, its times and its language. */
export interface Words {
  t: ReturnType<typeof useTranslation<'admin'>>['t'];
  /** An ISO time as text. */
  when: (iso: string) => string;
  language: string;
}

/** The server's own words for why a check stopped the waves; staff may not give one as reason. */
export const CHECK_REASONS: readonly string[] = [
  'wave_failures',
  'job_failures',
  'errors',
] satisfies NonNullable<Wave['gate']>['reasons'];

/** The server's word for a pause because its person is no longer staff; staff may not give it either. */
export const STARTER_GONE = 'starter_gone';

/**
 * The wave whose check stopped the waves, while they are stopped there; else null. After staff went
 * on from the last wave and paused again, the same wave still has its failed check, but the reason
 * of the pause is the staff's own.
 */
export function stoppedByCheck(rollout: RolloutDetail): Wave | null {
  if (rollout.state !== 'paused' || !CHECK_REASONS.includes(rollout.pauseReason ?? '')) return null;
  const wave = rollout.waves.find((w) => w.wave === rollout.currentWave);
  return wave?.gate?.ok === false ? wave : null;
}

/** What the check of a wave found, in words. */
export const foundTexts = (wave: Wave, { t, language }: Words): string =>
  new Intl.ListFormat(language, { type: 'conjunction' }).format(
    (wave.gate?.reasons ?? []).map((reason) => t(`wavesRun.found.${reason}`)),
  );

/** Until when the server watches a wave that is done: the settings' minutes after its end. */
const watchedUntil = (rollout: RolloutDetail, doneAt: string): string =>
  new Date(Date.parse(doneAt) + rollout.observeMinutes * 60_000).toISOString();

function wavePhase(rollout: RolloutDetail, wave: Wave, words: Words): Phase {
  const { t, when } = words;
  const { state, currentWave } = rollout;
  const here = wave.wave === currentWave;
  const phase = (is: PhaseState, detail?: string): Phase => ({
    key: `wave-${wave.wave}`,
    label: waveName(wave.wave, t),
    state: is,
    count: { done: wave.applied, total: wave.size, failed: wave.failed },
    at: wave.doneAt,
    ...(detail === undefined ? {} : { detail }),
  });

  if (wave.doneAt === null) {
    if (state === 'cancelled' || state === 'done') {
      return phase(here && state === 'cancelled' ? 'stopped' : 'skipped');
    }
    if (here && state === 'running') return phase('current');
    if (here && state === 'paused') return phase('stopped');
    return phase(currentWave !== null && wave.wave < currentWave ? 'skipped' : 'waiting');
  }
  if (wave.gate === null) {
    if (here && state === 'cancelled') return phase('done', t('wavesRun.wave.notChecked'));
    if (!here || (state !== 'running' && state !== 'paused')) return phase('done');
    const time = when(watchedUntil(rollout, wave.doneAt));
    return phase('done', t(`wavesRun.wave.watched.${state}`, { time }));
  }
  if (wave.gate.ok) return phase('done', t('wavesRun.wave.checkFine'));
  const found = foundTexts(wave, words);
  if (stoppedByCheck(rollout) === wave) {
    return phase('stopped', t('wavesRun.wave.checkStopped', { found }));
  }
  // Cancelled at this wave: the answer does not tell whether somebody had gone on before that.
  if (here && state === 'cancelled') return phase('done', t('wavesRun.wave.checkFound', { found }));
  return phase('done', t('wavesRun.wave.wentOn', { found }));
}

function statusOf(rollout: RolloutDetail, words: Words): PhaseProgressProps['status'] {
  const { t, when, language } = words;
  const { state, counts, currentWave, finishedAt, pauseReason } = rollout;
  const number = new Intl.NumberFormat(language);
  const wave = rollout.waves.find((w) => w.wave === currentWave);
  const name = currentWave === null ? '' : waveName(currentWave, t);
  switch (state) {
    case 'planning':
      return { tone: 'running', text: t('wavesRun.status.planning') };
    case 'ready':
      return { tone: 'waiting', text: t('wavesRun.status.ready') };
    case 'running': {
      const how =
        wave === undefined || wave.doneAt === null
          ? 'running'
          : wave.gate === null
            ? 'watching'
            : 'finishing';
      const time = wave?.doneAt ? when(watchedUntil(rollout, wave.doneAt)) : '';
      return { tone: 'running', text: t(`wavesRun.status.${how}`, { wave: name, time }) };
    }
    case 'paused': {
      const stopped = stoppedByCheck(rollout);
      if (stopped) {
        const found = foundTexts(stopped, words);
        return { tone: 'waiting', text: t('wavesRun.status.stopped', { wave: name, found }) };
      }
      if (pauseReason === STARTER_GONE) {
        return { tone: 'waiting', text: t('wavesRun.status.starterGone') };
      }
      return {
        tone: 'waiting',
        text:
          // `staff` is what the server keeps when no reason was given.
          pauseReason === null || pauseReason === 'staff'
            ? t('wavesRun.status.paused')
            : t('wavesRun.status.pausedWhy', { reason: pauseReason }),
      };
    }
    case 'done':
      return {
        tone: 'done',
        text: t('wavesRun.status.done', {
          applied: number.format(counts.applied),
          failed: number.format(counts.failed),
        }),
      };
    case 'cancelled':
      return {
        tone: 'cancelled',
        text:
          finishedAt === null
            ? t('wavesRun.status.cancelled')
            : t('wavesRun.status.cancelledAt', { time: when(finishedAt) }),
      };
    case 'empty':
      return {
        tone: 'done',
        // Whether nobody needs the version or nobody can have it stands in the report.
        text: t('wavesRun.status.empty'),
      };
  }
}

/** The phases of an upgrade in waves (planning, ready, each wave, done) and what goes on now. */
export function phasesOfRollout(
  rollout: RolloutDetail,
  words: Words,
): Pick<PhaseProgressProps, 'phases' | 'status'> {
  const { t } = words;
  const { state, plannedAt, startedAt, finishedAt } = rollout;
  const planned = state !== 'planning' && plannedAt !== null;
  const phases: Phase[] = [
    {
      key: 'planning',
      label: t('waves.state.planning'),
      state: state === 'planning' ? 'current' : planned ? 'done' : 'stopped',
      at: plannedAt,
    },
    {
      key: 'ready',
      label: t('waves.state.ready'),
      ...(startedAt !== null
        ? { state: 'done', at: startedAt, detail: t('wavesRun.started') }
        : {
            state:
              state === 'ready'
                ? 'current'
                : state === 'planning'
                  ? 'waiting'
                  : state === 'cancelled' && planned
                    ? 'stopped'
                    : 'skipped',
          }),
    },
    ...rollout.waves.map((wave) => wavePhase(rollout, wave, words)),
    {
      key: 'done',
      label: t('waves.state.done'),
      ...(state === 'done'
        ? { state: 'done', at: finishedAt }
        : { state: state === 'cancelled' || state === 'empty' ? 'skipped' : 'waiting' }),
    },
  ];
  return { phases, status: statusOf(rollout, words) };
}
