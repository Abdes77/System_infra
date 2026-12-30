// The formula editor of `@erp/ui`, loaded when it is first drawn. This file is the only one of the
// builder that names `@erp/ui/formula-editor`, so none of its code comes with the builder; its
// types are handed on from here.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { FormulaEditorProps } from '@erp/ui/formula-editor';
import { type ComponentType, lazy, Suspense, useEffect, useRef, useState } from 'react';

export type {
  FormulaCheckResult,
  FormulaEditorProps,
  FormulaFunction,
  FormulaIssueView,
  FormulaName,
} from '@erp/ui/formula-editor';

type EditorProps = FormulaEditorProps & {
  /** Whether loading was tried again already. */
  tried: boolean;
  again(): void;
};

/** What is drawn when the editor's chunk cannot be loaded: the form around it stays. */
function NotLoaded({ tried, again }: EditorProps) {
  const { t } = useTranslation('formula');
  return (
    <div data-slot="formula-not-loaded" className="flex flex-col items-start gap-1.5">
      <p role="alert" className="m-0 text-sm text-destructive">
        {/* Trying again cannot help when the build changed under the page, or in a browser that
            keeps a failed import: only loading the page anew does, and that empties the form. */}
        {t(tried ? 'editor.loadFailedAgain' : 'editor.loadFailed')}
      </p>
      <Button type="button" size="sm" variant="outline" onClick={again}>
        {t('editor.loadAgain')}
      </Button>
    </div>
  );
}

const load = () =>
  lazy(async (): Promise<{ default: ComponentType<EditorProps> }> => {
    try {
      const { FormulaEditor: Loaded } = await import('@erp/ui/formula-editor');
      return { default: ({ tried: _tried, again: _again, ...props }) => <Loaded {...props} /> };
    } catch {
      // `lazy` keeps what it was answered: the next editor asks anew with another one.
      FormulaEditor = load();
      return { default: NotLoaded };
    }
  });
let FormulaEditor = load();

/** Calls `onArrived` when what stands beside it inside the same `Suspense` is drawn. */
function Arrived({ onArrived }: { onArrived(): void }) {
  const call = useRef(onArrived);
  useEffect(() => call.current(), []);
  return null;
}

export function LazyFormulaEditor(props: FormulaEditorProps) {
  const { t } = useTranslation('common');
  const [{ Editor, tries }, setState] = useState(() => ({ Editor: FormulaEditor, tries: 0 }));
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} className="contents">
      <Suspense fallback={<p className="text-sm text-muted-foreground">{t('loading')}</p>}>
        <Editor
          {...props}
          tried={tries > 0}
          again={() => setState((s) => ({ Editor: FormulaEditor, tries: s.tries + 1 }))}
        />
        {tries > 0 ? (
          <Arrived
            key={tries}
            onArrived={() => {
              // The pressed button is gone: the focus goes to what came in its place, unless the
              // person has gone on elsewhere meanwhile.
              if (document.activeElement && document.activeElement !== document.body) return;
              box.current?.querySelector<HTMLElement>('textarea, button')?.focus();
            }}
          />
        ) : null}
      </Suspense>
    </div>
  );
}
