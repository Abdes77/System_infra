// A password or token of a form. It is write-only: the server only says that one is stored
// (`secretNames`), so the field says "Stored" and offers "Replace". The value typed lives in the
// form's own state and nowhere else; the form sends it with `SECRET_MUTATION` and, left empty,
// not at all (the server then keeps the stored one).
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { useId, useState } from 'react';
import { ActionButton } from './action-button';
import type { Refusal } from './error-text';
import { Field } from './field';

export function SecretField({
  name,
  label,
  secretNames,
  value,
  onChange,
  help,
  required = false,
  refusal,
}: {
  /** The secret's name as the server knows it (`imapPassword`). */
  name: string;
  label: string;
  /** The names of the secrets that are stored; empty for something new. */
  secretNames: readonly string[];
  value: string;
  onChange: (value: string) => void;
  help?: string;
  required?: boolean;
  refusal?: Refusal | undefined;
}) {
  const { t } = useTranslation('channels');
  const stored = secretNames.includes(name);
  const [replacing, setReplacing] = useState(false);
  // A stored secret the server asks for again (`secret_required`) opens by itself.
  if (stored && !replacing && refusal !== undefined) setReplacing(true);
  // "Replace" and "Keep" take each other's place: the focus goes along.
  const [kept, setKept] = useState(false);
  const labelId = useId();

  if (stored && !replacing) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: one line of text and a button, not a fieldset
      <div
        role="group"
        aria-labelledby={labelId}
        data-secret={name}
        className="flex flex-col gap-1.5"
      >
        <span id={labelId} className="text-sm leading-none font-semibold">
          {label}
        </span>
        <div className="flex items-center justify-between gap-2">
          <span data-slot="secret-state" className="text-sm text-muted-foreground">
            {t('secret.stored')}
          </span>
          <ActionButton
            variant="outline"
            aria-label={t('secret.replaceNamed', { secret: label })}
            autoFocus={kept}
            onClick={() => setReplacing(true)}
          >
            {t('secret.replace')}
          </ActionButton>
        </div>
      </div>
    );
  }
  return (
    <div data-secret={name}>
      <Field label={label} help={help} required={required} refusal={refusal}>
        {(control) => (
          <div className="flex gap-2">
            <Input
              {...control}
              type="password"
              autoComplete="new-password"
              dir="ltr"
              spellCheck={false}
              className="max-md:h-11"
              autoFocus={stored && refusal === undefined}
              value={value}
              onChange={(event) => onChange(event.target.value)}
            />
            {stored && refusal === undefined ? (
              <ActionButton
                variant="outline"
                aria-label={t('secret.keepNamed', { secret: label })}
                onClick={() => {
                  onChange('');
                  setKept(true);
                  setReplacing(false);
                }}
              >
                {t('secret.keep')}
              </ActionButton>
            ) : null}
          </div>
        )}
      </Field>
    </div>
  );
}
