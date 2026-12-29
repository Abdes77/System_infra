// The filter of a view (QU05.54, .55, .60): TUI02's condition editor over the fields of the view's
// record type. It never makes an expression itself: the editor's answer goes to the caller as it
// is, and an `incomplete` one has none, so a view is never stored with a part of its filter.
// It offers only the fields the person may see; a stored line on another one is kept in words.
import { BlockRuntimeContext, useMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Button } from '@erp/ui';
import {
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ConditionEditor } from '../condition/ConditionEditor.tsx';
import type { ConditionChange } from '../condition/types.ts';
import { useBuilder } from '../context.tsx';
import type { ShownTypes } from '../formulas/shown.ts';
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
  /** The fields the person may be offered (`useShown` of the record type). */
  shown: ShownTypes;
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

export function ViewFilter(props: ViewFilterProps): ReactNode {
  const { t } = useTranslation(['common', 'builder']);
  const { types, failed, again } = props.shown;
  const box = useRef<HTMLDivElement>(null);
  // "Try again" is gone once there is an answer: the focus goes to what came in its place, unless
  // the person has gone on elsewhere meanwhile.
  const pressed = useRef(false);
  useEffect(() => {
    if (failed || !types || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    box.current?.querySelector<HTMLElement>('button, select, input, textarea')?.focus();
  }, [failed, types]);
  // Another list makes the editor start again, without the lines only begun, and the caller would
  // not hear of it: it waits until no line is unfinished.
  const [held] = useState(() => ({ begun: false, fields: new Set<string>() }));
  // Drawn with the fields at once, for the same reason.
  if (!types) return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
  if (failed) {
    return (
      <div data-slot="view-filter-failed" className="flex flex-col items-start gap-2 text-sm">
        <p role="alert" className="m-0 text-destructive">
          {t('serviceUnavailable')}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            pressed.current = true;
            again();
          }}
        >
          {t('builder:condition.tryAgain')}
        </Button>
      </div>
    );
  }
  if (!held.begun) {
    held.fields = new Set(types.find((x) => x.id === props.typeId)?.fields.map((f) => f.id));
  }
  return (
    <div ref={box} className="contents">
      <Filter
        {...props}
        offered={held.fields}
        onChange={(change) => {
          held.begun = change.status === 'incomplete';
          props.onChange(change);
        }}
      />
    </div>
  );
}

function Filter({
  typeId,
  value,
  onChange,
  errors,
  offered,
}: Omit<ViewFilterProps, 'shown'> & { offered: ReadonlySet<string> }) {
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
  const own = { ...type, fields: type.fields.filter((f) => offered.has(f.id)) };
  const hasMoney = own.fields.some((f) => f.type === 'money' && f.mode !== 'read');

  const variables = viewFilterVariables([...seen.current], undefined, translate);
  const fields = viewFilterFields(own, translate, lang).map((field) =>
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
