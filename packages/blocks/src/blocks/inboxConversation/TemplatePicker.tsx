// The approved messages of a WhatsApp conversation whose window is closed (QU17.14): the search,
// and the form of the chosen one. It stands where the text box stands; the text typed there stays
// in the draft. The choice and its values are kept in the draft as well.
import { useTranslation } from '@erp/i18n';
import { Command, CommandInput, CommandItem, CommandList } from '@erp/ui';
import {
  type ComponentProps,
  type KeyboardEvent,
  type RefObject,
  useId,
  useRef,
  useState,
} from 'react';
import { ChosenIcon } from '../../icons.ts';
import type { InboxDraft, InboxReplyOptions, InboxTemplate } from '../../inbox.ts';
import { useFocusLost } from './reply-context.ts';
import { TemplateForm } from './TemplateForm.tsx';
import {
  chosenTemplate,
  isSamePress,
  languageName,
  searchTemplates,
  type TemplateOption,
  type TemplateValues,
  templateId,
} from './template-model.ts';

interface TemplatePickerProps {
  options: Pick<InboxReplyOptions, 'templates' | 'templatesCut' | 'templatesUnbound'>;
  kept: InboxDraft['template'];
  /** The values of templates that were refused while another one was chosen. */
  returned: InboxDraft['returned'];
  keep(template: InboxDraft['template']): void;
  onSend(template: InboxTemplate): void;
  /** A text was typed before the window closed: it stays. */
  hasText: boolean;
  /** The search field, while there is one. */
  search: RefObject<HTMLInputElement | null>;
  /** The sentences at the box, for a screen reader on the search field. */
  describedBy: string;
  /** Told when the picker, or its list, is taken away while the focus is in it. */
  onLost(): void;
}

/** A sentence of the picker. */
function Line(props: ComponentProps<'p'>) {
  return <p className="text-sm text-muted-foreground" {...props} />;
}

/**
 * The list scrolls to its highlighted item by `scrollIntoView`, also on opening, which would move
 * the page to it. Here only the list scrolls: opening a lead never moves the page.
 */
function keepInList(item: HTMLElement | null): void {
  if (!item) return;
  item.scrollIntoView = () => {
    const list = item.closest<HTMLElement>('[role="listbox"]');
    if (!list) return;
    const view = list.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < view.top) list.scrollTop -= view.top - row.top;
    else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom;
  };
}

/** The templates that meet the search, in a list that the arrow keys walk. */
function Search({
  templates,
  chosen,
  onChoose,
  onKey,
  search,
  describedBy,
  onLost,
}: {
  templates: readonly TemplateOption[];
  chosen: string | null;
  onChoose(template: TemplateOption): void;
  onKey(event: KeyboardEvent): void;
} & Pick<TemplatePickerProps, 'search' | 'describedBy' | 'onLost'>) {
  const { t, i18n } = useTranslation('inbox');
  const [query, setQuery] = useState('');
  const found = searchTemplates(templates, query);
  const root = useRef<HTMLDivElement>(null);
  useFocusLost(root, onLost);
  return (
    <div ref={root} className="min-w-0">
      <Command
        label={t('templates.search')}
        shouldFilter={false}
        // Ctrl with K, N, P and J stays the browser's and the app's.
        vimBindings={false}
        onKeyDown={onKey}
        className="h-auto rounded-[8px] border border-border focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 max-md:**:data-[slot=command-input-wrapper]:h-11"
      >
        <CommandInput
          ref={search}
          value={query}
          onValueChange={setQuery}
          placeholder={t('templates.search')}
          aria-describedby={describedBy}
          className="text-base max-md:h-11 md:text-sm"
        />
        <CommandList label={t('templates.title')} className="max-h-[320px]">
          {found.map((template) => {
            const id = templateId(template);
            return (
              <CommandItem
                key={id}
                ref={keepInList}
                value={id}
                aria-current={id === chosen ? 'true' : undefined}
                onSelect={() => onChoose(template)}
                className="m-1 min-h-9 flex-wrap gap-x-2 aria-[current=true]:font-semibold max-md:min-h-11"
              >
                <span dir="auto" className="min-w-0 wrap-anywhere">
                  {template.name}
                </span>{' '}
                <span>{languageName(template.language, i18n.language)}</span>
                {id === chosen ? <ChosenIcon aria-hidden="true" className="ms-auto" /> : null}
              </CommandItem>
            );
          })}
        </CommandList>
      </Command>
      <p role="status" className="text-sm text-muted-foreground not-empty:pt-2">
        {found.length === 0 ? t('templates.none') : null}
      </p>
    </div>
  );
}

export function TemplatePicker(props: TemplatePickerProps) {
  const { options, kept, returned, keep, onSend, hasText, search, describedBy, onLost } = props;
  const { templates, templatesCut, templatesUnbound } = options;
  const { t } = useTranslation('inbox');
  const chosen = chosenTemplate(templates, kept);
  const [choices, setChoices] = useState(0);
  const wanted = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  useFocusLost(root, onLost);
  const titleId = useId();

  // What was typed for the others: a slip in the list takes nothing away.
  const typed = useRef(new Map<string, TemplateValues>());
  // When a template was last chosen or sent.
  const pressedAt = useRef(0);
  const onKey = (event: KeyboardEvent) => {
    if (isSamePress(event, pressedAt.current, Date.now())) event.preventDefault();
  };

  const choose = (template: TemplateOption) => {
    const { name, language } = template;
    if (template !== chosen) {
      const id = templateId(template);
      if (kept) typed.current.set(templateId(kept), kept.values);
      const values = typed.current.get(id) ?? returned?.find((r) => templateId(r) === id)?.values;
      keep({ name, language, values: { ...values } });
      typed.current.delete(id);
    }
    pressedAt.current = Date.now();
    wanted.current = true;
    setChoices((n) => n + 1);
  };
  const nothing = templatesUnbound
    ? 'templates.unbound'
    : templates.length === 0
      ? 'templates.noApproved'
      : null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form.
    <div
      ref={root}
      data-slot="inbox-templates"
      role="group"
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-3"
    >
      <p id={titleId} className="text-sm font-semibold">
        {t('templates.title')}
      </p>
      {nothing ? (
        <Line role="status">{t(nothing)}</Line>
      ) : (
        <>
          <Search
            templates={templates}
            chosen={chosen ? templateId(chosen) : null}
            onChoose={choose}
            onKey={onKey}
            search={search}
            describedBy={describedBy}
            onLost={onLost}
          />
          {templatesCut ? <Line>{t('templates.cut')}</Line> : null}
          {chosen ? (
            <TemplateForm
              key={templateId(chosen)}
              template={chosen}
              values={kept?.values ?? {}}
              onChange={(values) =>
                keep({ name: chosen.name, language: chosen.language, values: { ...values } })
              }
              onSend={(filled) => {
                pressedAt.current = Date.now();
                onSend(filled);
              }}
              onKey={onKey}
              wanted={wanted}
              choices={choices}
              search={search}
            />
          ) : (
            <Line>{t('templates.choose')}</Line>
          )}
        </>
      )}
      {hasText ? <Line>{t('templates.kept')}</Line> : null}
    </div>
  );
}
