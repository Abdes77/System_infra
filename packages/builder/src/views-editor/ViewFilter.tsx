// The filter of a view (QU05.54, .55, .60): TUI02's condition editor over the fields of the view's
// record type. It never makes an expression itself: the editor's answer goes to the caller as it
// is, and an `incomplete` one has none, so a view is never stored with a part of its filter.
import { BlockRuntimeContext, useMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { type ReactNode, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ConditionEditor } from '../condition/ConditionEditor.tsx';
import type { ConditionChange } from '../condition/types.ts';
import { useBuilder } from '../context.tsx';
import { draftModes, lookupsOf } from '../page-editor/lookups.ts';
import {
  pageParamsIn,
  viewFilterFields,
  viewFilterNames,
  viewFilterVariables,
} from './condition.ts';

export interface ViewFilterProps {
  typeId: string;
  value: Expr | undefined;
  onChange(change: ConditionChange): void;
  errors?: readonly string[] | undefined;
}

/** Asks for the money context, as a form does, and hands on the answer once there is one. */
function MoneyWatch({ report }: { report(currency: string | undefined): void }) {
  const { status, context } = useMoney();
  const currency = context?.baseCurrency;
  // Before the paint, so that an answer that is here already stands from the start.
  useLayoutEffect(() => {
    if (currency !== undefined || status !== 'loading') report(currency);
  }, [status, currency, report]);
  return null;
}

export function ViewFilter({ typeId, value, onChange, errors }: ViewFilterProps): ReactNode {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const { store } = useBuilder();
  const lang = i18n.language;
  const translate = (key: string, values?: Record<string, unknown>) => String(t(key, values ?? {}));

  const type = useMemo(() => {
    const { recordTypes } = lookupsOf(store.objects, { modes: draftModes(store.state) });
    return recordTypes.find((r) => r.id === typeId) ?? { id: typeId, name: {}, fields: [] };
  }, [store.objects, store.state, typeId]);

  // A parameter seen once stays offered: a change of the list would make the editor start again,
  // and the lines only begun would be gone.
  const seen = useRef(new Set<string>());
  for (const page of store.pages) {
    for (const param of page.body.params) seen.current.add(param.name);
  }
  // Not those of a filter this editor just handed on: a name being written into the text would
  // close the text after its first letter.
  const [shown] = useState(() => ({ key: '', own: '' }));
  const key = JSON.stringify(value) ?? '';
  if (key !== shown.key) {
    if (key !== shown.own) for (const name of pageParamsIn(value)) seen.current.add(name);
    shown.key = key;
  }

  // The currency of an amount typed without one: the workspace's base currency, never a guess.
  // It is settled once, by the answer or by the first edit before it: a later change would make
  // the editor start again. `undefined`: an amount needs its currency typed.
  const [money, setMoney] = useState<{ currency: string | undefined }>();
  const [report] = useState(
    () => (currency: string | undefined) => setMoney((held) => held ?? { currency }),
  );
  // Outside a page's runtime (the staff's editors) there is nobody to ask.
  const runtime = useContext(BlockRuntimeContext);
  const currency = money?.currency;
  const hasMoney = type.fields.some((f) => f.type === 'money' && f.mode !== 'read');

  const variables = viewFilterVariables([...seen.current], undefined, translate);
  const fields = viewFilterFields(type, translate, lang).map((field) =>
    field.type === 'money' && currency ? { ...field, options: [{ id: currency }] } : field,
  );

  return (
    <div
      data-slot="view-filter"
      className="flex min-w-0 flex-col gap-2"
      // "Edit as text" is an edit the editor does not tell of: an answer after it would close the text.
      onClickCapture={(e) => {
        if ((e.target as Element).closest('[data-slot="condition-kept"] button')) report(currency);
      }}
    >
      {hasMoney && money === undefined && runtime?.useMoney ? <MoneyWatch report={report} /> : null}
      <ConditionEditor
        value={value}
        onChange={(change) => {
          report(currency);
          if (change.status === 'complete') shown.own = JSON.stringify(change.value);
          onChange(change);
        }}
        fields={fields}
        variables={variables}
        names={viewFilterNames(type, variables, translate, lang)}
        label={tr('list.settings.filter')}
        errors={errors}
      />
      {hasMoney && !currency ? (
        <p data-slot="view-filter-currency" className="text-sm text-muted-foreground">
          {t('forms.amountNeedsCurrency')}
        </p>
      ) : null}
    </div>
  );
}
