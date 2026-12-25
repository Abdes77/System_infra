// The inside of one opened panel: loading, failed or shown. A failed load and an error while the
// panel is drawn both end here, so the other tabs go on working.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton } from '@erp/ui';
import { Component, type ErrorInfo, type ReactNode, Suspense, useEffect, useState } from 'react';
import type { PanelRecord, RecordPanel } from '../../panels.ts';
import { loadedPanel, loadPanel, nameOf, type PanelComponent } from './load.ts';

export function PanelLoading() {
  const { t } = useTranslation('records');
  return (
    <div data-slot="panel-loading" aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">{t('module_panels.loading')}</span>
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}

function PanelFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation('records');
  return (
    <div data-slot="panel-failed" className="flex flex-col items-start gap-2 text-sm">
      <p role="alert">{t('module_panels.failed')}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t('module_panels.retry')}
      </Button>
    </div>
  );
}

interface CatchProps {
  panel: RecordPanel;
  failed: ReactNode;
  children: ReactNode;
}

class PanelErrorBoundary extends Component<CatchProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    // Without the message: a panel's error may quote the values of its record.
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`${nameOf(this.props.panel)} failed while drawn: ${kind}`, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.failed : this.props.children;
  }
}

interface PanelProps {
  panel: RecordPanel;
  record: PanelRecord;
}

function LoadedPanel({ panel, record, failed }: PanelProps & { failed: ReactNode }) {
  // The component sits in an object: a bare function would be taken for a state updater.
  const [state, setState] = useState<{ Shown?: PanelComponent | undefined; failed: boolean }>(
    () => ({ Shown: loadedPanel(panel), failed: false }),
  );
  const { Shown } = state;
  const missing = Shown === undefined;
  useEffect(() => {
    if (!missing) return;
    let here = true;
    loadPanel(panel).then(
      (found) => here && setState({ Shown: found, failed: false }),
      () => here && setState({ failed: true }),
    );
    return () => {
      here = false;
    };
  }, [panel, missing]);
  if (state.failed) return failed;
  if (!Shown) return <PanelLoading />;
  return (
    <Suspense fallback={<PanelLoading />}>
      <Shown typeId={record.typeId} recordId={record.recordId} />
    </Suspense>
  );
}

/** One panel for one record; the caller gives it a key of both. `onRetry` moves the focus. */
export function PanelBody({ panel, record, onRetry }: PanelProps & { onRetry: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const failed = (
    <PanelFailed
      onRetry={() => {
        onRetry();
        setAttempt((n) => n + 1);
      }}
    />
  );
  return (
    <PanelErrorBoundary key={attempt} panel={panel} failed={failed}>
      <LoadedPanel panel={panel} record={record} failed={failed} />
    </PanelErrorBoundary>
  );
}
