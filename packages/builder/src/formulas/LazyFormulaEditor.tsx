// The formula editor of `@erp/ui`, loaded when it is first drawn. This file is the only one of the
// builder that names `@erp/ui/formula-editor`, so none of its code comes with the builder; its
// types are handed on from here.
import { useTranslation } from '@erp/i18n';
import type { FormulaEditorProps } from '@erp/ui/formula-editor';
import { lazy, Suspense } from 'react';

export type {
  FormulaCheckResult,
  FormulaEditorProps,
  FormulaFunction,
  FormulaIssueView,
  FormulaName,
} from '@erp/ui/formula-editor';

const FormulaEditor = lazy(async () => ({
  default: (await import('@erp/ui/formula-editor')).FormulaEditor,
}));

export function LazyFormulaEditor(props: FormulaEditorProps) {
  const { t } = useTranslation('common');
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">{t('loading')}</p>}>
      <FormulaEditor {...props} />
    </Suspense>
  );
}
