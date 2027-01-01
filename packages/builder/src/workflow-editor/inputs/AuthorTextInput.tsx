// A text of the author's own words: it names only `{record}`, `{actor}` and `{count}`, and no
// formula.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { coveredAtFirst, issueText } from '../issue-text.ts';
import {
  LanguageTexts,
  type LanguageTextsProps,
  type TemplateInputProps,
} from './TemplateInput.tsx';

export type AuthorTextInputProps = Omit<TemplateInputProps, 'stepId'> & {
  stepId?: string | undefined;
};

const WORDS = ['{record}', '{actor}', '{count}'] as const;

export function AuthorTextInput({ stepId: _stepId, ...props }: AuthorTextInputProps) {
  const { t } = useTranslation('workflowEditor');

  const read: LanguageTextsProps['read'] = (written, issues) => {
    const refused = issueText(t, { path: props.path, code: 'author_text_formula' });
    // `invalid_template` is here a word in braces that is none of the three, and its own text
    // speaks of a placeholder that is not closed.
    const words = issues.map((issue) =>
      issue.code === 'invalid_template'
        ? refused
        : issueText(t, issue, coveredAtFirst(issue, written)),
    );
    // A formula is refused at once, before the check has answered.
    if (written.includes('{{')) words.push(refused);
    return { words: [...new Set(words)], values: [] };
  };

  return (
    <LanguageTexts
      {...props}
      read={read}
      tools={(lang, insert) =>
        WORDS.map((word) => (
          <Button
            key={word}
            type="button"
            variant="outline"
            size="sm"
            data-slot="insert-word"
            aria-label={t('inputs.insertWord', { word, lang })}
            onClick={() => insert(word)}
          >
            <code dir="ltr">{word}</code>
          </Button>
        ))
      }
    />
  );
}
