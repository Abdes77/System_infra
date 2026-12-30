// The form of a new view (QU05.51, .63): a name, a short key and a record type, which cannot be
// changed afterwards.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useId, useState } from 'react';
import { useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/LocalizedTextEditor.tsx';
import { ErrorList } from '../forms/parts.tsx';
import { RecordTypePicker } from '../forms/pickers.tsx';
import { fullKey, keyIssue, slug, textValid } from '../schema-editor/model.ts';

export interface NewView {
  shortKey: string;
  name: Record<string, string>;
  typeId: string;
}

export function ViewForm({
  taken,
  busy,
  onSubmit,
  onCancel,
}: {
  /** The keys of the views there are. */
  taken: ReadonlySet<string>;
  busy: boolean;
  onSubmit(input: NewView): void;
  onCancel(): void;
}) {
  const { t } = useTranslation('views');
  const prefix = useKeyPrefix();
  const base = useId();
  const [name, setName] = useState<Record<string, string>>({ en: '' });
  const [shortKey, setShortKey] = useState('');
  const [typeId, setTypeId] = useState<string>();
  // A problem is said once the person has been at the form, not on an empty one.
  const [touched, setTouched] = useState(false);
  const [keyTouched, setKeyTouched] = useState(false);
  const key = keyIssue(shortKey, taken, prefix);
  const valid = textValid(name) && !key && typeId !== undefined;
  const nameError = touched && !textValid(name) ? [t('issue.name')] : [];
  const keyError = key && (keyTouched || shortKey !== '') ? [t(`issue.${key}`)] : [];
  const typeError = touched && typeId === undefined ? [t('issue.type')] : [];
  return (
    <form
      data-slot="view-form"
      aria-labelledby={`${base}-title`}
      className="flex min-w-0 flex-col gap-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) onSubmit({ shortKey, name, typeId });
      }}
    >
      <h3 id={`${base}-title`} className="m-0 text-base font-medium">
        {t('new')}
      </h3>
      <LocalizedTextEditor
        label={t('name')}
        value={name}
        errors={nameError}
        onChange={(next) => {
          setTouched(true);
          setName(next);
          if (!keyTouched) setShortKey(slug(next.en ?? ''));
        }}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-key`}>{t('key')}</Label>
        <div dir="ltr" className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground" aria-hidden="true">
            {fullKey('', prefix)}
          </span>
          <Input
            id={`${base}-key`}
            value={shortKey}
            aria-invalid={keyError.length > 0 || undefined}
            aria-describedby={`${base}-key-hint ${base}-key-error`}
            onChange={(e) => {
              setTouched(true);
              setKeyTouched(true);
              setShortKey(e.target.value);
            }}
          />
        </div>
        <p id={`${base}-key-hint`} className="m-0 text-xs text-muted-foreground">
          {t('keyHint')}
        </p>
        <ErrorList id={`${base}-key-error`} errors={keyError} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-type`}>{t('type')}</Label>
        <RecordTypePicker
          id={`${base}-type`}
          value={typeId}
          errors={typeError}
          optional
          onChange={(next) => {
            setTouched(true);
            setTypeId(next);
          }}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!valid || busy}>
          {t('create')}
        </Button>
      </div>
    </form>
  );
}
