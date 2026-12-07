// A language map (`LocalizedText`): one text per language, one line each or, for Markdown, a text
// area each. Languages are added from the list the caller offers.
import { useTranslation } from '@erp/i18n';
import { Input, Textarea } from '@erp/ui';
import { useId } from 'react';
import { useLookups } from './context.tsx';
import { Group, SmallButton, selectClass } from './parts.tsx';

export interface LocalizedTextEditorProps {
  label?: string | undefined;
  value: Record<string, string> | undefined;
  onChange(value: Record<string, string>): void;
  /** Edit each language as Markdown (a text area). */
  markdown?: boolean;
  errors?: readonly string[];
}

export function LocalizedTextEditor({
  label,
  value,
  onChange,
  markdown = false,
  errors = [],
}: LocalizedTextEditorProps) {
  const { t } = useTranslation('builder');
  const { languages = ['en'] } = useLookups();
  const base = useId();
  const map = value ?? {};
  // An empty map shows one empty row, in the first language the caller offers.
  const rows = Object.keys(map).length > 0 ? Object.keys(map) : [languages[0] ?? 'en'];
  const free = languages.filter((l) => !rows.includes(l));
  const set = (lang: string, text: string) => onChange({ ...map, [lang]: text });
  return (
    <Group label={label} errors={errors}>
      {rows.map((lang) => {
        const id = `${base}-${lang}`;
        const name = t('forms.languageText', { lang });
        return (
          <div key={lang} data-slot="localized-row" className="flex items-start gap-2">
            <label htmlFor={id} className="w-12 shrink-0 pt-2 text-sm text-muted-foreground">
              {lang}
            </label>
            {markdown ? (
              <Textarea
                id={id}
                aria-label={name}
                value={map[lang] ?? ''}
                onChange={(e) => set(lang, e.target.value)}
                className="min-h-24 font-mono"
              />
            ) : (
              <Input
                id={id}
                aria-label={name}
                value={map[lang] ?? ''}
                onChange={(e) => set(lang, e.target.value)}
              />
            )}
            {Object.keys(map).length > 1 ? (
              <SmallButton
                label={t('forms.removeLanguage', { lang })}
                onClick={() => {
                  const { [lang]: _gone, ...rest } = map;
                  onChange(rest);
                }}
              >
                {t('forms.removeShort')}
              </SmallButton>
            ) : null}
          </div>
        );
      })}
      {free.length > 0 ? (
        <select
          aria-label={t('forms.addLanguage')}
          className={selectClass}
          value=""
          onChange={(e) => {
            if (e.target.value) onChange({ ...map, [e.target.value]: '' });
          }}
        >
          <option value="">{t('forms.addLanguage')}</option>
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
