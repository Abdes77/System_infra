// A block's condition: the rules of `ExprEditor` and, beside them, the same condition written as a
// formula. It takes the props of `ExprEditor` and stands in its place. Without the formula tools
// (`useFormulaTools`) or without a known record type it is the `ExprEditor` alone.
import { text, useTranslation } from '@erp/i18n';
import { FIELD_TYPES } from '@erp/records/model';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { type SyntheticEvent, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { type FormulaCheckResult, LazyFormulaEditor } from '../formulas/LazyFormulaEditor.tsx';
import { formulaNames } from '../formulas/names.ts';
import { type FormulaTools, useFormulaTools } from '../formulas/tools.tsx';
import { typesOf } from '../schema-editor/model.ts';
import { useLookups, useTypeScope } from './context.tsx';
import { ExprEditor, type ExprEditorProps } from './ExprEditor.tsx';
import { parseExprText } from './expr-rules.ts';

/** Whether a condition, as JSON text, reads the field. */
const reads = (json: string | undefined, id: string) => json?.includes(`"field":"${id}"`) === true;

export function ExprWithFormula(props: ExprEditorProps) {
  const { t, i18n } = useTranslation('builder');
  const tools = useFormulaTools();
  const { recordTypes } = useLookups();
  const scope = useTypeScope();
  const type = recordTypes.find((r) => r.id === (props.typeId ?? scope));
  const [tab, setTab] = useState('rules');
  // The formula editor's code is loaded only once its tab is looked at; then the tab stays mounted.
  const [opened, setOpened] = useState(false);
  // Which of the two the person worked in last. The answer to a formula comes a while after its last
  // key: when the lines were edited meanwhile, it must not replace them.
  const last = useRef<'rules' | 'formula'>('formula');
  const worksIn = (where: 'rules' | 'formula') => ({
    onChangeCapture: () => {
      last.current = where;
    },
    onClickCapture: (event: SyntheticEvent) => {
      if ((event.target as Element).closest('button')) last.current = where;
    },
  });

  // Not offered: a field calculated when shown, which cannot be filtered, and a field of a type this
  // build has no operators for. The set stays the same object while the ids do: a new one would make
  // `ExprEditor` drop half-written lines.
  const read = [
    ...(props.omit ?? []),
    ...(type?.fields ?? [])
      .filter((f) => f.mode === 'read' || !Object.hasOwn(FIELD_TYPES, f.type))
      .map((f) => f.id),
  ].join(' ');
  const omit = useMemo(() => (read ? new Set(read.split(' ')) : undefined), [read]);
  // `ExprEditor` shows a condition on such a field as JSON, which holds only its id.
  const stored = JSON.stringify(props.value);
  const kept = (type?.fields ?? []).filter((f) => omit?.has(f.id) && reads(stored, f.id));
  const rules = (
    <>
      {kept.length > 0 ? (
        <p data-slot="expr-kept" className="mb-2 text-sm text-muted-foreground">
          {t('forms.expr.kept', {
            fields: kept.map((f) => text(f.name, i18n.language) || f.id).join(', '),
          })}
        </p>
      ) : null}
      <ExprEditor {...props} omit={omit} />
    </>
  );
  if (!tools || !type) return rules;

  return (
    <Tabs
      value={tab}
      dir={i18n.dir()}
      onValueChange={(next) => {
        setTab(next);
        if (next === 'formula') setOpened(true);
      }}
    >
      <TabsList aria-label={t('forms.expr.tabs')}>
        <TabsTrigger value="rules">{t('forms.expr.rules')}</TabsTrigger>
        <TabsTrigger value="formula">{t('forms.expr.formula')}</TabsTrigger>
      </TabsList>
      <TabsContent value="rules" forceMount hidden={tab !== 'rules'} {...worksIn('rules')}>
        {rules}
      </TabsContent>
      <TabsContent value="formula" forceMount hidden={tab !== 'formula'} {...worksIn('formula')}>
        {opened ? (
          <FormulaTab
            // Another record type has other names: the text starts empty.
            key={type.id}
            typeId={type.id}
            tools={tools}
            omit={omit}
            isSet={props.value !== undefined}
            onEdit={() => {
              last.current = 'formula';
            }}
            onChange={(expr) => {
              if (last.current === 'formula') props.onChange(expr);
            }}
          />
        ) : null}
      </TabsContent>
    </Tabs>
  );
}

function FormulaTab({
  typeId,
  tools,
  omit,
  isSet,
  onEdit,
  onChange,
}: {
  typeId: string;
  tools: FormulaTools;
  omit: ReadonlySet<string> | undefined;
  isSet: boolean;
  /** The text was changed, by a key or by a suggestion. */
  onEdit(): void;
  onChange: ExprEditorProps['onChange'];
}) {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const { store } = useBuilder();
  const [formula, setFormula] = useState('');
  const [refused, setRefused] = useState(false);

  const names = useMemo(() => {
    const types = typesOf(store.objects, new Set());
    const fields = types.find((r) => r.id === typeId)?.fields ?? [];
    const left = new Set(fields.filter((f) => omit?.has(f.id)).map((f) => f.key));
    return formulaNames(types, typeId, {
      cross: false,
      lang: i18n.language,
      systemLabel: (field) => tr(`list.system.${field}`, { defaultValue: field }),
    }).filter((n) => n.kind !== 'field' || !left.has(n.name));
  }, [store.objects, typeId, omit, i18n.language, tr]);

  function answer(result: FormulaCheckResult | null) {
    setRefused(false);
    if (!result?.ok) return;
    const json = JSON.stringify(result.expr);
    const parsed = json === undefined ? undefined : parseExprText(json);
    const offered = ![...(omit ?? [])].some((id) => reads(json, id));
    if (parsed && 'expr' in parsed && offered) onChange(parsed.expr);
    else setRefused(true);
  }

  return (
    <div data-slot="expr-formula" className="flex min-w-0 flex-col gap-2 text-sm">
      {isSet ? <p className="text-muted-foreground">{t('forms.expr.replaces')}</p> : null}
      <LazyFormulaEditor
        label={t('forms.expr.formulaLabel')}
        value={formula}
        onChange={(next) => {
          onEdit();
          setFormula(next);
        }}
        names={names}
        functions={tools.functions}
        check={(text) => tools.check({ typeId, formula: text, purpose: 'showWhen' })}
        onResult={answer}
      />
      <p role="status" className="text-destructive">
        {refused ? t('forms.expr.notCondition') : ''}
      </p>
    </div>
  );
}
