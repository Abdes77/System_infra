// A section of the builder whose code loads when its tab is first opened.
import { useTranslation } from '@erp/i18n';
import { type ComponentType, lazy, useEffect, useState } from 'react';

/**
 * The section behind `load`. When its code cannot be loaded the tab says so and the rest of the
 * builder stays; opening the tab again asks anew (`lazy` keeps what it was answered).
 */
export function lazySection(load: () => Promise<ComponentType>): ComponentType {
  const ask = () =>
    lazy(async () => {
      try {
        return { default: await load() };
      } catch {
        return { default: NotLoaded };
      }
    });
  let Current = ask();

  function NotLoaded() {
    const { t } = useTranslation('common');
    // Only once it is drawn: a new `lazy` before that would load, fail and load without end.
    useEffect(() => {
      Current = ask();
    }, []);
    return (
      <p role="alert" data-slot="section-not-loaded" className="m-0 text-sm text-destructive">
        {t('serviceUnavailable')}
      </p>
    );
  }

  return function LazySection() {
    const [Section] = useState(() => Current);
    return <Section />;
  };
}
