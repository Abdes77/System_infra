// A text per language with `{{ formula }}` placeholders: each language with its own problems, the
// values it names listed under it, and "Insert a value" at the cursor. The frame of the fields is
// the author text's too (`LanguageTexts`).
import { dirOf, type LocalizedText, useTranslation } from '@erp/i18n';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Textarea,
} from '@erp/ui';
import { parseTemplate, WORKFLOW_LIMITS, type WorkflowIssue } from '@erp/workflow';
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { useBuilder } from '../../context.tsx';
import { useLookups } from '../../forms/context.tsx';
import { ErrorList, Group, SmallButton, selectClass } from '../../forms/parts.tsx';
import { coveredAtFirst, issueText } from '../issue-text.ts';
import { useCheck } from '../use-workflow-check.ts';
import { useWorkflowEditor } from '../WorkflowEditor.tsx';
import {
  type WorkflowValue,
  workflowNameSchema,
  workflowNamesAt,
  workflowValues,
  workflowWords,
} from './names.ts';

export interface TemplateInputProps {
  label: string;
  value: LocalizedText;
  onChange(value: LocalizedText): void;
  /** The place of the text in the body; a language's problems are at `<path>.<language>`. */
  path: string;
  /** The step it is in: which names it may use. */
  stepId: string;
  multiline?: boolean | undefined;
  /**
   * One text in English under the field's own label, without languages; a text that already has
   * another language is shown with its languages.
   */
  single?: boolean | undefined;
  required?: boolean | undefined;
}

/** A value the text names, as listed under it. */
export interface NamedValue {
  text: string;
  wrong: boolean;
}

export interface LanguageTextsProps {
  label: string;
  value: LocalizedText;
  onChange(value: LocalizedText): void;
  path: string;
  multiline?: boolean | undefined;
  single?: boolean | undefined;
  required?: boolean | undefined;
  /** What a language's text shows: its problems in words and the values it names. */
  read(text: string, issues: readonly WorkflowIssue[]): { words: string[]; values: NamedValue[] };
  /**
   * The controls that put something at the cursor; `apply` puts the cursor behind it. `into` names
   * the text: its language, or the field's own label where there is one text only.
   */
  tools(into: string, insert: (what: string) => void, apply: () => boolean): ReactNode;
  /** True: `tools` is a menu, which calls `apply` when it has closed. */
  menu?: boolean;
}

export function LanguageTexts(props: LanguageTextsProps) {
  const { label, value, onChange, path } = props;
  const { t } = useTranslation(['builder', 'workflowEditor']);
  const { languages = ['en'] } = useLookups();
  const check = useCheck();
  const wholeId = useId();
  // An empty map shows one empty field, in the first language offered.
  const rows = Object.keys(value).length > 0 ? Object.keys(value) : [languages[0] ?? 'en'];
  const free = languages.filter((l) => !rows.includes(l));
  const whole = [...new Set(check.at(path).map((issue) => issueText(t as never, issue)))];
  if (props.single && Object.keys(value).every((lang) => lang === 'en')) {
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <ErrorList id={wholeId} errors={whole} />
        <LanguageRow
          {...props}
          lang="en"
          issues={check.at(`${path}.en`)}
          wholeId={whole.length > 0 ? wholeId : undefined}
          onRemove={undefined}
        />
      </div>
    );
  }
  return (
    <Group label={label} errors={[]}>
      <ErrorList id={wholeId} errors={whole} />
      {rows.map((lang) => (
        <LanguageRow
          key={lang}
          {...props}
          single={false}
          lang={lang}
          issues={check.at(`${path}.${lang}`)}
          wholeId={whole.length > 0 ? wholeId : undefined}
          onRemove={
            Object.keys(value).length > 1
              ? () => {
                  const { [lang]: _gone, ...rest } = value;
                  onChange(rest);
                }
              : undefined
          }
        />
      ))}
      {free.length > 0 ? (
        <select
          aria-label={t('builder:forms.addLanguage')}
          className={selectClass}
          value=""
          onChange={(e) => {
            if (e.target.value) onChange({ ...value, [e.target.value]: '' });
          }}
        >
          <option value="">{t('builder:forms.addLanguage')}</option>
          {free.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      ) : null}
    </Group>
  );
}

const WRAP = { overflowWrap: 'anywhere' } as const;
// The app's build has no class for this here (it reads the classes of `@erp/ui`).
const LANGUAGE = { width: 48, paddingBlockStart: 8 } as const;

function LanguageRow({
  lang,
  issues,
  wholeId,
  onRemove,
  value,
  onChange,
  multiline,
  read,
  tools,
  menu,
  label,
  single,
  required,
}: LanguageTextsProps & {
  lang: string;
  issues: readonly WorkflowIssue[];
  wholeId: string | undefined;
  onRemove: (() => void) | undefined;
}) {
  const { t } = useTranslation(['builder', 'workflowEditor']);
  const id = useId();
  const errorId = useId();
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  /** Whether the cursor was ever in the field: else a value goes to its end. */
  const visited = useRef(false);
  const caret = useRef<number | null>(null);
  const written = value[lang] ?? '';
  const { words, values } = read(written, issues);
  const invalid = words.length > 0 || wholeId !== undefined;
  const described = [wholeId, words.length > 0 ? errorId : undefined].filter(Boolean).join(' ');

  const insert = (what: string) => {
    const el = field.current;
    const from = visited.current ? (el?.selectionStart ?? written.length) : written.length;
    const to = visited.current ? (el?.selectionEnd ?? from) : from;
    caret.current = from + what.length;
    onChange({ ...value, [lang]: written.slice(0, from) + what + written.slice(to) });
  };
  const apply = () => {
    const at = caret.current;
    if (at === null) return false;
    caret.current = null;
    field.current?.focus();
    field.current?.setSelectionRange(at, at);
    return true;
  };
  // A button leaves the menu's part out: the cursor follows as soon as the text is there.
  useLayoutEffect(() => {
    if (!menu) apply();
  });

  const control = {
    id,
    ref: field,
    dir: dirOf(lang),
    value: written,
    'aria-label': single ? undefined : t('builder:forms.languageText', { lang }),
    'aria-required': required || undefined,
    'aria-invalid': invalid || undefined,
    'aria-describedby': described || undefined,
    onFocus: () => {
      visited.current = true;
    },
    onChange: (e: { target: { value: string } }) => onChange({ ...value, [lang]: e.target.value }),
  };
  return (
    <div data-slot="language-text" data-lang={lang} className="flex min-w-0 flex-col gap-1.5">
      {single ? (
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
      ) : null}
      <div className="flex items-start gap-2">
        {single ? null : (
          <label htmlFor={id} className="shrink-0 text-sm text-muted-foreground" style={LANGUAGE}>
            {lang}
          </label>
        )}
        {multiline ? <Textarea {...control} className="min-h-24" /> : <Input {...control} />}
        {onRemove ? (
          <SmallButton label={t('builder:forms.removeLanguage', { lang })} onClick={onRemove}>
            {t('builder:forms.removeShort')}
          </SmallButton>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">{tools(single ? label : lang, insert, apply)}</div>
      <ErrorList id={errorId} errors={words} />
      {values.length > 0 ? (
        <div data-slot="named-values" className="text-sm">
          <p className="m-0 text-muted-foreground">{t('workflowEditor:inputs.found')}</p>
          <ul className="m-0 flex flex-col gap-1">
            {values.map((v, index) => (
              <li
                key={index}
                data-wrong={v.wrong || undefined}
                className={v.wrong ? 'text-destructive' : undefined}
              >
                <code dir="ltr" style={WRAP}>
                  {v.text}
                </code>
                {v.wrong ? ` ${t('workflowEditor:inputs.wrong')}` : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function TemplateInput({ stepId, ...props }: TemplateInputProps) {
  const { t, i18n } = useTranslation(['workflowEditor', 'records']);
  const { store } = useBuilder();
  const { body } = useWorkflowEditor();

  const read: LanguageTextsProps['read'] = (written, issues) => {
    const parsed = parseTemplate(written);
    const words = issues
      // A text that does not split is said below, with which of its limits it is.
      .filter((issue) => parsed.ok || issue.code !== 'invalid_template')
      .map((issue) => issueText(t as never, issue, coveredAtFirst(issue, written)));
    let values: NamedValue[];
    if (parsed.ok) {
      values = parsed.parts.flatMap((part) =>
        typeof part === 'string'
          ? []
          : [
              {
                text: part.formula,
                // Only where the text the problem is about still stands.
                wrong: issues.some(
                  (i) =>
                    i.from !== undefined &&
                    i.from >= part.from &&
                    (i.to ?? i.from) <= part.to &&
                    written.slice(i.from, i.to) === coveredAtFirst(i, written),
                ),
              },
            ],
      );
    } else {
      values = parsed.issues.map((issue) => {
        const covered = written.slice(issue.from, issue.to);
        // Positions from `{{` are of a placeholder that is open or empty; else of its formula.
        words.push(
          covered.startsWith('{{')
            ? issueText(t as never, issue)
            : [...covered].length > WORKFLOW_LIMITS.formulaChars
              ? t('workflowEditor:inputs.tooLong', { max: WORKFLOW_LIMITS.formulaChars })
              : t('workflowEditor:inputs.tooMany', {
                  max: WORKFLOW_LIMITS.templatePlaceholders,
                }),
        );
        return { text: covered, wrong: true };
      });
    }
    return { words: [...new Set(words)], values };
  };

  const offered = () => {
    const schema = workflowNameSchema(store.objects, workflowWords(t));
    return workflowValues(workflowNamesAt(body, stepId, schema, i18n.language));
  };

  return (
    <LanguageTexts
      {...props}
      read={read}
      menu
      tools={(into, insert, apply) => (
        <InsertMenu into={into} offered={offered} insert={insert} apply={apply} />
      )}
    />
  );
}

function InsertMenu({
  into,
  offered,
  insert,
  apply,
}: {
  into: string;
  offered(): WorkflowValue[];
  insert(what: string): void;
  apply(): boolean;
}) {
  const { t } = useTranslation('workflowEditor');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="insert-value"
          aria-label={t('inputs.insertInto', { lang: into })}
        >
          {t('inputs.insert')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(e) => {
          if (apply()) e.preventDefault();
        }}
      >
        <Values offered={offered} insert={insert} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Read only while the menu is open. */
function Values({ offered, insert }: { offered(): WorkflowValue[]; insert(what: string): void }) {
  const { t } = useTranslation('workflowEditor');
  const values = offered();
  if (values.length === 0) {
    return <DropdownMenuItem disabled>{t('inputs.noValues')}</DropdownMenuItem>;
  }
  return values.map((v) => (
    <DropdownMenuItem key={v.path} onSelect={() => insert(`{{ ${v.path} }}`)}>
      <span>{v.labels.join(' / ')}</span>
      <code dir="ltr" className="ms-auto text-muted-foreground">
        {v.path}
      </code>
    </DropdownMenuItem>
  ));
}
