// The page frame of `@erp/ui/page-parts` with its texts from the catalog.
import { useTranslation } from '@erp/i18n';
import * as parts from '@erp/ui/page-parts';
import type { ComponentProps } from 'react';

export type { PageState } from '@erp/ui/page-parts';

function useTexts(): parts.PageFrameTexts {
  const { t } = useTranslation('common');
  return { loading: t('loading'), loadFailed: t('loadFailed'), tryAgain: t('tryAgain') };
}

export function PageStateView(props: Omit<ComponentProps<typeof parts.PageStateView>, 'texts'>) {
  return <parts.PageStateView {...props} texts={useTexts()} />;
}

export function PageFrame(props: Omit<ComponentProps<typeof parts.PageFrame>, 'texts'>) {
  return <parts.PageFrame {...props} texts={useTexts()} />;
}
