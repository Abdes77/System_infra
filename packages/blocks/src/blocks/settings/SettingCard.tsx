// One setting of a module of the settings registry, saved on its own with the version the person
// began with. The card keeps what was typed until it is saved, reset or given up, whatever is read
// again meanwhile; a change someone else made is refused and then shown beside the typed value.
import { useTranslation } from '@erp/i18n';
import { Button, Card, CardContent } from '@erp/ui';
import { useRef, useState } from 'react';
import type { SettingInfo, SettingsAccess } from '../../modules.ts';
import { blamesValue, problemsAt, same } from './model.ts';
import { Field, Notes, SettingHead, ShownValue, Source, TOUCH } from './parts.tsx';
import { refusalOf, useWriting } from './writing.ts';

/** What the person changed, and the version the setting had when they began. */
interface Edit {
  version: number | null;
  value: unknown;
}

export function SettingCard({
  id,
  access,
  setting,
  sources,
  onSaved,
}: {
  id: string;
  access: SettingsAccess;
  setting: SettingInfo;
  sources: boolean;
  onSaved(key: string): void;
}) {
  const { t } = useTranslation('shell');
  const { key, field } = setting;
  const value = access.values[key];
  const version = setting.version ?? null;
  const [edit, setEdit] = useState<Edit | null>(null);
  const [readable, setReadable] = useState(true);
  // A new key drops what is typed, also when the value it goes back to is the same.
  const [fresh, setFresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const resetButton = useRef<HTMLButtonElement>(null);
  const { busy, note, setNote, press, write } = useWriting(
    () => heading.current,
    // After a reset its button goes with the next read, which may be drawn a turn later.
    (active) => note === 'resetDone' && active === resetButton.current,
  );

  const name = t(setting.labelKey);
  const mine = setting.editable !== false;
  const editable = mine && access.canEdit;
  // Against the value in force now: the old one typed again after someone's change is a change too.
  const dirty = edit !== null && !same(edit.value, value);
  const conflict = note === 'conflict' && edit !== null && version !== edit.version;
  const refusal = refusalOf(note);
  const found = refusal ? problemsAt(access, key) : [];
  const problems = refusal && blamesValue(refusal, found) ? found : [];

  const discard = () => {
    setEdit(null);
    setReadable(true);
    setFresh((n) => n + 1);
  };

  const save = (expected: number | null) => {
    if (!edit) return;
    const typed = edit.value;
    // "Use mine" was said about the version on screen: a next try stands on that one too.
    setEdit({ value: typed, version: expected });
    void write(
      () => access.saveOne?.(key, typed, { version: expected }),
      (outcome) => {
        if (outcome.status === 'refused') return outcome.error;
        if (outcome.status === 'conflict') return 'conflict';
        setEdit(null);
        setReadable(true);
        onSaved(key);
        return 'saved';
      },
    );
  };

  const reset = () =>
    void write(
      () => access.reset?.(key, { version: edit ? edit.version : version }),
      (outcome) => {
        if (outcome.status === 'refused') return outcome.error;
        // With something typed there is a choice to make; without, the newest value is on screen.
        if (outcome.status === 'conflict') return edit ? 'conflict' : 'changed';
        discard();
        onSaved(key);
        return 'resetDone';
      },
    );

  const said =
    note === 'saved' || note === 'resetDone' ? note : problems.length > 0 ? 'refused' : null;
  const refused = refusal
    ? problems.length > 0
      ? null
      : refusal.code === 'TENANT_READ_ONLY'
        ? 'readOnly'
        : 'notSaved'
    : note === 'conflict' || note === 'changed'
      ? note
      : null;

  return (
    <Card data-setting={key} className="gap-0 py-4">
      <CardContent className="flex min-w-0 flex-col gap-3 px-4">
        <SettingHead id={id} setting={setting} heading={heading} />
        <Field
          key={fresh}
          id={id}
          field={field}
          value={edit ? edit.value : value}
          disabled={!editable || busy}
          problems={problems}
          onChange={(next) => {
            const back = same(next, value);
            // A conflict stays open while its value is worked on; back at the newest value it ends.
            setNote((n) => (n === 'conflict' && !back ? n : null));
            setEdit((e) => (back ? null : { version: e ? e.version : version, value: next }));
          }}
          onShapeChange={(ok) => {
            setReadable(ok);
            if (ok) return;
            setNote((n) => (n === 'conflict' ? n : null));
            // Unreadable text is kept too: the value it stands on must not change under it.
            setEdit((e) => e ?? { version, value });
          }}
        />
        <Source id={id} setting={setting} source={access.sources[key]} shown={sources} />
        {conflict ? (
          <div
            data-slot="setting-conflict"
            className="flex min-w-0 flex-col items-start gap-2 rounded-lg border border-border p-3"
          >
            <div className="w-full min-w-0">
              <ShownValue
                id={`${id}-newest`}
                label={t('moduleSettings.newest')}
                field={field}
                value={value}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className={TOUCH}
                disabled={!editable || busy || !readable}
                onClick={() => save(version)}
              >
                {t('moduleSettings.useMine')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={TOUCH}
                disabled={busy}
                onClick={() => {
                  press();
                  discard();
                  setNote(null);
                }}
              >
                {t('moduleSettings.useTheirs')}
              </Button>
            </div>
          </div>
        ) : null}
        {mine && !conflict && (access.canEdit || access.readOnly) ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className={TOUCH}
              aria-label={t('moduleSettings.saveFor', { name })}
              disabled={!editable || busy || !dirty || !readable}
              onClick={() => save(edit?.version ?? null)}
            >
              {t('moduleSettings.save')}
            </Button>
            {setting.own ? (
              <Button
                ref={resetButton}
                type="button"
                variant="outline"
                className={TOUCH}
                aria-label={t('moduleSettings.resetFor', { name })}
                disabled={!editable || busy}
                onClick={reset}
              >
                {t('moduleSettings.reset')}
              </Button>
            ) : null}
          </div>
        ) : null}
        <Notes
          said={said ? t(`moduleSettings.${said}`) : ''}
          refused={refused ? t(`moduleSettings.${refused}`) : ''}
        />
      </CardContent>
    </Card>
  );
}
