// A part of the builder whose code loads when it is first drawn: a section when its tab is opened.
import { useTranslation } from '@erp/i18n';
import { type ComponentType, lazy, useEffect, useState } from 'react';

/**
 * The part behind `load`. When its code cannot be loaded, its place says so and the rest of the
 * builder stays; opening it again asks anew (`lazy` keeps what it was answered).
 */
export function lazySection<P extends object = object>(
  load: () => Promise<ComponentType<P>>,
): ComponentType<P> {
  const ask = () =>
    lazy(async (): Promise<{ default: ComponentType<P> }> => {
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

  return function LazySection(props: P) {
    const [Section] = useState(() => Current);
    return <Section {...props} />;
  };
}
