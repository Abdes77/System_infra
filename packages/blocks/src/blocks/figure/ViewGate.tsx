// The saved view of a board, chart or figure in the page: the settings the block is drawn with, or
// the text that stands in its place. Without the view nothing is asked, never the block without the
// view's filter.
import { useTranslation } from '@erp/i18n';
import { useMemo } from 'react';
import { useView } from '../../hooks.ts';
import type { WithView } from '../view.ts';
import type { ApplyView } from './query.ts';

export type Viewed<S> = WithView<S> | { problem: 'unavailable' };

export function useWithView<S extends { viewId?: string | undefined }, R extends S>(
  settings: S,
  apply: ApplyView<S, R>,
): Viewed<S | R> {
  const view = useView(settings.viewId ?? '');
  return useMemo(() => {
    if (settings.viewId === undefined) return { settings };
    return view ? apply(settings, view) : { problem: 'unavailable' };
  }, [settings, view, apply]);
}

/**
 * The block in place of its data: why it shows none. It is no error the reader can act on. A view
 * of another record type is the block's own "not available" (`mismatch`).
 */
export function ViewNotice({
  slot,
  id,
  problem,
  mismatch,
}: {
  slot: 'board-block' | 'chart-block' | 'figure-block';
  id: string;
  problem: 'unavailable' | 'mismatch' | 'too_complex';
  mismatch: string;
}) {
  const { t } = useTranslation('records');
  const state = { unavailable: 'unavailable', mismatch: undefined, too_complex: 'too-complex' };
  return (
    <section
      data-slot={slot}
      data-block-id={id}
      data-view-state={state[problem]}
      className="text-muted-foreground"
    >
      {problem === 'mismatch'
        ? mismatch
        : t(problem === 'unavailable' ? 'view.unavailable' : 'view.tooComplex')}
    </section>
  );
}
