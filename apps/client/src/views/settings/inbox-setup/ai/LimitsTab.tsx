// What the AI may and may not say (`guardrails`). Also the list of short texts, which the "More"
// tab uses for its stop and start words.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { mayOpen } from '../parts/access';
import { ActionButton } from '../parts/action-button';
import { useErrorText } from '../parts/error-text';
import { ChoiceField, KeptNote, type TabProps, TextField, useFocusSoon } from './fields';
import type { EditedKey } from './form';

/** The knowledge page in the table of the setup pages, which alone names the addresses. */
const KNOWLEDGE_PAGE = 'channels:menu.knowledge';

/**
 * A list of short texts, typed one at a time (Enter, "Add" or leaving the input) or pasted as
 * lines. The server decides what an entry may be: its refusal stands at the entry it names.
 */
export function ListField({
  of,
  name,
  label,
  help,
  addLabel,
  max,
  min = 0,
  maxLength,
  normalize = (text) => text.trim(),
}: {
  of: TabProps;
  name: EditedKey;
  label: string;
  help: string;
  addLabel: string;
  max: number;
  min?: number;
  maxLength: number;
  normalize?: (text: string) => string;
}) {
  const { t } = useTranslation('channels');
  const errorText = useErrorText();
  const id = useId();
  const focusSoon = useFocusSoon();
  const [draft, setDraft] = useState('');
  const items = (of.form.values[name] ?? []) as string[];
  const readOnly = of.readOnlyId !== undefined;
  const full = items.length >= max;
  const last = min > 0 && items.length <= min;
  const path = `settings.${name}`;
  const refusals = of.refusalsUnder(name);
  const atItem = (i: number) => refusals.find((refusal) => refusal.path === `${path}.${i}`);
  const atList = refusals.filter(
    (refusal) => !items.some((_, i) => refusal.path === `${path}.${i}`),
  );
  const errorIds = [
    ...items.flatMap((_, i) => (atItem(i) ? [`${id}-item-${i}`] : [])),
    ...(atList.length > 0 ? [`${id}-list`] : []),
  ];

  const add = (texts: readonly string[]) => {
    const added = texts.map(normalize).filter((text) => text !== '');
    if (added.length > 0) of.edit(name, [...items, ...added]);
    setDraft('');
  };
  const addDraft = () => {
    if (!readOnly && !full) add([draft]);
  };
  const remove = (i: number) => {
    of.edit(
      name,
      items.filter((_, at) => at !== i),
    );
    const next = Math.min(i, items.length - 2);
    focusSoon(next < 0 ? `[data-entry="${name}"]` : `[data-remove-item="${name}.${next}"]`);
  };

  return (
    <fieldset data-setting={name} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-semibold">{label}</legend>
      <p id={`${id}-help`} className="m-0 text-[13px] text-muted-foreground">
        {help}
      </p>
      {items.length === 0 ? (
        <p data-slot="no-entries" className="m-0 text-sm text-muted-foreground">
          {t('limits.list.empty')}
        </p>
      ) : (
        <ul aria-label={label} className="m-0 flex list-none flex-wrap gap-2 p-0">
          {items.map((item, i) => {
            const refusal = atItem(i);
            return (
              // Two entries can be equal until the server refuses the second.
              <li key={i} data-item={i} className="flex min-w-0 max-w-full flex-col gap-1">
                <span className="flex items-center gap-1 rounded-md border ps-3">
                  <span dir="auto" className="min-w-0 text-sm break-all">
                    {item}
                  </span>
                  <ActionButton
                    variant="ghost"
                    size="sm"
                    className="max-md:size-11"
                    data-remove-item={`${name}.${i}`}
                    aria-label={t('limits.list.remove', { item })}
                    offBecause={of.readOnlyId ?? (last ? `${id}-last` : undefined)}
                    onClick={() => remove(i)}
                  >
                    <span aria-hidden="true">×</span>
                  </ActionButton>
                </span>
                {refusal ? (
                  <span
                    id={`${id}-item-${i}`}
                    role="alert"
                    className="text-[13px] text-destructive"
                  >
                    {errorText(refusal.code, path)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {last ? (
        <span id={`${id}-last`} className="text-[13px] text-muted-foreground">
          {t('limits.list.last')}
        </span>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          data-entry={name}
          aria-label={addLabel}
          aria-describedby={[...errorIds, `${id}-help`].join(' ')}
          aria-invalid={errorIds.length > 0 || undefined}
          autoComplete="off"
          dir="auto"
          maxLength={maxLength}
          className="min-w-0 max-w-64 max-md:h-11"
          readOnly={readOnly}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          // What is typed and left is not lost: it becomes an entry. Going to another window is not
          // leaving: the input is still the active one, and what stands in it may be half typed.
          onBlur={(event) => {
            if (document.activeElement !== event.currentTarget) addDraft();
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            addDraft();
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text');
            if (readOnly || !/[\r\n]/.test(pasted)) return;
            event.preventDefault();
            const { selectionStart, selectionEnd } = event.currentTarget;
            const whole =
              draft.slice(0, selectionStart ?? draft.length) +
              pasted +
              draft.slice(selectionEnd ?? draft.length);
            add(whole.split(/[\r\n]+/));
          }}
        />
        <ActionButton
          variant="outline"
          data-add={name}
          offBecause={of.readOnlyId ?? (full ? `${id}-full` : undefined)}
          onClick={addDraft}
        >
          {t('limits.list.add')}
        </ActionButton>
        {full ? (
          <span id={`${id}-full`} className="text-[13px] text-muted-foreground">
            {t('limits.list.full', { max })}
          </span>
        ) : null}
      </div>
      {atList.length > 0 ? (
        <div id={`${id}-list`}>
          {atList.map(({ code, path: at }) => (
            <p key={`${at}-${code}`} role="alert" className="m-0 text-[13px] text-destructive">
              {errorText(code, at)}
            </p>
          ))}
        </div>
      ) : null}
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name={name} />
      </div>
    </fieldset>
  );
}

export function LimitsTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const knowledge = props.me.features.includes('knowledge.core');
  const page = props.pages.find(({ labelKey }) => labelKey === KNOWLEDGE_PAGE);
  const choice = (key: string, values: readonly string[]) => ({
    of: props,
    label: t(`limits.${key}.label`),
    choices: values.map((value) => ({
      value,
      label: t(`limits.${key}.${value}.label`),
      help: t(`limits.${key}.${value}.help`),
    })),
  });
  const list = (key: string) => ({
    of: props,
    label: t(`limits.${key}.label`),
    help: t(`limits.${key}.help`),
    addLabel: t(`limits.${key}.add`),
    max: 40,
  });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <ChoiceField
        name="guardrails.unknownAnswer"
        {...choice('unknownAnswer', ['team_will_confirm', 'offer_handoff'])}
      />
      <ListField name="guardrails.forbiddenTopics" {...list('forbiddenTopics')} maxLength={120} />
      <ChoiceField
        name="guardrails.competitors"
        {...choice('competitors', ['no_comment', 'differentiators_only'])}
      />
      <ChoiceField
        name="guardrails.diyAdvice"
        {...choice('diyAdvice', ['none', 'safe_first_steps'])}
      />
      <ListField
        name="guardrails.allowedLinkDomains"
        {...list('allowedLinkDomains')}
        maxLength={253}
        normalize={(text) => text.trim().toLowerCase()}
      />
      <div className="flex flex-col gap-2">
        <ChoiceField
          name="guardrails.claimsNeedKnowledge"
          {...choice('claimsNeedKnowledge', ['knowledge_only', 'never_discuss'])}
        />
        <p data-slot="what-ai-knows" className="m-0 text-[13px] text-muted-foreground">
          {t(`limits.knows.${knowledge ? 'withKnowledge' : 'without'}`)}
        </p>
        {knowledge && page && mayOpen(props.me, page) ? (
          <Link
            to={page.path}
            data-slot="knowledge-link"
            className="inline-flex items-center self-start text-sm font-semibold text-primary underline-offset-4 hover:underline max-md:min-h-11"
          >
            {t('limits.knows.link')}
          </Link>
        ) : null}
      </div>
      <TextField
        of={props}
        name="guardrails.extraRules"
        label={t('limits.extraRules.label')}
        help={t('limits.extraRules.help')}
        optional
        rows={5}
        maxLength={1500}
      />
    </div>
  );
}
